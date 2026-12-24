/**
 * 職人さん — 鈴紐の一言の隣に居る、テレビ頭の子。頁の様子を、画面の顔で伝える
 *
 * 元の姿は、作者の対談系電子書籍に出てくる「AIさん」（横長のテレビ頭と、三角の胴）。筆と前掛けは、窓屋さんの仕事着として足した。
 * 顔は飾り。同じ事は必ず文字でも出ているので、読み上げには渡さない。
 *
 * 顔: いつも（瞬き）／busy 支度中の砂嵐／glad にっこり／puzzled 読めなくて「？」
 */

const NOISE = Array.from({ length: 28 }, (_, i) => {
  const x = 25 + (i % 7) * 7.6, y = 16 + Math.floor(i / 7) * 7.6;
  return `<rect class="n${'0212010120210212010210120201'[i]}" x="${x}" y="${y}" width="7.6" height="7.6"/>`;
}).join('');

const DRAWING = `<svg viewBox="0 0 100 104" aria-hidden="true">
  <defs>
    <linearGradient id="sk-case" x2="0" y2="1"><stop stop-color="#b3abd3"/><stop offset=".4" stop-color="#8f85b8"/></linearGradient>
    <linearGradient id="sk-body" x2="0" y2="1"><stop stop-color="#dcd8ec"/><stop offset="1" stop-color="#8f85b8"/></linearGradient>
    <linearGradient id="sk-glass"><stop stop-color="#8f7bff"/><stop offset=".22" stop-color="#d9d0ff"/><stop offset=".5" stop-color="#fbfaff"/><stop offset=".74" stop-color="#cfc5ff"/><stop offset="1" stop-color="#9a88ff"/></linearGradient>
    <clipPath id="sk-screen"><rect x="25" y="16" width="53" height="30.4" rx="4"/></clipPath>
    <clipPath id="sk-torso"><path d="M46.500 63Q51 54 55.500 63L70 91Q74 101 64 101H38Q28 101 32 91Z"/></clipPath>
  </defs>
  <path d="M46.500 63Q51 54 55.500 63L70 91Q74 101 64 101H38Q28 101 32 91Z" fill="url(#sk-body)"/>
  <g clip-path="url(#sk-torso)"><path d="M28 80H74V97H28Z" fill="#2c4a7c"/><path d="M28 80H74" stroke="#e8e3d2" stroke-width="2.400"/><path d="M46 87.500H56V93H46Z" fill="none" stroke="#dfe6f2" stroke-width="1.200"/></g>
  <g class="head">
    <g transform="rotate(38 84 12)"><path d="M84 6V34" stroke="#a8743f" stroke-width="3" stroke-linecap="round"/><path d="M82 7H86V1H82Z" fill="#dcae48"/><path d="M81.500 1H86.500Q87 -5 84 -10Q81 -5 81.500 1Z" fill="#2f7fd0"/></g>
    <rect x="17" y="8" width="69" height="46.400" rx="12" fill="url(#sk-case)"/>
    <rect x="25" y="16" width="53" height="30.400" rx="4" fill="url(#sk-glass)"/>
    <g class="look usual" fill="#5f5c66"><ellipse cx="38" cy="30.500" rx="4.600" ry="6.200"/><ellipse cx="65" cy="30.500" rx="4.600" ry="6.200"/></g>
    <g class="look glad" fill="none" stroke="#5f5c66" stroke-width="3" stroke-linecap="round"><path d="M33 32Q38 24 43 32M60 32Q65 24 70 32M47 37Q51.500 42 56 37"/></g>
    <g class="look puzzled"><ellipse cx="38" cy="31" rx="4.600" ry="6.200" fill="#5f5c66"/><path d="M60 26Q60 21 65 21Q70 21 70 26Q70 29 65 31.500V34" fill="none" stroke="#5f5c66" stroke-width="3" stroke-linecap="round"/><circle cx="65" cy="39.500" r="2" fill="#5f5c66"/></g>
    <g class="look busy" clip-path="url(#sk-screen)">${NOISE}</g>
  </g>
</svg>`;

/** el: 職人さんの居る所 */
export function createShokunin(el) {
  el.innerHTML = DRAWING; // 中身は上の決まった絵だけ。人の入れた文字は混ざらない
  let timer = 0;
  const wear = (look, ms) => {
    clearTimeout(timer);
    el.dataset.look = look;
    if (ms) timer = setTimeout(() => { el.dataset.look = 'usual'; }, ms);
  };
  wear('usual');

  return {
    /** 頁が出した一言に合わせて、顔を替える */
    hear(message, trouble) {
      if (!message) return;
      if (trouble) wear('puzzled', 12000);
      else if (/[てで]います…/.test(message)) wear('busy', 60000);
      else if (/(外し|消し|消え)ました/.test(message)) wear('usual');
      else wear('glad', 5000);
    },
    /** 六つ灯った時 */
    cheer() { wear('glad', 9000); },
  };
}
