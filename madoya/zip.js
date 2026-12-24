/**
 * zip を書く・読む
 *
 * 書く時は、縮めずに並べて綴じるだけ。files: [{ name, data: Uint8Array }]。名前は UTF-8 の印を付けて書く。
 * 全部で 4GB まで（頁の側で、もっと手前で断る）。
 */

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** [値, バイト数] の並びを、下の桁から書く */
function pack(fields) {
  const out = new DataView(new ArrayBuffer(fields.reduce((n, [, size]) => n + size, 0)));
  let at = 0;
  for (const [value, size] of fields) {
    if (size === 2) out.setUint16(at, value, true);
    else out.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(out.buffer);
}

export function writeZip(files, now = new Date()) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  const parts = [];
  const index = [];
  let at = 0;
  for (const { name, data } of files) {
    const label = new TextEncoder().encode(name);
    // 要る版 2.0 / 名前は UTF-8 / 縮めない / 日時 / 検算 / 大きさ（縮めた後・前）/ 名前の長さ / おまけ無し
    const common = [[20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [label.length, 2], [0, 2]];
    const head = pack([[0x04034b50, 4], ...common]);
    parts.push(head, label, data);
    index.push(pack([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), label);
    at += head.length + label.length + data.length;
  }
  const indexSize = index.reduce((n, part) => n + part.length, 0);
  const end = pack([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [indexSize, 4], [at, 4], [0, 2]]);
  return new Blob([...parts, ...index, end], { type: 'application/zip' });
}

/**
 * zip を読む。Map(名前 -> Uint8Array) を返し、形がおかしければ Error を投げる。
 * 中身は信用しない。一覧にある大きさで先に断り、広げた後も大きさと検算を確かめる
 */
export async function readZip(bytes, { maxFiles, maxBytes }) {
  const broken = () => new Error('zip として読めません');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 22 - 65536 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw broken();

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count > maxFiles) throw broken();
  const files = new Map();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw broken();
    const [method, crc, packed, size] = [view.getUint16(at + 10, true), ...[16, 20, 24].map((n) => view.getUint32(at + n, true))];
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map((n) => view.getUint16(at + n, true));
    const head = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
    at += 46 + nameSize + extraSize + noteSize;
    if (name.endsWith('/')) continue;

    total += size;
    if (total > maxBytes || head + 30 > end || view.getUint32(head, true) !== 0x04034b50) throw broken();
    const from = head + 30 + view.getUint16(head + 26, true) + view.getUint16(head + 28, true);
    if (from + packed > end) throw broken();
    const body = bytes.subarray(from, from + packed);
    let data;
    if (method === 0) data = body;
    else if (method === 8) data = await inflate(body, size); // ほかの道具で綴じ直された時
    else throw broken();
    if (data.length !== size || crc32(data) !== crc) throw broken();
    files.set(name, data);
  }
  return files;
}

/** 縮めてある中身を広げる。約束の大きさを超えたら、そこでやめる */
async function inflate(body, size) {
  const reader = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) {
      reader.cancel().catch(() => {});
      throw new Error('zip の中身の大きさが違います');
    }
    out.set(value, at);
    at += value.length;
  }
  return out.subarray(0, at);
}
