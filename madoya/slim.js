// VRM を見た目を変えずに軽くする。絵の変え方は、使う側が渡す（窓屋さんの頁では slim-pictures.js）
//   1. 表情の変形から「動かない点」を省く（glTF の sparse accessor）
//   2. 見本の絵（サムネイル）を小さくする。縮め方は shrinkImage で渡す
// 別の段（imagesToWebp）で、材質の絵を WebP に変えることもできる
// VRM の情報（表情・揺れもの・利用条件）には触らない

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;

export function readGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2) throw new Error('VRM（GLB 2.0）ではありません');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON) throw new Error('目録が見つかりません');
  const binAt = 20 + jsonLen;
  if (dv.getUint32(binAt + 4, true) !== CHUNK_BIN) throw new Error('中身が見つかりません');
  return {
    json: JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))),
    bin: bytes.subarray(binAt + 8, binAt + 8 + dv.getUint32(binAt, true)),
  };
}

const pad4 = (n) => (n + 3) & ~3;

function writeGlb(json, chunks) {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length);
  const binLen = chunks.reduce((n, c) => n + pad4(c.length), 0);
  const out = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.fill(0x20, 20, 20 + jsonLen);
  out.set(jsonBytes, 20);
  let at = 20 + jsonLen;
  dv.setUint32(at, binLen, true);
  dv.setUint32(at + 4, CHUNK_BIN, true);
  at += 8;
  for (const c of chunks) { out.set(c, at); at += pad4(c.length); }
  return out;
}

/** 見本の絵が何枚目か（材質にも使われている絵なら触らない） */
export function thumbnailIndex(json) {
  const v0 = json.extensions?.VRM?.meta?.texture;
  const index = json.extensions?.VRMC_vrm?.meta?.thumbnailImage ?? json.textures?.[v0]?.source;
  if (index == null) return null;
  const inMaterials = JSON.stringify([json.materials, json.extensions?.VRM?.materialProperties]);
  const shared = (json.textures || []).some((t, i) => t.source === index
    && new RegExp(`"(index|_\\w+)":${i}[,}]`).test(inMaterials));
  return shared ? null : index;
}

/** 知らない場所から中身を指している VRM は、詰め直すと壊れる。触らずに断る */
function checkShape(json) {
  if (json.buffers?.length !== 1 || !json.bufferViews || !json.accessors) throw new Error('この形の VRM には未対応です');
  const known = usersOf(json).length;
  const all = JSON.stringify(json).match(/"bufferView":/g)?.length ?? 0;
  if (all !== known) throw new Error(`中身の指し方に、知らない物があります（${known} / ${all}）`);
}

/** 中身の箱を指している所、全部 */
function usersOf(json) {
  const users = [];
  for (const acc of json.accessors) {
    if (acc.bufferView != null) users.push(acc);
    if (acc.sparse) users.push(acc.sparse.indices, acc.sparse.values);
  }
  for (const image of json.images || []) if (image.bufferView != null) users.push(image);
  return users;
}

/** 0 でない点だけを抜き出す。減らないなら null */
function toSparse(bin, view, accessor) {
  const dv = new DataView(bin.buffer, bin.byteOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0), accessor.count * 12);
  const moving = [];
  for (let i = 0; i < accessor.count; i++) {
    if (dv.getFloat32(i * 12, true) || dv.getFloat32(i * 12 + 4, true) || dv.getFloat32(i * 12 + 8, true)) moving.push(i);
  }
  const wide = accessor.count > 65535;
  const indexSize = wide ? 4 : 2;
  if (pad4(moving.length * indexSize) + moving.length * 12 >= accessor.count * 12) return null;
  const indices = new Uint8Array(moving.length * indexSize);
  const values = new Uint8Array(moving.length * 12);
  const idv = new DataView(indices.buffer);
  const src = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  moving.forEach((p, k) => {
    if (wide) idv.setUint32(k * 4, p, true); else idv.setUint16(k * 2, p, true);
    values.set(src.subarray(p * 12, p * 12 + 12), k * 12);
  });
  return { count: moving.length, componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT, indices, values };
}

/**
 * @param {Uint8Array} bytes 元の VRM（書き換えない）
 * @param {(png: Uint8Array, mimeType: string) => Promise<{bytes: Uint8Array, mimeType: string}>} [shrinkImage]
 */
