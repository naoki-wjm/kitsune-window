/**
 * 鈴紐 — 作った分だけ玉が灯る。六つ灯って鈴を引くと、店先へ戻り、奥の窓に自分の子が立つ
 *
 * 灯るかどうかは、覚えておくのではなく、いまの中身から毎回数える（消せば、玉も消える）。
 * 見本から始めた時の、見本のままの台詞は数えない。
 * 「流してみた」だけは中身に残らないので、呼ぶ側が渡す。書きかけの場面は、窓に出ないので数えない。
 */

import { isSampleWords } from './mihon.js';
import { ringBell } from './suzu.js';

const told = (doc) => doc.scenes.filter((scene) => !scene.draft)
  .map((scene) => ({ scene, says: scene.rows.filter((row) => row.kind === 'say' && row.words.trim() && !isSampleWords(row.words)) }))
  .filter(({ says }) => says.length);
const wordsIn = (doc) => told(doc).reduce((n, { says }) => n + says.length, 0);

/** いつもと違う所が、どこかにあるか */
const varied = (doc) => told(doc).some(({ scene, says }) => scene.slot || scene.day
  || says.some((row) => row.pos || row.dir || row.pose || row.face !== doc.children.find((child) => child.id === row.who)?.faces[0].key));

const STEPS = [
  ['子を一人、立たせる', (doc) => doc.children.length > 0],
  ['台詞を一つ書く', (doc) => wordsIn(doc) >= 1],
  ['書いた台詞を、流してみる', (doc, played) => played && wordsIn(doc) >= 1],
  ['台詞を三つにする', (doc) => wordsIn(doc) >= 3],
  ['顔・立つ所・いつ流すかの、どれかを変える', varied],
  ['場面を二つにする', (doc) => told(doc).length >= 2],
];

// 店先の鈴紐（mise/index.html）と同じ並び
const BEADS = [['#f7fbfd', 8], ['#cfdcea', 9], ['#a4e2f6', 14, 'paw'], ['#5fe0e4', 10.5], ['#cfdcea', 9], ['#f7fbfd', 8]];

const NS = 'http://www.w3.org/2000/svg';
function draw(to, tag, attrs = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  to.append(el);
  return el;
}

function drawRope(el) {
  const svg = draw(el, 'svg', { viewBox: '0 0 56 330', 'aria-hidden': 'true' });
  draw(svg, 'path', { d: 'M28 0V292', stroke: '#6b3b7a', 'stroke-width': 4 });
  draw(svg, 'path', { d: 'M28 0V292', stroke: '#c6a3d2', 'stroke-width': 1.2, 'stroke-dasharray': '3 4' });
  let y = 118;
  const beads = BEADS.map(([color, r, mark]) => {
    y += r;
    const g = draw(svg, 'g', { class: 'bead' });
    draw(g, 'circle', { cx: 28, cy: y, r: r + 7, class: 'glow' });
    draw(g, 'circle', { cx: 28, cy: y, r, fill: color, stroke: '#5f8aa3', class: 'ball' });
    if (mark === 'paw') {
      draw(g, 'ellipse', { cx: 28, cy: y + 4, rx: 5, ry: 4, fill: '#5bb8d4' });
      for (const [dx, dy] of [[-6.5, -1], [-2.4, -5], [2.4, -5], [6.5, -1]]) draw(g, 'ellipse', { cx: 28 + dx, cy: y + dy, rx: 1.8, ry: 2.4, fill: '#5bb8d4' });
    }
    y += r - 0.5;
    return g;
  });
  draw(svg, 'circle', { cx: 28, cy: 305, r: 17, fill: '#dcae48', stroke: '#6d4a15' });
  draw(svg, 'path', { d: 'M12 308H44M28 310V319', stroke: '#6d4a15', 'stroke-width': 2 });
  return beads;
}

/** el: 紐を下げるボタン。note: 一言を出す所。leave(): 六つ灯って、鈴を引いた時 */
export function createRope(el, note, leave) {
  const beads = drawRope(el);
  let full = false;

  el.addEventListener('click', () => {
    el.classList.remove('sway');
    void el.offsetWidth; // 続けて引いても、毎回揺れるように
    el.classList.add('sway');
    ringBell();
    if (full) setTimeout(leave, 700); // 鈴が鳴ってから行く
  });

  return {
    /** いまの中身に合わせて灯す。六つ灯っているかを返す */
    light(doc, played) {
      const done = STEPS.map(([, test]) => Boolean(test(doc, played)));
      done.forEach((on, i) => beads[i].classList.toggle('on', on));
      const left = done.filter((on) => !on).length;
      full = left === 0;
      const text = full
        ? '玉が六つ灯りました。鈴を引くと、店先の奥の窓が開きます。'
        : `玉は、あと${left}つ。次は「${STEPS[done.indexOf(false)][0]}」`;
      if (note.textContent !== text) note.textContent = text; // 打つたびに読み上げられないように
      return full;
    },
  };
}
