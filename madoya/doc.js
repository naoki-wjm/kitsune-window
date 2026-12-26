/**
 * 作りかけの窓（この頁が持っている中身）
 *
 * {
 *   children: [{ id, piece: 素材, name, home: ふだんの立つ所 | null, size: 'small' | 'normal' | 'large',
 *                usual: ふだんのポーズ（VRM の子だけ）,
 *                faces: [{ key, name, piece?, fit?, zoom, shift, parts?, turns? }] }]   … faces[0] は、いつもの顔（通常）
 *             parts: { shut?, half?, open? } … その顔の絵に重ねる、瞬きと口の絵（絵の子だけ）
 *             turns: { left?, right? } … その顔で横を向いた絵（絵の子だけ）。{ key, name, piece, fit, zoom, shift, parts?, flipped?: 裏返して作ったか }
 *   scenes: [{ id, slot: 時間帯, day: 曜日・月・月日, draft: 書きかけか, rows }]
 *   room: { back: 背景の絵 | null, mode: 'outdoor' | 'indoor', frame: 額縁の絵 | null, width, frameColor, wall: 壁の模様 | null, wallColor,
 *           waiting: 待つ間の窓, face: 待つ間に顔を出す子 | null, icon: 窓の印 | null }
 * }
 * rows: { id, kind: 'say', who, face, words, pos: null なら引き継ぐ, dir: null なら引き継ぐ,
 *       pose: ポーズ（VRM の子だけ）。null なら引き継ぐ, now: すぐ現れるか }
 *     | { id, kind: 'leave', who, now } | { id, kind: 'wait', ms }
 */

import '../src/engine/talks.js';
import { fitSelf, fitTo } from './fit.js';
import { Refusal } from './child.js';

export const POSITIONS = { left: '左', center: '中', right: '右' };
export const DIRECTIONS = { center: '正面', left: '左', right: '右' };
/** ポーズ。窓が台本を読む時の表を、逆に引く */
export const POSES = Object.fromEntries(Object.entries(globalThis.kitsuneTalks.poses).map(([name, id]) => [id, name]));
export const USUAL_POSE = 'usual';
/** 台詞の時だけのポーズ。ずっと手を振ったり、咳払いしたりする子にはしない */
const MOMENTARY = new Set(['wave', 'mouth', 'cough', 'fingertips', 'tilt', 'clap']);
/** ふだんのポーズに選べる物 */
export const USUAL_POSES = Object.fromEntries(Object.entries(POSES).filter(([id]) => id !== USUAL_POSE && !MOMENTARY.has(id)));
const DOWN = 'down';
export const canPose = (child) => child.piece.kind === 'vrm';
export const SLOTS = {
  朝: '5時〜10時', 昼: '10時〜14時', 午後: '14時〜18時', 夕方: '18時〜22時', 夜: '22時〜0時', 深夜: '0時〜5時',
  朝焼け: '日の出の前後。季節で動く', 夕焼け: '日の入りの前後。季節で動く',
};
export const WEEKDAYS = ['月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日', '日曜日'];
export const MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
export const SIZES = { small: '小さめ', normal: 'ふつう', large: '大きめ' };

/** 迎えられる人数。一度に立つのは三人までで、場面ごとに入れ替わる。VRM は一人ずつが重いので、少なめ */
export const CHILDREN = { png: 8, vrm: 5 };
const STAGE = 3; // 一度に立てる人数（左・中・右）
export const LIMITS = { children: Math.max(...Object.values(CHILDREN)), faces: 24, scenes: 200, rows: 200, words: 2000, wait: 600000 };
export const NORMAL = '通常';
export const normalKey = (kind) => (kind === 'vrm' ? 'neutral' : 'normal');

/** 顔の絵にぴったり重ねる絵 */
export const PARTS = { shut: '目を閉じた絵', half: '目を半分閉じた絵', open: '口を開けた絵' };
/** 横を向いた絵。左右を裏返すと和服の合わせが逆になるので、勝手には作らない（裏返すのは、頼まれた時だけ） */
export const TURNS = { left: '左向き', right: '右向き' };
export const turnsOf = (face) => Object.keys(TURNS).map((dir) => face.turns?.[dir]).filter(Boolean);
/** その子の絵を全部。顔ごとに、正面・左・右の順 */
const looksOf = (child) => child.faces.flatMap((face) => [face, ...turnsOf(face)]);
/** その向きを向けるか。VRM はどちらも向ける */
export const canTurn = (child, dir) => dir === 'center' || child.piece.kind === 'vrm' || child.faces.some((face) => face.turns?.[dir]);
export const anyTurns = (doc) => ['left', 'right'].some((dir) => doc.children.some((child) => canTurn(child, dir)));

