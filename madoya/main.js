/**
 * 指組狐の窓屋さん — 子を立たせる → 台本を書く → 書き出す
 *
 * 中身は doc.js の形で一つだけ持ち、変わるたびに「見本の窓」「札」「しまってある分」を合わせる。
 * ファイルの中身と、そこに書かれた文字は、信用しない物として扱う（頁には textContent でだけ入れる）。
 */

import './madoya.css';
import { createPlaces } from '../src/engine/places.js';
import { checkFiles, lightened, mirrored, readPiece, Refusal, squared } from './child.js';
import {
  addChild, addFace, childOf, CHILDREN, decorate, kindOf, LIMITS, newDoc, PARTS, piecesOf, removeChild, replacePiece, rowsOf, setFlipped, setPart, setTurn, tidyFaces, TURNS,
} from './doc.js';
import { previewTalk, readScript, scenesText, standTalk } from './script.js';
import { worldFiles } from './world.js';
import { createSample } from './sample.js';
import { createKeep, Elsewhere, readBackup, writeBackup } from './keep.js';
import { childCards } from './children-ui.js';
import { roomCards } from './room-ui.js';
import { createRope } from './himo.js';
import { sampleDoc } from './mihon.js';
import { createShokunin } from './shokunin.js';
import { addScene, relabel, sceneCards } from './scenes-ui.js';
import { button, download, h, onSay, openFold, refill, say } from './ui.js';
import { writeZip } from './zip.js';

const $ = (id) => document.getElementById(id);

// この頁は、窓の置き場の一つ下（madoya/）にある。base の書き方に頼らず、頁の住所から数える
const here = new URL(location.pathname.replace(/\/[^/]*\.html$/, '/').replace(/\/?$/, '/'), location.origin);
const places = createPlaces('mado', new URL('../', here).href);

const MAX_TOTAL = 600 * 1024 * 1024; // 素材ぜんぶの重さ。これより重いと、書き出す時に倒れかねない

let doc = newDoc();
let trial = null; // 立つかどうか、まだ分からない子（VRM） { child, revert: 立たなかった時に戻す関数 }
let undo = null; // 消す前の台本 { scenes, message }

const childStatus = (...args) => say($('child-status'), ...args);

// ===== 見本の窓 =====

// 立てている途中で頁ごと落ちたら、次に開いた時は、自動では立てない（落ち続けて、控えも出せなくなるのを防ぐ）
const MARK = 'madoya-standing';
const mark = (on) => {
  try {
    if (on) localStorage.setItem(MARK, '1');
    else localStorage.removeItem(MARK);
  } catch { /* 使えない設定なら、しるし無しで進む */ }
};
const fellLastTime = (() => {
  try { return localStorage.getItem(MARK) === '1'; } catch { return false; }
})();
let held = false; // 見本を立てるのを待っているか
window.addEventListener('pagehide', () => mark(false));

const sample = createSample($('sample'), places, {
  onBuild() { mark(kindOf(doc) === 'vrm'); },
  onShow() {
    mark(false);
    if (trial) childStatus(`${trial.child.name}が立ちました。`);
    trial = null;
  },
  onFail() {
    mark(false);
    const why = 'ファイルが壊れているか、このブラウザが立体の表示に対応していないようです。';
    if (!trial) {
      say($('sample-status'), `見本の窓を出せませんでした。${why}台本はそのまま書けます。`, true);
      return;
    }
    trial.revert();
    trial = null;
    childStatus(`この子を立たせられませんでした。${why}`, true);
    settle();
  },
});

function showSample(talk) {
  $('sample-empty').hidden = doc.children.length > 0;
  if (held) return;
  say($('sample-status'), '');
  sample.show(doc, talk);
}

function play(scene, from) {
  if (held) release();
  const talk = previewTalk(doc, scene, from);
  if (!talk) return;
  showSample(talk);
  setPlayed(true);
  lightRope();
}

function release() {
  held = false;
  $('sample-held').hidden = true;
}

// ===== 鈴紐 =====

