/**
 * 落とされたファイルを調べて、窓に立てる素材にする
 *
 * 種類は名前ではなく中身で見分ける。駄目な時は Refusal（その場で見せる一言）を投げる。
 * 返す物: { id, kind: 'vrm' | 'png', blob, ext, name: 仮の名前, notes,
 *           VRM だけ: terms, light, faces: [{ key, name }]、絵だけ: width, height, margin, area, look }
 */

import { readTerms } from './terms.js';
import { imagesToWebp, slimVrm } from './slim.js';
import { shrinkThumbnail, toWebp } from './slim-pictures.js';

export class Refusal extends Error {}

const MAX_BYTES = 200 * 1024 * 1024;
const MAX_PIXELS = 64e6; // 8000×8000。これより大きい絵は、広げるだけで 256MB を超える
const BIG_SIDE = 4096;
const LOOK_SIDE = 512; // 絵どうしを見比べるための写しの大きさ

const WANTED = 'VRM のファイルか、絵（PNG・WebP・JPEG）を落としてください。';
const LIVE2D = 'Live2D の子は、まだ立てられません。';

/** 中身を読む前に、名前と形だけで断れる物を断る */
export function checkFiles(files, hasFolder) {
  if (files.some((f) => /\.(moc3?|(model3?|physics3|cdi3|motion3|exp3)\.json|cmo3|can3)$/i.test(f.name))) {
    throw new Refusal(`${LIVE2D}${WANTED}`);
  }
  if (hasFolder) throw new Refusal(`フォルダは受け取れません。${WANTED}（${LIVE2D}）`);
  if (!files.length) throw new Refusal(`ファイルが見つかりませんでした。${WANTED}`);
}

export async function readPiece(file) {
  if (!file.size) throw new Refusal('このファイルは、中身が空のようです。');
  if (file.size > MAX_BYTES) throw new Refusal('このファイルは大きすぎます。200MB までの物にしてください。');

  // 先に全部読んでおく。あとで元のファイルが動かされても、書き出しが止まらない
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = kindOf(bytes);
  const name = String(file.name ?? '').replace(/\.[^.]*$/, '');
  if (!kind) throw new Refusal(`このファイルは読めない種類です。${WANTED}`);
  const piece = kind === 'glb' ? readVRM(bytes, name) : await readPicture(bytes, kind, name);
  return { id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join(''), ...piece };
}

/** 左右を裏返した写し（絵だけ） */
export async function mirrored({ blob, name }) {
  const img = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(img.width, img.height);
  const pen = canvas.getContext('2d');
  pen.scale(-1, 1);
  pen.drawImage(img, -img.width, 0);
  img.close();
  return readPiece(new File([await canvas.convertToBlob({ type: 'image/png' })], `${name}.png`));
}

function kindOf(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('glTF')) return 'glb';
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (/^RIFF[^]{4}WEBP/.test(head)) return 'webp';
  return null;
}

// ===== VRM =====

function readVRM(bytes, fileName) {
  const json = readModelJSON(bytes);
  const { VRMC_vrm: latest, VRM: old } = Object(json.extensions);
  if (!Object(latest).humanoid && !Object(old).humanoid) {
    throw new Refusal('立体のファイルですが、VRM ではないようです。VRM として書き出した物を落としてください。');
  }
  // 中に「外から読む」と書かれた VRM を立てると、知らない所へ通信してしまう
  const outside = [json.buffers, json.images].some((list) => Array.isArray(list)
    && list.some((item) => item?.uri != null && !/^data:/i.test(item.uri)));
  if (outside) throw new Refusal('この VRM は、一部の素材が外のファイルに分かれています。全部が一つに入った物を落としてください。');

  const terms = readTerms(json);
  return {
    kind: 'vrm',
    blob: new Blob([bytes], { type: 'application/octet-stream' }),
    ext: 'vrm',
    name: terms.name || fileName,
    notes: [],
    terms,
    light: json.extensionsUsed?.includes?.('EXT_texture_webp') ?? false, // もう軽くしてある
    faces: readFaces(json.extensions),
  };
}

/** VRM を軽くした写しを作る。元の素材はそのまま。もう軽くならないなら null */
export async function lightened({ blob, name }, onStep) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let made;
  try {
    made = await imagesToWebp(await slimVrm(bytes, shrinkThumbnail), (images) => toWebp(images, onStep));
  } catch (err) {
    console.warn('軽くできません', err);
    throw new Refusal('この VRM は、軽くできない作りのようです。このままで使えます。');
  }
  return made.length < bytes.length * 0.95 ? readPiece(new File([made], `${name}.vrm`)) : null;
}

const FACES = { happy: '喜び', angry: '怒り', sad: '悲しみ', relaxed: 'くつろぎ', surprised: '驚き' };
const OLD_FACES = { joy: 'happy', angry: 'angry', sorrow: 'sad', fun: 'relaxed' };
const NOT_FACES = /^(neutral|blink.*|look.*|a|i|u|e|o|aa|ih|ou|ee|oh)$/i;