const newTurn = (child, face, dir, piece) => ({ key: `${face.key}:${dir}`, name: TURNS[dir], piece, fit: fitTo(child.piece, piece), zoom: 1, shift: 0 });

/** 横を向いた絵を付ける。piece が無ければ外す */
export function setTurn(doc, child, face, dir, piece) {
  const { [dir]: gone, ...others } = face.turns ?? {};
  face.turns = piece ? { ...others, [dir]: newTurn(child, face, dir, piece) } : others;
  tidyFaces(doc, child);
}

/** 裏返した絵を、横を向いた絵にする。大きさと立つ所は、元の絵の鏡写し。parts は、一緒に裏返した瞬きと口の絵 */
export function setFlipped(doc, child, face, dir, piece, parts) {
  const { fit, zoom, shift } = face.piece ? face : { fit: fitSelf(child.piece), zoom: 1, shift: 0 };
  const turn = { key: `${face.key}:${dir}`, name: TURNS[dir], piece, fit: { ...fit, x: 1 - fit.x }, zoom, shift: -shift, parts, flipped: true };
  face.turns = { ...face.turns, [dir]: turn };
  tidyFaces(doc, child);
}

const partsOf = (face) => Object.keys(PARTS).map((part) => face.parts?.[part]).filter(Boolean);

/** ぴったり重ねられるか（縦横の比が同じか） */
const overlaps = (a, b) => Math.abs((a.width * b.height) / (b.width * a.height) - 1) < 0.003;

/** 瞬きか口の絵を付ける。piece が無ければ外す */
export function setPart(child, face, part, piece) {
  if (piece && !overlaps(face.piece ?? child.piece, piece)) {
    const { width, height } = face.piece ?? child.piece;
    throw new Refusal(`「${face.name}」の絵と縦横の形が違うので、重ねられません。同じ大きさ（${width}×${height}）の絵を選んでください。`);
  }
  const { [part]: gone, ...others } = face.parts ?? {};
  face.parts = piece ? { ...others, [part]: piece } : others;
}

let count = 0;
export const newId = () => `n${++count}`;

/** 額縁の太さ。size は窓の設定に書く値（無ければ、窓の決まりのまま） */
export const FRAMES = { none: { name: 'なし', size: '0px' }, thin: { name: '細い', size: '6px' }, normal: { name: 'ふつう' }, thick: { name: '太い', size: '24px' } };
/** 子が立つまで、窓をどう閉めておくか */
export const WAITINGS = { mist: '曇り硝子（角から子が顔を出す）', shoji: '障子（狐の影が映る）', none: '閉めない' };
const SPOTS = ['back', 'frame', 'wall', 'face', 'icon'];

/** はじめの飾り。色は窓の決まり（window.css）と同じ */
export const plainRoom = () => ({ back: null, mode: 'outdoor', frame: null, width: 'normal', frameColor: '#2a1a0a', wall: null, wallColor: '#0a0a1a', waiting: 'mist', face: null, icon: null });
export const isPlainRoom = (room) => Object.entries(plainRoom()).every(([key, value]) => key === 'mode' || room[key] === value);

/** 透けた所があるか。部屋の絵の、小さな窓も見落とさない */
export const hasHole = (piece) => piece.area < 0.995;

/** 飾りの絵を置く。背景は、透けた所があれば部屋、無ければ外の景色と見ておく */
export function decorate(doc, spot, piece) {
  doc.room[spot] = piece;
  if (spot === 'back') doc.room.mode = hasHole(piece) ? 'indoor' : 'outdoor';
}

export const newDoc = () => ({ children: [], scenes: [], room: plainRoom() });
export const kindOf = (doc) => doc.children[0]?.piece.kind ?? null;
export const childOf = (doc, id) => doc.children.find((child) => child.id === id);
export const faceOf = (child, key) => child.faces.find((face) => face.key === key) ?? child.faces[0];
export const piecesOf = (doc) => [
  ...doc.children.flatMap((child) => [child.piece, ...looksOf(child).flatMap((look) => [look.piece, ...partsOf(look)])]),
  ...SPOTS.map((spot) => doc.room[spot]),
].filter(Boolean);