const PLAYED = 'madoya-played'; // 台詞を流してみた事があるか。中身には残らないので、別に覚える
let played = (() => {
  try { return localStorage.getItem(PLAYED) === '1'; } catch { return false; }
})();
function setPlayed(on) {
  played = on;
  try {
    if (on) localStorage.setItem(PLAYED, '1');
    else localStorage.removeItem(PLAYED);
  } catch { /* 使えない設定なら、開いている間だけ覚えておく */ }
}

const shop = new URL('../mise/index.html', here);
async function shopIsOpen() {
  try {
    const page = await (await fetch(shop, { cache: 'no-cache' })).text();
    return page.includes('id="beyond"'); // 店先が無い時に、別の頁が返ることがある
  } catch {
    return false;
  }
}

/** 店先へ行く。書きかけを、しまえてから。向こうの窓も、しまってある分を読む */
async function goShop(note, query = '') {
  if (!await shopIsOpen()) note.textContent = '店先に、つながりませんでした。';
  else if (piecesOf(doc).length && !await keepNow()) note.textContent = '保存できていないので、店先へはまだ行けません。「5. 続きをとっておく」を見てください。';
  else location.href = shop.href + query;
}
const rope = createRope($('himo'), $('himo-note'), () => goShop($('himo-note'), '?mine'));

const shokunin = createShokunin($('shokunin'));
onSay((el, message, trouble) => {
  if (el.id === 'keep-status' && !trouble) return; // 自動の保存のたびに笑うと、うるさい
  shokunin.hear(message, trouble);
});
let ropeFull = true; // 開いた時にもう灯っていた分では、喜ばない
function lightRope() {
  const full = rope.light(doc, played);
  if (full && !ropeFull) shokunin.cheer();
  ropeFull = full;
}

shopIsOpen().then((open) => { $('shop').hidden = !open; });
$('shop').querySelector('a').addEventListener('click', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return; // 別のタブで開く時は、そのまま
  e.preventDefault();
  goShop($('shop').querySelector('span'));
});

// ===== 中身が変わった時 =====

const actions = {
  changed(look) { settle({ look }); },
  renamed(message) {
    if (message) childStatus(message);
    relabel(doc, $('scenes'));
    drawExport();
    showSample();
    keepLater();
  },
  nudged: ((timer) => (look) => {
    clearTimeout(timer);
    timer = setTimeout(() => { showSample(standTalk(doc, look)); keepLater(); }, 120);
  })(),
  look(child, face, dir) { showSample(standTalk(doc, { child, face, dir })); },
  takeFaces: (child, files) => take(files, { facesOf: child.id }),
  replace: (child, files) => take(files, { instead: child.id }),
  takeRoom: (spot, files) => takeRoom(spot, files),
  takePart: (child, face, part, files, dir) => takePart(child.id, face.key, part, files, dir),
  takeTurn: (child, face, dir, files) => takeTurn(child.id, face.key, dir, files),
  lighten: (child) => lighten(child.id),
  flip: (child, face, dir) => flip(child.id, face.key, dir),
  tryWaiting() {
    if (sample.tryWaiting(doc.room)) $('sample').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    else say($('room-status'), '子を一人立たせると、見本の窓で見られます。');
  },
  remove(child) {
    const lines = rowsOf(doc, child).length;
    const words = lines ? `この子の出てくる台本 ${lines} 行も、一緒に消えます。` : '';
    if (!confirm(`${child.name}を外します。${words}よろしいですか。`)) return;
    if (trial?.child === child) trial = null;
    removeChild(doc, child);
    undo = null; // 前の台本には、もういない子が出てくる
    childStatus(`${child.name}を外しました。`);
    settle();
  },

  edited(focus) { drawScenes(focus); drawExport(); keepLater(); },
  typed() { keepLater(); },
  play,
  forget(message) { undo = { scenes: structuredClone(doc.scenes), message }; },
};

function drawChildren() {
  refill($('children'), () => childCards(doc, sample.urlOf, actions));
  drawWeight();
  const { length } = doc.children;
  $('drop').hidden = length >= CHILDREN[kindOf(doc) ?? 'png'];
  $('mihon').hidden = length > 0;
  $('drop-title').textContent = length ? `もう一人${length < 3 ? '立たせる' : '迎える'}なら、ここに落としてください。` : 'ここに、VRM か立ち絵を落としてください。';
}

