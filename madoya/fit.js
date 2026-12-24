/**
 * 同じ子の絵どうしの、縮尺と立ち位置をそろえる
 *
 * 絵ごとに余白も大きさも違うので、「通常」の絵の頭を、もう一枚の中から大きさを変えながら探す。
 * 頭の大きさが合えば、座った絵を立ち姿の背丈まで引き伸ばすこともない。
 *
 * 絵の情報: { width, height, margin, look: 縮めた写し（canvas） }
 * 返す物:
 *   scale … この絵の 1 画素が、「通常」の絵の何画素に当たるか
 *   x     … 立ち位置の真ん中に置く所（絵の幅に対する割合）
 *   foot  … 窓の下の端に置く所（絵の高さに対する割合）
 *   sure  … 自信があるか。無ければ、人に見てもらう
 */

const ROUGH = 64; // 「通常」の体をこの画素数まで縮めて、あたりを付ける
const FINE = 256;
const HEADS = [0.13, 0.18]; // 体の上から、この割合までを頭と見る（腕が入ると、ポーズの違いに引っぱられる）
const SURE = 0.6; // 似ている度合い（-1〜1）。これより下は、見つからなかったことにする
const TIE = 0.08; // 画素のまま重ねた時と、この差までなら、描いた人の置き方を信じる
const MOVED = 8; // 画素のまま重ねた時に、頭がこれより動いていたら、置き方がそろっていない（FINE の画素で）
const STANDING = 0.08; // 頭の大きさと背丈の答えがこの差までなら、同じ立ち姿と見て、背丈をぴったりそろえる
const SPLIT = 0.12; // 切り出し方によって答えがこれより割れたら、自信が無いことにする
const CUT = 0.004; // 下の余白がこれより小さければ、絵の端まで描かれている

const bodyOf = ({ width, height, margin }) => ({
  left: margin.left * width,
  top: margin.top * height,
  width: (1 - margin.left - margin.right) * width,
  height: (1 - margin.top - margin.bottom) * height,
});

/** 「通常」の絵そのものの置き方。体の真ん中を立ち位置に、足元を窓の下に */
export function fitSelf(pic) {
  const body = bodyOf(pic);
  return { scale: 1, x: (body.left + body.width / 2) / pic.width, foot: 1 - pic.margin.bottom, sure: true };
}

/** 絵を scale 倍に描いた画素。透けた所は灰色にし、まわりに pad の余白を足す */
function draw(pic, scale, pad = 0) {
  const w = Math.max(1, Math.round(pic.width * scale));
  const h = Math.max(1, Math.round(pic.height * scale));
  const canvas = new OffscreenCanvas(w + pad * 2, h + pad * 2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic.look, pad, pad, w, h);
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
}

/** 頭（体の上から part の割合）を切り出して、平均 0・大きさ 1 にそろえる */
function takeHead(base, size, part) {
  const body = bodyOf(base);
  const s = size / body.height;
  const { data, width } = draw(base, s);
  const x0 = Math.floor(body.left * s);
  const y0 = Math.floor(body.top * s);
  const h = Math.max(4, Math.round(body.height * part * s));
  // 体の幅ではなく、頭まわりに絵がある幅だけを使う
  let [x1, x2] = [Infinity, -1];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (Math.abs(data[i] - 128) + Math.abs(data[i + 1] - 128) + Math.abs(data[i + 2] - 128) < 12) continue;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
    }
  }
  if (x2 < x1) return null;
  const w = x2 - x1 + 1;
  const values = new Float32Array(w * h * 3);
  let n = 0;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x1; x <= x2; x++) for (let c = 0; c < 3; c++) values[n++] = data[(y * width + x) * 4 + c];
  }
  const mean = values.reduce((a, v) => a + v, 0) / n;
  let power = 0;
  for (let i = 0; i < n; i++) { values[i] -= mean; power += values[i] ** 2; }
  if (power < 1) return null;
  return { values, w, h, power, x: x1, y: y0, s };
}

/** 頭まわりが、画素の並びのその場所とどれだけ似ているか（1 で同じ） */
function likeness(head, field, px, py) {
  const { values, w, h, power } = head;
  const { data, width } = field;
  let [sum, square, cross, n] = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    let i = ((py + y) * width + px) * 4;
    for (let x = 0; x < w; x++, i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = data[i + c];
        sum += v;
        square += v * v;
        cross += v * values[n++];
      }
    }
  }
  const spread = square - (sum * sum) / n;
  return spread < 1 ? 0 : cross / Math.sqrt(spread * power);
}