// ===== 文字の手入れ =====

/** 台本の中で名前として使える形にする。区切りの記号と、見えない文字を避ける */
function cleanLabel(raw) {
  const label = String(raw ?? '').replace(/[\p{Cc}\u2028\u2029]/gu, ' ').replace(/[:：【】]/g, '').trim();
  return [...label].slice(0, 40).join('').trim();
}

/** 子の名前。記法で意味を持つ言葉も避ける */
export function cleanName(raw) {
  const name = cleanLabel(raw).replace(/^(\s*即・)+/, '').trim();
  return !name || name === '退場' ? 'この子' : name;
}

/** 打たれた言葉を、台本で運べる形にする（行の頭と終わりの空白、見えない制御文字は落ちる） */
export function cleanWords(raw) {
  const words = (typeof raw === 'string' ? raw : '').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/[^\P{Cc}\n]/gu, '');
  return [...words].slice(0, LIMITS.words).join('').split('\n').map((line) => line.trim()).join('\n').trim();
}

/** 同じ名前があれば、後ろに番号を付ける */
function apart(name, taken) {
  if (!taken.has(name)) return name;
  const base = [...name].slice(0, 36).join('');
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

export function renameChild(doc, child, raw) {
  child.name = apart(cleanName(raw), new Set(doc.children.filter((c) => c !== child).map((c) => c.name)));
}

/**
 * 表情の名前は、窓ぜんぶで一つの対応表に載る。
 * 絵の子は名前が同じなら同じ札でよい。VRM は、同じ名前で中身の違う表情があれば番号で分ける
 */
export function renameFace(doc, child, face, raw) {
  const taken = new Set([NORMAL, ...child.faces.filter((f) => f !== face).map((f) => f.name)]);
  if (!face.piece) {
    for (const other of doc.children) {
      if (other !== child) for (const f of other.faces) if (f.key !== face.key) taken.add(f.name);
    }
  }
  face.name = apart(cleanLabel(raw) || '表情', taken);
}

// ===== 子 =====

export function addChild(doc, piece) {
  const child = { id: newId(), piece, name: '', home: null, size: 'normal', usual: DOWN, faces: [] };
  const key = normalKey(piece.kind);
  child.faces.push({ key, name: NORMAL });
  doc.children.push(child);
  settleHomes(doc);
  renameChild(doc, child, piece.name);
  giveFaces(doc, child);
  return child;
}

/** VRM が持っている表情を、選べるように並べる */
function giveFaces(doc, child) {
  if (child.piece.kind !== 'vrm') return;
  child.faces.length = 1;
  for (const { key, name } of child.piece.faces) {
    const face = { key, name };
    child.faces.push(face);
    renameFace(doc, child, face, name);
  }
}

/** 絵の表情を足す */
export function addFace(doc, child, piece) {
  const face = { key: newId(), name: '', piece, fit: fitTo(child.piece, piece), zoom: 1, shift: 0 };
  child.faces.push(face);
  renameFace(doc, child, face, piece.name);
  return face;
}

export function removeFace(doc, child, face) {
  child.faces = child.faces.filter((f) => f !== face);
  tidyFaces(doc, child);
}

/** 素材だけを取り替える。名前と台詞はそのまま。返り値は、元に戻す関数 */
export function replacePiece(doc, child, piece) {
  const { piece: before, faces, sample } = child;
  const rows = rowsOf(doc, child).map((row) => [row, row.face, row.dir, row.pose]);

  child.faces = sample ? [{ key: faces[0].key, name: faces[0].name }] : [...faces]; // 見本の子から自分の子に替えたら、見本の笑顔と右向きは残さない
  child.sample = false;
  if (piece.kind !== before.kind) {
    child.faces = [{ key: normalKey(piece.kind), name: NORMAL }];
    for (const [row] of rows) row.dir = row.pose = null;
  }
  child.piece = piece;
  giveFaces(doc, child);
  child.faces = child.faces.map((face) => {
    if (face.turns) {
      // 「通常」を裏返した物は、前の子の絵なので残さない
      const kept = Object.entries(face.turns).filter(([, turn]) => face.piece || !turn.flipped);
      face = { ...face, turns: Object.fromEntries(kept.map(([dir, turn]) => [dir, { ...turn, fit: fitTo(piece, turn.piece) }])) };
    }
    if (face.piece) return { ...face, fit: fitTo(piece, face.piece) };
    // 形の違う絵になったら、「通常」の瞬きと口は重ねられない
    return face.parts ? { ...face, parts: Object.fromEntries(Object.entries(face.parts).filter(([, part]) => overlaps(piece, part))) } : face;
  });
  tidyFaces(doc, child);
  return () => {
    Object.assign(child, { piece: before, faces, sample });
    for (const [row, face, dir, pose] of rows) Object.assign(row, { face, dir, pose });
  };
}

/** もう無い表情や向きを使っている行は、いつもの顔と、前のままの向きに戻す */
export function tidyFaces(doc, child) {
  for (const row of doc.scenes.flatMap((scene) => scene.rows)) {
    if (row.kind !== 'say' || row.who !== child.id) continue;
    row.face = faceOf(child, row.face).key;
    if (row.dir && !canTurn(child, row.dir)) row.dir = null;
    if (row.pose && !canPose(child)) row.pose = null;
  }
}

export const rowsOf = (doc, child) => doc.scenes.flatMap((scene) => scene.rows).filter((row) => row.who === child.id);

/** 子を外す。その子の行も消え、空になった場面も消える */
export function removeChild(doc, child) {
  doc.children = doc.children.filter((c) => c !== child);
  for (const scene of doc.scenes) scene.rows = scene.rows.filter((row) => row.who !== child.id);
  doc.scenes = doc.scenes.filter((scene) => scene.rows.some((row) => row.kind === 'say'));
  settleHomes(doc);
}

const PLACES = [[], ['center'], ['left', 'right'], ['left', 'center', 'right']];

/** 全員が一度に立てる人数を超えているか。超えていれば、ふだん立つ所が同じ子がいてもよい */
export const isCrowd = (doc) => doc.children.length > STAGE;

/** 選ばれた所はそのまま、残りの子は空いている所へ。一人の時は真ん中 */
function settleHomes(doc) {
  if (isCrowd(doc)) return;
  const taken = new Set();
  for (const child of doc.children) {
    if (doc.children.length < 2 || taken.has(child.home)) child.home = null; // 人が減って、同じ所の子だけが残った時も
    if (child.home) taken.add(child.home);
  }
}

/** 子の id -> ふだんの立つ所 */
export function homesOf(doc) {
  if (isCrowd(doc)) return crowdHomes(doc);
  const free = new Set(PLACES[doc.children.length]);
  const homes = new Map();
  for (const { id, home } of doc.children) {
    if (home) { homes.set(id, home); free.delete(home); }
  }
  for (const { id } of doc.children) {
    if (homes.has(id)) continue;
    const place = [...free][0] ?? Object.keys(POSITIONS).find((pos) => ![...homes.values()].includes(pos));
    homes.set(id, place);
    free.delete(place);
  }
  return homes;
}

/** 大勢の時は、いる子の少ない所から順に */
function crowdHomes(doc) {
  const count = { left: 0, center: 0, right: 0 };
  for (const { home } of doc.children) if (home) count[home]++;
  return new Map(doc.children.map(({ id, home }) => {
    if (home) return [id, home];
    const place = Object.keys(count).reduce((a, b) => (count[b] < count[a] ? b : a));
    count[place]++;
    return [id, place];
  }));
}

/** 全員が一度に立てない時の顔ぶれ。同じ所の子は、先の子だけ。first があれば、その子は必ず入れる */
export function castOf(doc, first) {
  if (!isCrowd(doc)) return doc.children;
  const homes = homesOf(doc);
  const cast = new Map(first ? [[homes.get(first.id), first]] : []);
  for (const child of doc.children) if (!cast.has(homes.get(child.id))) cast.set(homes.get(child.id), child);
  return doc.children.filter((child) => cast.get(homes.get(child.id)) === child);
}

/** ふだんの立つ所を変える。先に誰かいれば、入れ替わる（大勢の時は、同じ所のまま） */
export function moveHome(doc, child, pos) {
  const homes = homesOf(doc);
  if (isCrowd(doc)) {
    for (const c of doc.children) c.home = homes.get(c.id);
    child.home = pos;
    return;
  }
  const other = doc.children.find((c) => c !== child && homes.get(c.id) === pos);
  const from = homes.get(child.id);
  for (const c of doc.children) c.home = homes.get(c.id);
  if (other) other.home = from;
  child.home = pos;
}

// ===== 台本 =====

export const newScene = (rows = []) => ({ id: newId(), slot: '', day: '', draft: false, rows });
export const newSay = (child, more = {}) => ({
  id: newId(), kind: 'say', who: child.id, face: child.faces[0].key, words: '', pos: null, dir: null, pose: null, now: false, ...more,
});

/** 次の台詞の下書き。二人いれば、かわりばんこに */
export function nextSay(doc, scene, after) {
  const before = scene.rows.slice(0, after).filter((row) => row.kind === 'say');
  const last = before.at(-1);
  if (!last) return newSay(doc.children[0]);
  const i = doc.children.findIndex((child) => child.id === last.who);
  const who = before.findLast((row) => row.who !== last.who)?.who ?? doc.children[(i + 1) % doc.children.length].id;
  const child = childOf(doc, who);
  const face = before.findLast((row) => row.who === who)?.face;
  return newSay(child, { face: faceOf(child, face).key });
}

/** 場面を頭からたどる係。行を一つ渡すたびに、その時点の立つ所・向き・ポーズを答える */
export function createWalk(doc) {
  const homes = homesOf(doc);
  const at = { left: null, center: null, right: null };
  const last = new Map();
  const placeOf = (who) => Object.keys(at).find((pos) => at[pos] === who);
  /** いなくなった子は、次に出てくる時、ふだんのポーズに戻っている */
  const gone = (who) => { if (last.has(who)) last.get(who).pose = USUAL_POSE; };
  /** 前にいた所か、ふだんの所。大勢の時は、そこに誰かいれば空いている所へ。どこも空いていなければ、入れ替わる */
  const seatOf = (who) => {
    const seat = last.get(who)?.pos ?? homes.get(who);
    if (!isCrowd(doc) || !at[seat]) return seat;
    return Object.keys(at).find((pos) => !at[pos]) ?? seat;
  };

  return {
    /** いま、そこに立っている子 */
    at,
    /** 何も選ばなければ、どこに・どちら向きで立つか */
    expect: (who) => ({ pos: placeOf(who) ?? seatOf(who), dir: last.get(who)?.dir ?? 'center', pose: last.get(who)?.pose ?? USUAL_POSE }),
    step(row) {
      if (row.kind === 'wait') return {};
      const standing = placeOf(row.who);
      if (row.kind === 'leave') {
        if (standing) at[standing] = null;
        gone(row.who);
        return { pos: standing, absent: !standing };
      }
      const usual = this.expect(row.who);
      const pos = row.pos ?? usual.pos;
      const dir = row.dir ?? usual.dir;
      const pose = row.pose ?? usual.pose;
      const swapped = at[pos] !== row.who ? at[pos] : null;
      if (standing) at[standing] = null;
      at[pos] = row.who;
      if (swapped) gone(swapped);
      last.set(row.who, { pos, dir, pose, face: row.face });
      return { pos, dir, pose, usual, swapped };
    },
    faceOf: (who) => last.get(who)?.face,
  };
}

// ===== しまう形 =====

/** 文字だけの形にする。素材は、名札（id）で指す */
export function toJSON(doc) {
  const index = new Map(doc.children.map((child, i) => [child.id, i]));
  const faceIndex = (row) => {
    const child = childOf(doc, row.who);
    return child.faces.indexOf(faceOf(child, row.face));
  };
  const partIds = ({ parts = {} }) => Object.fromEntries(Object.entries(parts).map(([part, { id }]) => [part, id]));
  const lookNote = ({ piece, fit, zoom, shift, ...look }) => ({ file: piece.id, fit, zoom, shift, parts: partIds(look) });
  const turnNotes = ({ turns = {} }) => Object.fromEntries(Object.entries(turns).map(([dir, turn]) => [dir, lookNote(turn)]));
  return {
    madoya: 1,
    children: doc.children.map(({ piece, name, home, size, usual, faces, sample }) => ({
      file: piece.id, name, home, size, usual, sample: sample === true, parts: partIds(faces[0]), turns: turnNotes(faces[0]),
      faces: faces.slice(1).map((face) => (face.piece
        ? { name: face.name, ...lookNote(face), turns: turnNotes(face) }
        : { key: face.key, name: face.name })),
    })),
    room: { ...doc.room, ...Object.fromEntries(SPOTS.map((spot) => [spot, doc.room[spot]?.id ?? null])) },
    scenes: doc.scenes.map(({ slot, day, draft, rows }) => ({
      slot, day, draft,
      rows: rows.map((row) => {
        if (row.kind === 'wait') return { kind: 'wait', ms: row.ms };
        if (row.kind === 'leave') return { kind: 'leave', who: index.get(row.who), now: row.now };
        const { words, pos, dir, pose, now } = row;
        return { kind: 'say', who: index.get(row.who), face: faceIndex(row), words, pos, dir, pose, now };
      }),
    })),
  };
}

const list = (value, max) => (Array.isArray(value) ? value.slice(0, max).map(Object) : []);
const oneOf = (table, value, other) => (typeof value === 'string' && Object.hasOwn(table, value) ? value : other);
const between = (value, min, max, other) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : other);