function drawScenes(focus) {
  $('script').hidden = !doc.children.length;
  $('script-empty').hidden = doc.children.length > 0;
  refill($('scenes'), () => sceneCards(doc, actions), focus);
  refill($('undo'), () => undo && [undo.message, ' ', button('元に戻す', '元に戻す', () => {
    doc.scenes = undo.scenes;
    undo = null;
    for (const child of doc.children) tidyFaces(doc, child); // その間に消えた表情がある
    actions.edited();
  }, { class: 'plain' })]);
}

function drawRoom() {
  refill($('room'), () => roomCards(doc, sample.urlOf, actions));
}

function drawExport() {
  lightRope();
  $('export').disabled = !doc.children.length;
  say($('export-status'), '');
  const drafts = doc.scenes.filter((scene) => scene.draft).length;
  $('export-drafts').textContent = drafts ? `書きかけの場面が${drafts}つあります。書き出す窓には入りません。` : '';
  refill($('terms'), () => doc.children.filter((child) => child.piece.terms).map(({ name, piece: { terms } }) => h('details', { class: 'fold terms', open: true },
    h('summary', {}, `${name}の利用条件`),
    terms.warnings.map((text) => h('p', { class: 'note' }, text)),
    h('dl', {}, terms.rows.flatMap(([title, text]) => [h('dt', {}, title), h('dd', {}, text)])),
    h('p', { class: 'small' }, 'VRM の中に書かれている利用条件を、分かりやすく言いかえたものです。正確な内容は、作者の利用規約で確かめてください。'))));
}

/** 子が変わった後、全部を合わせる */
function settle({ look, keep = true } = {}) {
  if (doc.children.length && !doc.scenes.length) addScene(doc);
  drawChildren();
  drawScenes();
  drawRoom();
  drawExport();
  showSample(look && standTalk(doc, look));
  if (keep) keepLater();
}

// ===== 1. 子を立たせる =====

let queue = Promise.resolve(); // 続けて落とされても、受け取った順に一つずつ
let epoch = 0; // 全部を入れ替えるたびに進む。その前に落とされた分は、もう立てない

function take(files, { hasFolder, ...to } = {}) {
  const mine = epoch;
  queue = queue.then(async () => {
    if (mine !== epoch) return;
    try {
      checkFiles(files, hasFolder);
      if (files.some((file) => /\.zip$/i.test(file.name))) {
        if (files.length > 1) throw new Refusal('控えは、一つだけ落としてください。');
        await loadBackup(files[0]);
        return;
      }
      childStatus('読んでいます…');
      await admit(files, to, () => mine === epoch);
    } catch (err) {
      if (mine !== epoch) return;
      if (!(err instanceof Refusal)) console.error(err);
      childStatus(err instanceof Refusal ? err.message : 'このファイルは読めませんでした。別の物で試してください。', true);
    }
  });
  return queue;
}

/** VRM を、軽くした写しに替える。立てなければ、元のまま */
function lighten(childId) {
  const mine = epoch;
  queue = queue.then(async () => {
    const child = childOf(doc, childId);
    if (mine !== epoch || child?.piece.kind !== 'vrm' || child.piece.terms.change === 'no') return;
    const before = child.piece;
    childStatus(`${child.name}を軽くしています…`);
    try {
      const piece = await lightened(before, (n, all) => childStatus(`${child.name}を軽くしています…（絵 ${n}／${all}）`));
      if (mine !== epoch || !doc.children.includes(child) || child.piece !== before) return;
      if (!piece) {
        childStatus(`${child.name}は、これ以上は軽くなりませんでした。`);
        return;
      }
      await tryOut(child, replacePiece(doc, child, piece), () => mine === epoch);
      if (mine !== epoch) return;
      const size = (one) => (one.blob.size / 1048576).toFixed(1);
      if (child.piece === piece) childStatus(`${child.name}を軽くしました（${size(before)}MB → ${size(piece)}MB）。`);
      else childStatus(`${child.name}の軽くした写しは、うまく立てませんでした。元の VRM に戻してあります。`, true);
    } catch (err) {
      if (mine !== epoch) return;
      if (!(err instanceof Refusal)) console.error(err);
      childStatus(err instanceof Refusal ? err.message : 'この VRM は軽くできませんでした。このままで使えます。', true);
    }
  });
  return queue;
}