export async function slimVrm(bytes, shrinkImage) {
  const { json, bin } = readGlb(bytes);
  checkShape(json);

  const views = json.bufferViews.map((v) => ({ ...v, data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength) }));

  const morphs = new Set();
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives) {
    for (const target of prim.targets || []) for (const a of Object.values(target)) morphs.add(a);
  }
  for (const a of morphs) {
    const acc = json.accessors[a];
    const view = json.bufferViews[acc.bufferView];
    if (!view || acc.sparse || acc.componentType !== FLOAT || acc.type !== 'VEC3' || (view.byteStride && view.byteStride !== 12)) continue;
    const s = toSparse(bin, view, acc);
    if (!s) continue;
    delete acc.bufferView;
    delete acc.byteOffset;
    if (!s.count) continue; // まったく動かない変形は、中身なし＝全部 0 の扱いになる
    acc.sparse = {
      count: s.count,
      indices: { bufferView: views.push({ buffer: 0, data: s.indices }) - 1, componentType: s.componentType },
      values: { bufferView: views.push({ buffer: 0, data: s.values }) - 1 },
    };
  }

  const thumb = thumbnailIndex(json);
  if (shrinkImage && thumb != null && json.images[thumb].bufferView != null) {
    const image = json.images[thumb];
    const small = await shrinkImage(views[image.bufferView].data, image.mimeType);
    if (small.bytes.length < views[image.bufferView].data.length) {
      image.mimeType = small.mimeType;
      image.bufferView = views.push({ buffer: 0, data: small.bytes }) - 1;
    }
  }

  return pack(json, views);
}

/** 使われなくなった所を抜いて、詰め直す */
function pack(json, views) {
  const users = usersOf(json);
  const kept = [...new Set(users.map((u) => u.bufferView))].sort((a, b) => a - b);
  const renumber = new Map(kept.map((old, i) => [old, i]));
  for (const u of users) u.bufferView = renumber.get(u.bufferView);

  let at = 0;
  const chunks = [];
  json.bufferViews = kept.map((old) => {
    const { data, ...view } = views[old];
    view.byteOffset = at;
    view.byteLength = data.length;
    chunks.push(data);
    at += pad4(data.length);
    return view;
  });
  json.buffers[0].byteLength = at;
  return writeGlb(json, chunks);
}

/**
 * 材質の絵を WebP に変える（見本の絵は、ほかの道具でも見られるようそのまま）
 * @param {(images: {index: number, bytes: Uint8Array, mimeType: string, data: boolean}[]) => Promise<Map<number, Uint8Array | null>>} convert
 *   data は、色ではない絵（凹凸など）の印。変えない絵には null を返す
 */
export async function imagesToWebp(bytes, convert) {
  const { json, bin } = readGlb(bytes);
  checkShape(json);
  const views = json.bufferViews.map((v) => ({ ...v, data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength) }));
  const thumb = thumbnailIndex(json);

  const notColor = new Set();
  const mark = (t) => { if (json.textures[t]) notColor.add(json.textures[t].source); };
  for (const m of json.materials || []) {
    const toon = m.extensions?.VRMC_materials_mtoon;
    for (const t of [m.normalTexture, m.occlusionTexture, m.pbrMetallicRoughness?.metallicRoughnessTexture,
      toon?.shadingShiftTexture, toon?.outlineWidthMultiplyTexture, toon?.uvAnimationMaskTexture]) if (t) mark(t.index);
  }
  for (const m of json.extensions?.VRM?.materialProperties || []) {
    for (const [name, t] of Object.entries(m.textureProperties || {})) {
      if (/Bump|OutlineWidth|ReceiveShadow|ShadingGrade|UvAnimMask/.test(name)) mark(t);
    }
  }

  const list = (json.images || [])
    .map((im, index) => ({ index, im }))
    .filter(({ index, im }) => index !== thumb && im.bufferView != null && im.mimeType !== 'image/webp')
    .map(({ index, im }) => ({ index, bytes: views[im.bufferView].data, mimeType: im.mimeType, data: notColor.has(index) }));
  const made = await convert(list);
  if (![...made.values()].some(Boolean)) return bytes;
  for (const { index } of list) {
    const webp = made.get(index);
    if (!webp) continue;
    json.images[index].mimeType = 'image/webp';
    json.images[index].bufferView = views.push({ buffer: 0, data: webp }) - 1;
    for (const t of json.textures) {
      if (t.source !== index) continue;
      delete t.source;
      t.extensions = { ...t.extensions, EXT_texture_webp: { source: index } };
    }
  }
  for (const key of ['extensionsUsed', 'extensionsRequired']) json[key] = [...new Set([...(json[key] || []), 'EXT_texture_webp'])];
  return pack(json, views);
}
