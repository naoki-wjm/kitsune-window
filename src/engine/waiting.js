/**
 * 待っている間の窓 — 出番の子の支度ができるまで、窓を閉めておく
 *
 * world.json の "waiting" で選ぶ: "shoji"（障子）/ "mist"（曇り硝子）/ false（なし）
 * 支度中は画面の計算が何度も止まる。止まっても動き続けるよう、動きは CSS の transform と opacity だけで作る。
 */

import './waiting.css';

const MIN_SHOW = 700; // ms。支度が一瞬で済んでも、ちらつかせない
const OPEN_TIME = 1400; // ms。waiting.css の開く動きより長く
const DARK = ['evening', 'night', 'deep_night'];

const FOX_SHADOW = `
  <svg class="waiting-fox" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M14 100 C14 84 20 74 27 66 C19 58 17 48 18 38 C18 26 19 14 22 4 C31 10 38 18 42 27
             C47 25.500 53 25.500 58 27 C62 18 69 10 78 4 C81 14 82 26 82 38 C83 48 81 58 73 66
             C80 74 86 84 86 100 Z"/>
  </svg>`;

// 角から顔を出す子（絵が無ければ、もやだけ）
const foxFace = (src) => `<img class="waiting-face" src="${src}" alt="" onerror="this.remove()">`;

const INSIDE = {
  shoji: () => `
    <div class="waiting-panel waiting-panel-left"><div class="waiting-light"></div><div class="waiting-lattice"></div></div>
    <div class="waiting-panel waiting-panel-right"><div class="waiting-light"></div>${FOX_SHADOW}<div class="waiting-lattice"></div></div>`,
  mist: (face) => `
    <div class="waiting-fog"></div>
    <div class="waiting-cloud waiting-cloud-a"></div>
    <div class="waiting-cloud waiting-cloud-b"></div>
    ${foxFace(face)}`,
};

/** 窓を閉める。face は角から顔を出す子の絵の住所。返り値の open() で開く（何度呼んでもよい）。destroy() は開かずに片づける */
export function closeWindow(canvasEl, kind, timeSlot, face) {
  if (!INSIDE[kind]) return { open() {}, destroy() {} };

  const el = document.createElement('div');
  el.className = `waiting waiting-${kind}`;
  if (DARK.includes(timeSlot)) el.classList.add('waiting-dark');
  el.innerHTML = INSIDE[kind](face);
  canvasEl.appendChild(el);

  const since = performance.now();
  let opening = false;
  let timer;
  return {
    open() {
      if (opening) return;
      opening = true;
      timer = setTimeout(() => {
        el.classList.add('waiting-open');
        timer = setTimeout(() => el.remove(), OPEN_TIME);
      }, Math.max(0, MIN_SHOW - (performance.now() - since)));
    },
    destroy() {
      opening = true;
      clearTimeout(timer);
      el.remove();
    },
  };
}