const HEAVY = 60 * 1024 * 1024; // 子のファイルがこれを超えたら、一言添える
/** VRM は、人数が増えると重くなる。書き出す前に分かるように */
function drawWeight() {
  const total = doc.children.reduce((n, { piece }) => n + piece.blob.size, 0);
  $('weight').hidden = kindOf(doc) !== 'vrm';
  $('weight').textContent = `VRM は、合わせて ${Math.round(total / 1048576)}MB です。${total > HEAVY ? `重めなので、上げるのに時間が掛かり、スマホでは書きかけを保存しきれないこともあります。${doc.children.some(({ piece }) => !piece.light && piece.terms?.change !== 'no') ? 'それぞれの子の「重さ」から、軽くできます。' : '控えも書き出しておいてください。'}` : ''}窓を見る人には、場面に出る子の分だけが届きます。`;
}

function weigh(more) {
  const total = [...more, ...piecesOf(doc)].reduce((n, piece) => n + piece.blob.size, 0);
  if (total > MAX_TOTAL) throw new Refusal('ファイルを全部合わせると重すぎます。軽い物にするか、数を減らしてください。');
}

// 小さく使う絵は、まわりの余白を落として、真四角に縮めてから持つ
const SQUARES = { face: { side: 600, foot: true }, icon: { side: 512 } };

/** 飾りの絵を受け取る */
const takeRoom = (spot, files) => takePicture(files, (...args) => say($('room-status'), ...args), (piece) => {
  decorate(doc, spot, piece);
  settle();
  return '絵を置きました。';
}, SQUARES[spot]);

/** 瞬きや口の絵を受け取る */
const takePart = (childId, key, part, files, dir) => takePicture(files, childStatus, (piece) => {
  const child = childOf(doc, childId);
  const face = child?.faces.find((one) => one.key === key);
  const look = dir ? face?.turns?.[dir] : face;
  if (!look) return ''; // 読んでいる間に、外された
  setPart(child, look, part, piece);
  settle({ look: { child, face, dir } });
  return `${child.name}の「${face.name}${dir ? `・${look.name}` : ''}」に、${PARTS[part]}を足しました。`;
});

/** 横を向いた絵を受け取る */
const takeTurn = (childId, key, dir, files) => takePicture(files, childStatus, (piece) => {
  const child = childOf(doc, childId);
  const face = child?.faces.find((one) => one.key === key);
  if (!face) return '';
  setTurn(doc, child, face, dir, piece);
  settle({ look: { child, face, dir } });
  return `${child.name}の「${face.name}」に、${TURNS[dir]}の絵を足しました。台本の「立つ所」の所で、向きを選べます。`;
});

/** 正面の絵を裏返して、横を向いた絵にする。「通常」で頼まれたら、その向きの絵がまだ無い表情も一緒に作る */
function flip(childId, key, dir) {
  const mine = epoch;
  queue = queue.then(async () => {
    const child = childOf(doc, childId);
    const asked = child?.faces.find((one) => one.key === key);
    if (mine !== epoch || !asked) return;
    childStatus('裏返しています…');
    try {
      const faces = (asked === child.faces[0] ? child.faces : [asked]).filter((face) => !face.turns?.[dir]);
      const made = [];
      for (const face of faces) {
        const parts = {};
        for (const [part, piece] of Object.entries(face.parts ?? {})) parts[part] = await mirrored(piece);
        made.push([face, await mirrored(face.piece ?? child.piece), parts]);
      }
      if (mine !== epoch || !doc.children.includes(child)) return;
      weigh(made.flatMap(([, piece, parts]) => [piece, ...Object.values(parts)]));
      for (const [face, piece, parts] of made) setFlipped(doc, child, face, dir, piece, parts);
      settle({ look: { child, face: asked, dir } });
      childStatus(`${child.name}の絵を裏返して、${TURNS[dir]}の絵を${made.length > 1 ? `表情の分も合わせて${made.length}枚` : ''}作りました。台本の「立つ所」の所で、向きを選べます。`);
    } catch (err) {
      if (mine !== epoch) return;
      if (!(err instanceof Refusal)) console.error(err);
      childStatus(err instanceof Refusal ? err.message : 'この絵は裏返せませんでした。', true);
    }
  });
  return queue;
}