/** 決まった縮尺で、一番似ている場所。near があれば、そのまわりだけを見る */
function search(head, pic, scale, near) {
  const pad = Math.ceil(head.w / 2);
  const field = draw(pic, head.s * scale, pad);
  const best = { score: -1, scale };
  const lastX = field.width - head.w;
  const lastY = field.height - head.h;
  const from = near && { x: Math.round(near.x * head.s) + pad, y: Math.round(near.y * head.s) + pad };
  const [x1, x2] = from ? [from.x - MOVED, from.x + MOVED] : [0, lastX];
  const [y1, y2] = from ? [from.y - MOVED, from.y + MOVED] : [0, lastY];
  for (let y = Math.max(0, y1); y <= Math.min(lastY, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(lastX, x2); x++) {
      const score = likeness(head, field, x, y);
      // 場所は、縮尺をそろえた「通常」の絵の画素で覚えておく
      if (score > best.score) Object.assign(best, { score, x: (x - pad) / head.s, y: (y - pad) / head.s });
    }
  }
  return best;
}

/** その切り出し方で、一番似ている縮尺と場所 */
function findHead(base, pic, part, tall) {
  const rough = takeHead(base, ROUGH, part);
  const fine = takeHead(base, FINE, part);
  if (!rough || !fine) return { score: -1 };
  let near = { score: -1 };
  for (let r = 0.36; r < 1.45; r *= 1.055) {
    const found = search(rough, pic, tall * r);
    if (found.score > near.score) near = found;
  }
  let best = { score: -1 };
  for (let step = -6; step <= 6; step++) {
    const found = search(fine, pic, near.scale * (1 + step * 0.01), near);
    if (found.score > best.score) best = found;
  }
  return { ...best, from: { x: fine.x / fine.s, y: fine.y / fine.s }, fine };
}

export function fitTo(base, pic) {
  const a = bodyOf(base);
  const b = bodyOf(pic);
  const center = a.left + a.width / 2;
  const same = base.width === pic.width && base.height === pic.height;
  const feet = 1 - pic.margin.bottom;
  const round = (n) => Number(n.toFixed(4));
  const tall = a.height / b.height; // 背丈をそろえた時の縮尺。座り姿なら、本当の縮尺はこれより小さい

  const found = HEADS.map((part) => findHead(base, pic, part, tall));
  if (same) {
    const kept = found.some(({ score, from, fine }) => {
      if (!fine) return false;
      const as = search(fine, pic, 1, from);
      return as.score >= SURE && as.score >= score - TIE
        && Math.hypot(as.x - from.x, as.y - from.y) * fine.s < MOVED;
    });
    if (kept) return { scale: 1, x: round(center / pic.width), foot: feet, sure: true };
  }

  const good = found.filter(({ score }) => score >= SURE);
  if (good.length) {
    const weight = good.map(({ score }) => score ** 6);
    const total = weight.reduce((n, w) => n + w, 0);
    let scale = Math.exp(good.reduce((n, g, i) => n + Math.log(g.scale) * weight[i], 0) / total);
    if (Math.abs(scale / tall - 1) < STANDING) scale = tall;
    const best = good.reduce((m, g) => (g.score > m.score ? g : m));
    const x = (center - best.from.x) / scale + best.x / best.scale;
    // 腰から上だけの絵どうしは、足元の代わりに頭の高さをそろえる
    const level = ((a.top + a.height - best.from.y) / scale + best.y / best.scale) / pic.height;
    const cut = base.margin.bottom < CUT && pic.margin.bottom < CUT && Math.abs(level - feet) > 0.02 && Math.abs(level - feet) < 0.1;
    const scales = good.map((g) => g.scale);
    return {
      scale: round(scale),
      x: round(x / pic.width),
      foot: round(cut ? Math.min(level, 1) : feet),
      sure: scale === tall || Math.max(...scales) / Math.min(...scales) - 1 < SPLIT,
    };
  }

  // 見つからない時。背丈と、体の広さの、控えめな方に合わせておく
  const wide = Math.sqrt((base.area * base.width * base.height) / (pic.area * pic.width * pic.height));
  const scale = same && Math.abs(tall - 1) < 0.1 ? 1 : Math.min(tall, wide);
  return { scale: round(scale), x: round((b.left + b.width / 2) / pic.width), foot: feet, sure: false };
}
