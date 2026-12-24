/**
 * 頁の部品を作る小さな道具。文字は必ず textContent で入れる（ファイルや台本の中の文字は信用しない）
 */

let numbers = 0;

/** h('button', { class: 'plain', k: 覚えておく名前, on: { click } }, 中身...) */
export function h(tag, props = {}, ...inside) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value == null) continue;
    if (name === 'on') for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
    else if (name === 'class') el.className = value;
    else if (name === 'k') el.dataset.k = value;
    else if (name === 'label') el.setAttribute('aria-label', value);
    else el[name] = value;
  }
  el.append(...inside.flat().filter((one) => one != null && one !== false));
  return el;
}

export const button = (text, k, click, more = {}) => h('button', { type: 'button', k, on: { click }, ...more }, text);

/** 見出しと入力欄を、横に並べた組 */
export function field(title, control, className = '') {
  control.id ||= `f${++numbers}`;
  return h('div', { class: `field ${className}` }, h('label', { htmlFor: control.id }, title), control);
}

/** choices: [[値, 見せる文字]] */
export function select(k, choices, value, change) {
  const el = h('select', { k, on: { change: () => change(el.value) } }, choices.map(([v, text]) => h('option', { value: v }, text)));
  el.value = value;
  return el;
}

const opened = new Set(); // 開いてある折り畳み

/** 折り畳み。中身を作り直しても、開いていた物は開いたまま */
export function fold(k, title, ...inside) {
  return h('details', {
    k, open: opened.has(k), class: 'fold', on: { toggle: (e) => (e.target.open ? opened.add(k) : opened.delete(k)) },
  }, h('summary', { k: `${k}:見出し` }, title), ...inside);
}
export const openFold = (k) => opened.add(k);

/** 選んだファイルを受け取る、ボタンの形をした入力。accept に .vrm は書かない。iPhone などは知らない種類として選べなくしてしまう。種類は、受け取ってから中身で確かめる */
export function filePicker(title, k, accept, take, { multiple = false } = {}) {
  const input = h('input', {
    type: 'file', accept, multiple, k, label: title,
    on: {
      change() {
        const files = [...input.files];
        input.value = ''; // 同じファイルをもう一度選べるように
        if (files.length) take(files);
      },
    },
  });
  return h('span', { class: 'button plain' }, title, input);
}

// 日本語を変換している間に入力欄を作り直すと、打ちかけの文字が消える。終わるまで待つ
let composing = false;
let waiting = new Map();
document.addEventListener('compositionstart', () => { composing = true; });
document.addEventListener('compositionend', () => {
  composing = false;
  setTimeout(() => {
    if (composing) return;
    const jobs = waiting;
    waiting = new Map();
    for (const job of jobs.values()) job();
  });
});

/** el の中身を作り直す。触っていた所と、カーソルの位置は保つ。focus: 触る所を移したい時の名前 */
export function refill(el, make, focus) {
  if (composing) {
    waiting.set(el, () => refill(el, make, focus));
    return;
  }
  const old = el.contains(document.activeElement) ? document.activeElement : null;
  const want = focus ?? old?.dataset.k;
  const caret = old?.selectionStart != null && !focus ? [old.selectionStart, old.selectionEnd, old.scrollTop] : null;
  el.replaceChildren(...[make()].flat().filter(Boolean));
  if (!want) return;
  const now = [...el.querySelectorAll('[data-k]')].find((one) => one.dataset.k === want);
  now?.focus({ preventScroll: !focus });
  if (caret && now?.setSelectionRange && now.type !== 'number' && now.type !== 'range') {
    now.setSelectionRange(caret[0], caret[1]);
    now.scrollTop = caret[2];
  }
}

let ear = null;
/** 頁が一言出すたびに、横で聞く（職人さんの顔）。一人だけ */
export function onSay(fn) { ear = fn; }

export function say(el, message, trouble = false) {
  el.textContent = message;
  el.classList.toggle('trouble', trouble);
  ear?.(el, message, trouble);
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
}