export function cleanDay(value) {
  if (WEEKDAYS.includes(value) || MONTHS.includes(value)) return value;
  const [, month, date] = String(value ?? '').match(/^(\d{1,2})\/(\d{1,2})$/) ?? [];
  return month >= 1 && month <= 12 && date >= 1 && date <= 31 ? `${Number(month)}/${Number(date)}` : '';
}

/**
 * しまってあった形から組み直す。中身は信用せず、知っている形の値だけを拾う。
 * getPiece(名札) は、中身を調べ直した素材を返す（無い・読めない時は Refusal を投げる）
 */
export async function fromJSON(raw, getPiece) {
  if (Object(raw).madoya !== 1) throw new Refusal('この頁で作った控えではないようです。');
  const doc = newDoc();
  const readParts = async (child, face, raws) => {
    if (child.piece.kind !== 'png') return;
    for (const part of Object.keys(PARTS)) {
      const id = Object(raws)[part];
      if (id == null) continue;
      const picture = await getPiece(id);
      if (picture.kind !== 'png') throw new Refusal('この控えは、中身が食い違っています。');
      setPart(child, face, part, picture);
    }
  };
  /** 「通常」に合わせた絵を一枚読む。合わせ方は、しまってあった値を使う */
  const readLook = async (base, raw) => {
    const picture = await getPiece(raw.file);
    if (picture.kind !== 'png') throw new Refusal('この控えは、中身が食い違っています。');
    const fit = Object(raw.fit);
    return {
      piece: picture,
      fit: [fit.scale, fit.x, fit.foot].every(Number.isFinite)
        ? { scale: between(fit.scale, 0.01, 100), x: between(fit.x, -1, 2), foot: between(fit.foot, 0.1, 1), sure: fit.sure === true }
        : fitTo(base, picture),
      zoom: between(raw.zoom, 0.5, 2, 1),
      shift: between(raw.shift, -0.5, 0.5, 0),
    };
  };
  const readTurns = async (child, face, raws) => {
    if (child.piece.kind !== 'png') return;
    for (const dir of Object.keys(TURNS)) {
      const raw = Object(raws)[dir];
      if (raw == null) continue;
      const turn = { key: `${face.key}:${dir}`, name: TURNS[dir], ...await readLook(child.piece, Object(raw)) };
      await readParts(child, turn, Object(raw).parts);
      face.turns = { ...face.turns, [dir]: turn };
    }
  };
  const homes = [];
  const faceKeys = new Map(); // 子の番号 -> 表情の番号 -> key

  for (const one of list(raw.children, LIMITS.children)) {
    const piece = await getPiece(one.file);
    if (kindOf(doc) && piece.kind !== kindOf(doc)) throw new Refusal('この控えは、中身が食い違っています。');
    if (doc.children.length >= CHILDREN[piece.kind]) break;
    const child = addChild(doc, piece);
    renameChild(doc, child, one.name);
    homes.push(oneOf(POSITIONS, one.home, null));
    child.size = oneOf(SIZES, one.size, 'normal');
    child.usual = oneOf(USUAL_POSES, one.usual, DOWN);
    child.sample = one.sample === true;

    await readParts(child, child.faces[0], one.parts);
    await readTurns(child, child.faces[0], one.turns);
    const keys = [child.faces[0].key];
    for (const face of list(one.faces, LIMITS.faces)) {
      if (piece.kind === 'vrm') {
        keys.push(faceOf(child, face.key).key);
        continue;
      }
      const made = { key: newId(), name: '', ...await readLook(piece, face) };
      child.faces.push(made);
      renameFace(doc, child, made, face.name);
      await readParts(child, made, face.parts);
      await readTurns(child, made, face.turns);
      keys.push(made.key);
    }
    faceKeys.set(doc.children.length - 1, keys);
  }

  const room = Object(raw.room);
  for (const spot of SPOTS) {
    if (room[spot] == null) continue;
    const picture = await getPiece(room[spot]);
    if (picture.kind !== 'png') throw new Refusal('この控えは、中身が食い違っています。');
    decorate(doc, spot, picture);
  }
  if (['outdoor', 'indoor'].includes(room.mode)) doc.room.mode = room.mode;
  doc.room.width = oneOf(FRAMES, room.width, 'normal');
  doc.room.waiting = oneOf(WAITINGS, room.waiting, 'mist');
  for (const key of ['frameColor', 'wallColor']) if (/^#[\da-f]{6}$/i.test(room[key])) doc.room[key] = room[key];

  doc.children.forEach((child, i) => { child.home = homes[i]; }); // 人数がそろってから。途中では、同じ所の子を見分けられない
  settleHomes(doc);

  for (const one of list(raw.scenes, LIMITS.scenes)) {
    const scene = newScene();
    scene.slot = oneOf(SLOTS, one.slot, '');
    scene.day = cleanDay(one.day);
    scene.draft = one.draft === true;
    for (const row of list(one.rows, LIMITS.rows)) {
      if (row.kind === 'wait') {
        scene.rows.push({ id: newId(), kind: 'wait', ms: Math.round(between(row.ms, 0, LIMITS.wait, 1000)) });
        continue;
      }
      const child = Number.isInteger(row.who) ? doc.children[row.who] : null;
      if (!child) continue;
      if (row.kind === 'leave') scene.rows.push({ id: newId(), kind: 'leave', who: child.id, now: row.now === true });
      if (row.kind === 'say') {
        scene.rows.push(newSay(child, {
          face: faceKeys.get(row.who)[row.face] ?? child.faces[0].key,
          words: cleanWords(row.words),
          pos: oneOf(POSITIONS, row.pos, null),
          dir: piece2dir(child, row.dir),
          pose: canPose(child) ? oneOf(POSES, row.pose, null) : null,
          now: row.now === true,
        }));
      }
    }
    if (scene.rows.length) doc.scenes.push(scene);
  }
  return doc;
}

// 絵の子は、その向きの絵を持っている時だけ向ける
const piece2dir = (child, dir) => (oneOf(DIRECTIONS, dir, null) && canTurn(child, dir) ? dir : null);

// ===== 絵の大きさ =====

const TALLEST = 70; // 立たせる高さ（窓の幅に対する %）。頭の上に、吹き出し三行ぶんが残る
const WIDEST = [90, 90, 56, 44]; // 体の幅。並ぶ人数が増えるほど細く
const CEILING = 88; // 背伸びした絵でも、ここまで
const BIGNESS = { small: 0.72, normal: 1, large: 1.2 };

/** 子の絵を、窓の設定に書く形にする。表情の絵は「通常」と同じ縮尺で、足元をそろえる。横を向いた絵も同じ。返り値: key -> { piece, height, margin } */
export function picturesOf(doc, child) {
  const round = (n) => Number(n.toFixed(4));
  const { width, height, margin } = child.piece;
  const wide = width * (1 - margin.left - margin.right);
  const tall = height * (1 - margin.top - margin.bottom);
  let unit = Math.min(TALLEST / tall, WIDEST[Math.min(doc.children.length, STAGE)] / wide) * BIGNESS[child.size]; // 「通常」の絵の 1 画素の大きさ

  const looks = looksOf(child).map((face) => {
    const piece = face.piece ?? child.piece;
    const fit = face.fit ?? fitSelf(piece);
    const scale = fit.scale * (face.zoom ?? 1);
    return { key: face.key, piece, fit, scale, shift: face.shift ?? 0, body: (fit.foot - piece.margin.top) * piece.height * scale };
  });
  unit = Math.min(unit, CEILING / Math.max(...looks.map((look) => look.body)));

  return new Map(looks.map(({ key, piece, fit, scale, shift, body }) => {
    const x = fit.x - (shift * tall) / (piece.width * scale);
    return [key, {
      piece,
      height: round(body * unit),
      // 左右は、差だけが効く。真ん中に置きたい所が x に来るように書く
      margin: {
        top: piece.margin.top, right: round(piece.margin.left + 1 - 2 * x), bottom: round(1 - fit.foot), left: piece.margin.left,
      },
    }];
  }));
}