/** 絵を一枚だけ受け取る。put(素材) が置いて、知らせの言葉を返す。square: 真四角に縮める時の形 */
function takePicture(files, status, put, square) {
  const mine = epoch;
  queue = queue.then(async () => {
    if (mine !== epoch) return;
    try {
      if (files.length !== 1) throw new Refusal('絵は、一枚だけ選んでください。');
      status('読んでいます…');
      let piece = await readPiece(files[0]);
      if (piece.kind !== 'png') throw new Refusal('ここに置けるのは、絵（PNG・WebP・JPEG）だけです。');
      if (square) piece = await readPiece(await squared(piece, square));
      if (mine !== epoch) return;
      weigh([piece]);
      status(put(piece));
    } catch (err) {
      if (mine !== epoch) return;
      if (!(err instanceof Refusal)) console.error(err);
      status(err instanceof Refusal ? err.message : 'この絵は読めませんでした。別の物で試してください。', true);
    }
  });
  return queue;
}

const WHY_NOT_MIXED = '立体の子（VRM）と立ち絵の子は、同じ窓に並べられません。窓の中の仕組みが別々で、一度に片方しか動かせないためです。';

/** 受け取る。全部読めて、全員入れる時だけ、中身を変える */
async function admit(files, { facesOf, instead }, current) {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
  const pieces = [];
  for (const file of sorted) {
    try {
      pieces.push(await readPiece(file));
    } catch (err) {
      if (err instanceof Refusal && files.length > 1) err.message = `${file.name}: ${err.message}`;
      throw err;
    }
    if (!current()) return;
  }
  const kinds = new Set(pieces.map((piece) => piece.kind));
  const [kind] = kinds;
  const target = childOf(doc, facesOf ?? instead);
  if ((facesOf || instead) && !target) return; // 読んでいる間に、外された
  if (kinds.size > 1) throw new Refusal(`${WHY_NOT_MIXED}どちらかだけを落としてください。`);
  if (doc.children.length && kind !== kindOf(doc) && !(instead && doc.children.length === 1)) {
    const now = kindOf(doc) === 'vrm' ? '立体の子' : '立ち絵の子';
    throw new Refusal(`${WHY_NOT_MIXED}いまは${now}がいるので、同じ種類の子を落としてください。`);
  }

  weigh(pieces);

  if (instead) {
    if (pieces.length > 1) throw new Refusal('取り替えるファイルは、一つだけ選んでください。');
    const { sample: wasSample } = target;
    const wasFlipped = Object.values(target.faces[0].turns ?? {}).some((turn) => turn.flipped);
    const revert = replacePiece(doc, target, pieces[0]);
    childStatus(`${target.name}を取り替えました。${wasSample ? '見本の笑顔と右向きは外したので、いまはどの台詞も、この絵で立ちます。' : ''}${wasFlipped ? '前の絵を裏返した物は外しました。「横を向いた絵」から、作り直せます。' : ''}`);
    if (kind === 'vrm') await tryOut(target, revert, current);
    else settle();
    return;
  }

  if (facesOf) {
    await admitFaces(target, pieces, current);
    return;
  }

  // 絵が何枚か来たら、同じ子の表情違い。VRM は一つが一人
  const newcomers = kind === 'png' ? 1 : pieces.length;
  if (doc.children.length + newcomers > CHILDREN[kind]) {
    throw new Refusal(`迎えられるのは、${kind === 'vrm' ? 'VRM の子は' : '立ち絵の子は'}${CHILDREN[kind]}人までです。${doc.children.length ? 'だれかを外してから、落としてください。' : ''}`);
  }
  if (kind === 'png') {
    if (pieces.length - 1 > LIMITS.faces) throw new Refusal(`表情の絵は、一人に${LIMITS.faces}枚までです。`);
    const child = addChild(doc, pieces[0]);
    childStatus(`${child.name}が立ちました。`);
    settle({ look: { child, face: child.faces[0] } });
    if (pieces.length > 1) {
      openFold(`${child.id}:表情`);
      await admitFaces(child, pieces.slice(1), current);
      childStatus(`${pieces.length}枚を、同じ子の表情として受け取りました。「${pieces[0].name}」を、いつもの顔（通常）にしています。`);
    }
    return;
  }
  childStatus('支度をしています…');
  for (const piece of pieces) {
    const child = addChild(doc, piece);
    await tryOut(child, () => removeChild(doc, child), current); // 一人ずつ立てて、だめな子だけを断る
    if (!current()) return;
  }
}