/** その子が持っている表情。動く所の無い表情と、まばたき・口・視線は除く */
function readFaces({ VRMC_vrm: latest, VRM: old }) {
  const found = new Map(); // 窓が呼ぶ名前 -> 見せる名前
  const add = (key, binds) => {
    if (typeof key !== 'string' || !binds.some((list) => Array.isArray(list) && list.length)) return;
    const known = Object.keys(FACES).find((name) => name === key.toLowerCase());
    if (known) found.set(known, FACES[known]);
    // 台本の対応表に書けない名前は、呼びようがない
    else if (key === key.trim() && key.length <= 40 && !/[\p{Cc}\u2028\u2029]/u.test(key) && !NOT_FACES.test(key)) found.set(key, key);
  };
  if (latest) {
    const { preset, custom } = Object(latest.expressions);
    for (const [key, face] of [...Object.entries(Object(preset)), ...Object.entries(Object(custom))]) {
      add(key, [face?.morphTargetBinds, face?.materialColorBinds, face?.textureTransformBinds]);
    }
  } else {
    const groups = Object(old.blendShapeMaster).blendShapeGroups;
    for (const face of Array.isArray(groups) ? groups : []) {
      const preset = String(face?.presetName ?? 'unknown').toLowerCase();
      if (preset !== 'unknown' && !Object.hasOwn(OLD_FACES, preset)) continue;
      add(OLD_FACES[preset] ?? face.name, [face.binds, face.materialValues]);
    }
  }
  return [...found].slice(0, 40).map(([key, name]) => ({ key, name }));
}

/** glb の一つ目の箱（設計図の JSON）を読む */
function readModelJSON(bytes) {
  const broken = () => new Refusal('この VRM は壊れているか、途中で切れているようです。もう一度書き出すか、受け取り直してください。');
  if (bytes.length < 20) throw broken();
  const view = new DataView(bytes.buffer);
  const size = view.getUint32(12, true);
  if (view.getUint32(8, true) > bytes.length || view.getUint32(16, true) !== 0x4e4f534a || 20 + size > bytes.length) throw broken();
  try {
    return Object(JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + size))));
  } catch {
    throw broken();
  }
}

// ===== 絵 =====

/** 絵が途中で切れていても、ブラウザは黙って途中まで見せる。終わりの印があるかを自分で見る */
function isCut(bytes, ext) {
  if (ext === 'webp') return new DataView(bytes.buffer).getUint32(4, true) + 8 > bytes.length;
  return ext === 'png' && !hasEnd(bytes);
}

/** 終わりの印の後ろに、おまけが付いた PNG もあるので、箱を順にたどって確かめる */
function hasEnd(bytes) {
  const view = new DataView(bytes.buffer);
  for (let at = 8; at + 12 <= bytes.length; at += view.getUint32(at) + 12) {
    if (view.getUint32(at + 4) === 0x49454e44) return true;
  }
  return false;
}

async function readPicture(bytes, ext, name) {
  if (isCut(bytes, ext)) throw new Refusal('この絵は、途中で切れているようです。もう一度保存するか、受け取り直してください。');
  const blob = new Blob([bytes], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` });
  const { width, height, opaque, margin, area, look } = await measure(blob);

  const notes = [];
  if (opaque) {
    notes.push('背景が透けていないようです。このままでも進めますが、四角い絵のまま立ちます。市松模様が見えている時は、模様が絵に描き込まれています。');
  }
  if (Math.max(width, height) > BIG_SIDE) {
    notes.push(`とても大きな絵です（${width}×${height}）。スマホで開くと重いかもしれません。`);
  }

  return { kind: 'png', blob, ext, name, notes, width, height, margin, area, look };
}

/** 透けた余白を落とし、真四角の PNG に縮める。foot: true なら下に、無ければ真ん中に置く */
export async function squared({ blob, width, height, margin, name }, { side, foot }) {
  const w = width * (1 - margin.left - margin.right);
  const h = height * (1 - margin.top - margin.bottom);
  const canvas = new OffscreenCanvas(side, side);
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  const scale = side / Math.max(w, h);
  const img = await createImageBitmap(blob);
  pen.drawImage(img, margin.left * width, margin.top * height, w, h,
    (side - w * scale) / 2, (side - h * scale) / (foot ? 1 : 2), w * scale, h * scale);
  img.close();
  return new File([await canvas.convertToBlob({ type: 'image/png' })], `${name}.png`);
}

const round = (n) => Number(n.toFixed(4));

async function measure(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    const broken = () => new Refusal('この絵は壊れているようで、開けませんでした。');
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(broken()); });
    const { naturalWidth: width, naturalHeight: height } = img;
    if (width * height > MAX_PIXELS) {
      throw new Refusal(`この絵は大きすぎます（${width}×${height}）。長い方を 4000 くらいまで縮めてから落としてください。`);
    }
    await img.decode().catch(() => { throw broken(); });
    return { width, height, ...lookThrough(img, width, height) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 縮めた写しで、どこが透けているかを見る */
function lookThrough(img, width, height) {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  let clear = 0;
  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 32) { clear++; continue; }
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) throw new Refusal('この絵は、全部が透けていて何も見えません。');

  const small = Math.min(1, LOOK_SIDE / Math.max(w, h));
  const look = new OffscreenCanvas(Math.max(1, Math.round(w * small)), Math.max(1, Math.round(h * small)));
  const pen = look.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(canvas, 0, 0, look.width, look.height);

  return {
    look,
    area: 1 - clear / (w * h), // 透けていない所の割合
    opaque: clear / (w * h) < 0.03,
    margin: {
      top: round(top / h), right: round((w - 1 - right) / w), bottom: round((h - 1 - bottom) / h), left: round(left / w),
    },
  };
}