/** VRM は、立ててみるまで分からない。立つか、だめで戻すまで待つ */
async function tryOut(child, revert, current) {
  release();
  trial = { child, revert };
  settle({ look: { child, face: child.faces[0] } }); // 大勢の時も、確かめる子は必ず立たせる
  while (trial?.child === child && current()) await new Promise((resolve) => setTimeout(resolve, 50));
}

async function admitFaces(child, pieces, current) {
  if (child.faces.length - 1 + pieces.length > LIMITS.faces) throw new Refusal(`表情の絵は、一人に${LIMITS.faces}枚までです。`);
  openFold(`${child.id}:表情`);
  const added = [];
  for (const piece of pieces) {
    childStatus(`大きさをそろえています…（${added.length + 1}／${pieces.length}）`);
    await new Promise((resolve) => setTimeout(resolve)); // 知らせを見せてから、重い計算をする
    if (!current() || !doc.children.includes(child)) return;
    added.push(addFace(doc, child, piece));
  }
  childStatus(`${child.name}に、表情を${added.length}つ足しました。`);
  settle({ look: { child, face: added.at(-1) } });
}

$('file').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = ''; // 同じファイルをもう一度選べるように
  if (files.length) take(files);
});

/** 見本の三人を呼ぶ。飾りは、先に選んであれば残す */
$('mihon-start').addEventListener('click', () => {
  const mine = epoch;
  queue = queue.then(async () => {
    if (mine !== epoch || doc.children.length) return;
    childStatus('見本の三人を呼んでいます…');
    let next;
    try {
      next = await sampleDoc(new URL('../worlds/', here));
    } catch (err) {
      console.error(err);
      if (mine === epoch) childStatus('見本の三人を呼べませんでした。ネットにつながっているか確かめて、もう一度押してください。', true);
      return;
    }
    if (mine !== epoch) return;
    next.room = doc.room;
    become(next);
    settle();
    showSample(previewTalk(doc, doc.scenes[0]));
    childStatus('アリス・ボブ・キャロルが立ちました。名前も絵も台詞も、好きに替えられます。絵は「立つ所・取り替え・外す」から。');
  });
});

// どこに落としても受け取る（枠を外れると、ブラウザがファイルを開いて頁が消えてしまう）
let inside = 0;
const over = (n) => {
  inside = Math.max(0, n);
  document.body.classList.toggle('over', inside > 0);
};
window.addEventListener('dragenter', () => over(inside + 1));
window.addEventListener('dragleave', () => over(inside - 1));
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  over(0);
  const hasFolder = [...e.dataTransfer.items].some((item) => item.webkitGetAsEntry?.()?.isDirectory);
  const spot = e.target.closest?.('[data-spot]')?.dataset.spot;
  if (spot && !hasFolder && e.dataTransfer.files.length) takeRoom(spot, [...e.dataTransfer.files]);
  else take([...e.dataTransfer.files], { hasFolder });
});

// ===== 2. 台本を書く =====

$('add-scene').addEventListener('click', () => {
  if (doc.scenes.length >= LIMITS.scenes) return;
  const scene = addScene(doc);
  actions.edited(`${scene.rows[0].id}:言葉`);
});

const textStatus = (...args) => say($('text-status'), ...args);

$('text-out').addEventListener('click', () => {
  $('text').value = scenesText(doc, { drafts: true });
  textStatus('いまの台本を、文字にしました。');
});

function takeText(replace) {
  const { scenes, errors } = readScript(doc, $('text').value);
  refill($('text-errors'), () => errors.slice(0, 50).map((text) => h('li', {}, text)));
  if (!scenes.length) {
    textStatus('読める場面がありませんでした。台本は、そのままにしてあります。', true);
    return;
  }
  // 何も書いていない場面は、数に入れない
  const kept = replace ? [] : doc.scenes.filter((scene) => scene.rows.length > 1 || scene.rows.some((row) => row.kind !== 'say' || row.words));
  if (kept.length + scenes.length > LIMITS.scenes) {
    textStatus(`場面は${LIMITS.scenes}までです。少し減らしてください。`, true);
    return;
  }
  actions.forget(replace ? '台本を、貼った物に入れ替えました。' : `貼った台本から、場面を${scenes.length}つ足しました。`);
  doc.scenes = [...kept, ...scenes];
  actions.edited();
  textStatus(`${scenes.length}つの場面を読みました。${errors.length ? `読めない所が${errors.length}か所ありました。` : ''}`, errors.length > 0);
}
$('text-add').addEventListener('click', () => takeText(false));
$('text-replace').addEventListener('click', () => takeText(true));

// ===== 4. 書き出す =====

/** 窓の本体（組み立て済み）を受け取る */
async function fetchBody() {
  const get = async (file) => {
    const res = await fetch(places.site(`madoya/body/${file}`), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${file} を受け取れませんでした（${res.status}）`);
    return res;
  };
  const list = await (await get('files.json')).json();
  return Promise.all(list.map(async ({ as, file, size }) => {
    const data = new Uint8Array(await (await get(file)).arrayBuffer());
    if (data.length !== size) throw new Error(`${file} の大きさが違います（${data.length} / ${size}）`);
    return { name: as, data };
  }));
}

$('export').addEventListener('click', async () => {
  const silent = !doc.scenes.some((scene) => !scene.draft && scene.rows.some((row) => row.kind === 'say' && row.words.trim()));
  $('export').disabled = true;
  say($('export-status'), '綴じています…');
  let message;
  try {
    const icon = await fetch(places.asset('icon-512.png'));
    if (!icon.ok) throw new Error(`窓の印を受け取れませんでした（${icon.status}）`);
    const mine = worldFiles(doc, await icon.blob()); // ここの中身で綴じる
    const zip = writeZip([...await fetchBody(), ...await mine]);
    download(zip, 'mado.zip');
    message = [`mado.zip ができました（${(zip.size / 1048576).toFixed(1)}MB）。開いて、中身を全部、自分のサイトなどに上げてください。${silent ? '流す台詞がまだ無いので、黙って立っています。' : ''}`];
  } catch (err) {
    console.error(err);
    message = ['書き出せませんでした。ネットにつながっているか確かめて、もう一度押してください。', true];
  }
  $('export').disabled = !doc.children.length;
  say($('export-status'), ...message);
});

// ===== 5. しまっておく =====

const keep = createKeep();
const keepStatus = (...args) => say($('keep-status'), ...args);
let keepTimer = 0;
let keeping = Promise.resolve();
let kept = false; // しまえた事があるか

function keepLater() {
  lightRope();
  clearTimeout(keepTimer);
  keepTimer = setTimeout(keepNow, 600);
}

/** しまう。しまえたら true を返す */
function keepNow() {
  clearTimeout(keepTimer);
  keepTimer = 0;
  const mine = doc;
  keeping = keeping.then(async () => {
    if (mine !== doc) return false;
    try {
      await keep.save(doc);
      kept = true;
      keepStatus(`このブラウザに保存しました（${new Date().toLocaleTimeString('ja', { hour: '2-digit', minute: '2-digit' })}）。`);
      return true;
    } catch (err) {
      if (err instanceof Elsewhere) {
        keepStatus('この頁を、別のタブでも開いているようです。向こうの分を守るため、こちらは保存していません。こちらを残すなら、控えを書き出してください。', true);
        return false;
      }
      console.warn('保存できませんでした', err);
      const full = err?.name === 'QuotaExceededError';
      keepStatus(`${full ? '保存する場所が足りず' : 'このブラウザの中に'}、保存できませんでした。${kept ? '残っているのは、前に保存した分です。' : ''}頁はこのまま使えます。閉じる前に、控えを書き出してください。`, true);
      return false;
    }
  });
  return keeping;
}

// 閉じる・ほかの頁へ移る前に、待っている分をしまう
document.addEventListener('visibilitychange', () => { if (document.hidden && keepTimer) keepNow(); });
window.addEventListener('pagehide', () => { if (keepTimer) keepNow(); });

/** 中身を丸ごと入れ替える */
function become(next) {
  epoch++;
  doc = next;
  trial = null;
  undo = null;
  release();
  $('text').value = '';
  $('text-errors').replaceChildren();
  textStatus('');
  childStatus('');
  say($('room-status'), '');
  if (doc.scenes.length) openFold(`${doc.scenes[0].id}:場面`);
}

$('backup').addEventListener('click', async () => {
  try {
    download(await writeBackup(doc), 'madoya-hikae.zip');
    keepStatus('控え（madoya-hikae.zip）を書き出しました。');
  } catch (err) {
    console.error(err);
    keepStatus('控えを書き出せませんでした。', true);
  }
});

async function loadBackup(file) {
  const mine = epoch;
  keepStatus('控えを読んでいます…');
  childStatus('');
  let next;
  try {
    next = await readBackup(file);
  } catch (err) {
    if (!(err instanceof Refusal)) console.error(err);
    if (mine === epoch) {
      const reason = err instanceof Refusal ? err.message : 'この控えは読めませんでした。';
      keepStatus(`${reason}（いまの中身は、そのままです）`, true);
      $('keep-status').scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (mine !== epoch) return;
  if (piecesOf(doc).length && !confirm('いまの中身は消えて、控えの中身に替わります。よろしいですか。')) {
    keepStatus('控えは読み込みませんでした。');
    return;
  }
  become(next);
  keepStatus('控えを読み込みました。');
  settle();
}

$('restore').addEventListener('change', (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (file) queue = queue.then(() => loadBackup(file));
});

$('erase').addEventListener('click', async () => {
  if (!confirm('子も台本も全部消して、最初からにします。元には戻せません。よろしいですか。')) return;
  clearTimeout(keepTimer);
  keepTimer = 0;
  setPlayed(false);
  become(newDoc());
  settle({ keep: false });
  keeping = keeping.then(async () => {
    try {
      await keep.clear();
      kept = false;
      keepStatus('全部消しました。');
    } catch (err) {
      console.warn('消せませんでした', err);
      keepStatus('頁の中身は消しました。保存してあった分は、消せませんでした。', true);
    }
  });
});

// ===== 始まり =====

// 狭い画面では、上に留まる見本の窓の下に、触った欄の見出しが隠れないようにする
document.addEventListener('focusin', ({ target }) => {
  const block = target.closest('.steps') && (target.closest('.field, .row > .line, summary') ?? target.closest('.row') ?? target);
  if (!block || getComputedStyle($('sample-side')).order !== '-1') return;
  const reveal = () => {
    if (document.activeElement !== target) return;
    const top = Math.min(...[block, ...(target.labels ?? [])].map((el) => el.getBoundingClientRect().top));
    const over = $('sample-side').getBoundingClientRect().bottom + 8 - top;
    if (over > 0) window.scrollBy({ top: -over });
  };
  requestAnimationFrame(reveal);
  setTimeout(reveal, 400); // 画面の下から文字盤が出てくる分
});

$('sample-start').addEventListener('click', () => { release(); showSample(); });

settle({ keep: false });
{
  const mine = epoch;
  queue = queue.then(async () => {
    let old = null;
    try {
      old = await keep.load();
    } catch (err) {
      console.warn('前の続きを開けませんでした', err);
      keepStatus(err instanceof Refusal
        ? '保存してあった分を読めませんでした。新しく始めると、上書きされます。'
        : 'このブラウザでは、自動の保存が使えないようです。閉じる前に、控えを書き出してください。', true);
    }
    if (!old || !piecesOf(old).length || mine !== epoch) return;
    become(old);
    kept = true;
    held = fellLastTime;
    $('sample-held').hidden = !held;
    keepStatus('前の続きを開きました。');
    settle({ keep: false });
  });
}
