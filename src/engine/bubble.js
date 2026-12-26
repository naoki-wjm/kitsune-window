/**
 * 吹き出し管理 — CSS吹き出し + 一文字送り + 口パク連動
 *
 * stage の共通インターフェース (setLipSync, onFrame) を使用。
 * 文字に合わせて口の形を変えられるステージは speak(pos, 文字) を持つ（喋り終わりは null）。
 * Live2D / VRM / PNG いずれのステージでも動作する。
 */

const CHAR_INTERVAL = 70; // ms per character

// 横の位置は、窓の幅に対する %（窓は正方形なので、高さの % とも比べられる）
const HEAD_X = { left: 19, center: 50, right: 81 }; // 頭のまん中。三種の舞台の立ち位置（17〜21）の間を取る
const FACE_HALF = 7; // 顔の幅の半分
const FACE_HEIGHT = 16; // 頭のてっぺんから、あごまで
const HEAD_GAP = 3; // 頭のてっぺんから、吹き出しの下まで（舞台の BUBBLE_GAP と同じ）
const USUAL_BOTTOM = 55; // 舞台が高さを決めない時の、吹き出しの下（window.css と同じ）
const ALONE_WIDTH = 88; // 一人の時に、書いた通りの改行で見せるために広げてよい幅（ふだんは window.css の 75）
const FRAME_GAP = 1; // 額縁の絵の内側の縁から、吹き出しまで
const TAIL_INSET = 4; // しっぽが、吹き出しの角の丸みに掛からない所

/** セリフを、改行も含めて書き込む */
function write(bubbleEl, text) {
  bubbleEl.append(...text.split('\n').flatMap((line, i) => (i ? [document.createElement('br'), line] : [line])));
}

/** newestOnTop: true なら、隣と重なった時に、あとから喋った子の吹き出しが手前に来る。frame: 額縁の絵の縁（frame.js）。あれば、その内側に置く */
export function createBubbleManager(stage, { newestOnTop, frame } = {}) {
  let turn = 0;
  let spoken = []; // 吹き出しが出ている position。新しい順
  const typewriters = {}; // position -> current interval ID
  let clearTimer = null;
  const fades = new Map(); // position -> 消えかけの吹き出しのタイマー

  function afterFade(position, fn) {
    clearTimeout(fades.get(position));
    fades.set(position, setTimeout(() => {
      fades.delete(position);
      fn();
    }, 500));
  }

  /** 消えかけの所で次のセリフが始まったら、消すのをやめる */
  function stopFade(position) {
    if (!fades.has(position)) return;
    clearTimeout(fades.get(position));
    fades.delete(position);
    stage.slots[position].bubbleEl.style.transition = '';
  }

  const stageOf = (bubbleEl) => bubbleEl.closest('.kitsune-stage');
  const bottomOf = (slot) => parseFloat(slot.bubbleEl.style.bottom) || USUAL_BOTTOM;
  const rooms = {}; // position -> 吹き出しを置いてよい横の範囲 [左, 右]

  /** 額縁の絵に隠れない横の範囲。縁が無い側は、窓の端まで使う */
  function insideFrame(bottom, top) {
    const [from, to] = frame?.sides(bottom, top) ?? [0, 100];
    return [from && from + FRAME_GAP, to < 100 ? to - FRAME_GAP : 100];
  }
  /** 額縁の絵の上の縁に隠れる分 */
  function frameTop(from, to) {
    const thick = frame?.top(from, to) ?? 0;
    return thick && thick + FRAME_GAP;
  }

  /** 頭の真上を中心に置く。窓（と、置いてよい範囲）からはみ出す分だけ横へずらし、しっぽは頭を指したままにする */
  function place(position) {
    const { bubbleEl, element } = stage.slots[position];
    const stageEl = stageOf(bubbleEl);
    if (!stageEl?.offsetWidth) return;
    const percent = 100 / stageEl.offsetWidth;
    const width = bubbleEl.offsetWidth * percent;
    const [from, to] = rooms[position] ?? [0, 100];
    const head = HEAD_X[position];
    const left = Math.max(from, Math.min(head - width / 2, to - width));
    bubbleEl.style.left = `${left - element.offsetLeft * percent}cqw`;
    bubbleEl.style.setProperty('--tail', `${Math.max(TAIL_INSET, Math.min(head - left, width - TAIL_INSET))}cqw`);
  }

  /**
   * 書き始める前に、全部書いた時の大きさを測っておく。隣に自分より背の高い子がいて、顔に掛かるなら、
   * 掛からない幅まで細くする。細くすると縦が窓に収まらない長さなら、細くしない。
   * 一人だけの時は、少し広げれば書いた通りの改行で収まるなら、広げる（最後の一文字だけが次の行に落ちないように）
   */
  function makeRoom(position, text) {
    const { bubbleEl } = stage.slots[position];
    const stageEl = stageOf(bubbleEl);
    rooms[position] = [0, 100];
    bubbleEl.style.maxWidth = '';
    if (!stageEl?.offsetWidth) return;
    const percent = 100 / stageEl.offsetWidth;
    const bottom = bottomOf(stage.slots[position]);

    write(bubbleEl, text);
    const heightNow = () => bottom + bubbleEl.offsetHeight * percent;
    const inner = insideFrame(bottom, heightNow());
    rooms[position] = inner;
    const widest = Math.min(ALONE_WIDTH, inner[1] - inner[0]);
    if (!Object.entries(stage.slots).some(([pos, { character }]) => pos !== position && character)) {
      bubbleEl.style.maxWidth = 'none';
      bubbleEl.style.maxWidth = bubbleEl.offsetWidth * percent <= widest ? `${widest}cqw` : '';
    }
    place(position);
    const head = HEAD_X[position];
    const top = heightNow();
    const width = bubbleEl.offsetWidth * percent;
    const left = Math.max(inner[0], Math.min(head - width / 2, inner[1] - width));
    const room = [...inner];
    let covers = false;
    for (const [pos, slot] of Object.entries(stage.slots)) {
      if (pos === position || !slot.character) continue;
      const crown = bottomOf(slot) - HEAD_GAP;
      if (crown <= bottom || crown - FACE_HEIGHT >= top) continue; // 顔の高さに届いていない
      const x = HEAD_X[pos];
      if (x < head) room[0] = Math.max(room[0], x + FACE_HALF);
      else room[1] = Math.min(room[1], x - FACE_HALF);
      if (left < x + FACE_HALF && left + width > x - FACE_HALF) covers = true;
    }
    if (covers) {
      bubbleEl.style.maxWidth = `${room[1] - room[0]}cqw`;
      if (heightNow() <= 100 - frameTop(...room)) rooms[position] = room;
      else bubbleEl.style.maxWidth = '';
    }
    bubbleEl.textContent = '';
  }

  // 窓の大きさが変わると、文字の大きさの割合も変わる
  const resized = new ResizeObserver(() => {
    for (const [pos, { bubbleEl }] of Object.entries(stage.slots)) if (bubbleEl.textContent) place(pos);
  });
  const watched = Object.values(stage.slots)[0]?.element.parentElement;
  if (watched) resized.observe(watched);

  /**
   * 長いセリフは、上が窓から切れないように吹き出しを下げる。
   * 窓より長い時は、いま出ている文字の側を見せる
   */
  function keepInside(bubbleEl) {
    bubbleEl.style.marginBottom = '';
    const view = bubbleEl.closest('.kitsune-stage')?.getBoundingClientRect();
    if (!view) return;
    const box = bubbleEl.getBoundingClientRect();
    const percent = 100 / view.width;
    const hidden = frameTop((box.left - view.left) * percent, (box.right - view.left) * percent) / percent;
    const down = Math.min(view.top + hidden - box.top, view.bottom - box.bottom);
    if (down > 0) bubbleEl.style.marginBottom = `${-down}px`;
  }

  // 口パク状態: position -> boolean（セリフ表示中か）
  const lipSyncState = {};

  // 口パク制御（共通インターフェース経由・時間ベース）
  // 元の速度: 0.135 * 3.5 rad/frame × 60fps = 28.35 rad/s → 0.02835 rad/ms
  if (!stage.speak) stage.onFrame(() => {
    const now = performance.now();
    for (const pos of Object.keys(lipSyncState)) {
      if (lipSyncState[pos]) {
        const value = (Math.sin(now * 0.02835) + 1) / 2 * 0.8 + 0.1;
        stage.setLipSync(pos, value);
      } else {
        stage.setLipSync(pos, 0);
      }
    }
  });

  return {
    /**
     * 指定positionに吹き出しを表示（一文字送り）
     */
    show(position, text) {
      const slot = stage.slots[position];
      if (!slot) return;

      // 既存の一文字送りを停止
      if (typewriters[position]) {
        clearInterval(typewriters[position]);
        typewriters[position] = null;
      }

      // クリアタイマーをリセット
      if (clearTimer) {
        clearTimeout(clearTimer);
        clearTimer = null;
      }

      stopFade(position);
      const bubbleEl = slot.bubbleEl;
      if (newestOnTop) bubbleEl.parentElement.style.zIndex = ++turn;
      bubbleEl.textContent = '';
      bubbleEl.style.marginBottom = '';
      makeRoom(position, text);
      place(position);
      // 前のセリフは残したまま、古い順に薄くする。消えかけの分は数えない
      const shown = ({ style }) => style.visibility === 'visible' && style.opacity !== '0';
      spoken = [position, ...spoken.filter((pos) => pos !== position && shown(stage.slots[pos].bubbleEl))];
      spoken.forEach((pos, age) => {
        const { classList } = stage.slots[pos].bubbleEl;
        classList.toggle('bubble-past', age === 1);
        classList.toggle('bubble-past-more', age > 1);
      });
      bubbleEl.style.visibility = 'visible';
      bubbleEl.style.opacity = '1';

      const chars = [];
      for (const ch of text) {
        chars.push(ch);
      }

      // 口パク開始
      lipSyncState[position] = true;

      let index = 0;
      typewriters[position] = setInterval(() => {
        if (index < chars.length) {
          const ch = chars[index];
          stage.speak?.(position, ch);
          if (ch === '\n') {
            bubbleEl.appendChild(document.createElement('br'));
          } else {
            bubbleEl.appendChild(document.createTextNode(ch));
          }
          place(position);
          keepInside(bubbleEl);
          index++;
        } else {
          clearInterval(typewriters[position]);
          typewriters[position] = null;
          lipSyncState[position] = false;
          stage.speak?.(position, null);
        }
      }, CHAR_INTERVAL);
    },

    /** トーク終了後10秒で全吹き出しをフェードアウト */
    scheduleAllClear(onClear) {
      if (clearTimer) {
        clearTimeout(clearTimer);
      }
      clearTimer = setTimeout(() => {
        onClear?.();
        for (const pos of Object.keys(stage.slots)) {
          const slot = stage.slots[pos];
          slot.bubbleEl.style.transition = 'opacity 500ms ease';
          slot.bubbleEl.style.opacity = '0';
          afterFade(pos, () => {
            slot.bubbleEl.style.visibility = 'hidden';
            slot.bubbleEl.textContent = '';
            slot.bubbleEl.style.transition = '';
          });
        }
        clearTimer = null;
      }, 10000);
    },

    /** 指定スロットの吹き出しをフェードアウト */
    fadeOut(position) {
      // 一文字送り中なら停止
      if (typewriters[position]) {
        clearInterval(typewriters[position]);
        typewriters[position] = null;
      }
      lipSyncState[position] = false;
      stage.speak?.(position, null);
      const slot = stage.slots[position];
      if (!slot) return;
      const bubbleEl = slot.bubbleEl;
      if (bubbleEl.style.visibility === 'hidden') return;
      bubbleEl.style.transition = 'opacity 500ms ease';
      bubbleEl.style.opacity = '0';
      afterFade(position, () => {
        bubbleEl.style.visibility = 'hidden';
        bubbleEl.textContent = '';
        bubbleEl.style.transition = '';
      });
    },

    /** 即座に全吹き出しをクリア */
    clearAll() {
      if (clearTimer) {
        clearTimeout(clearTimer);
        clearTimer = null;
      }
      for (const pos of Object.keys(typewriters)) {
        if (typewriters[pos]) {
          clearInterval(typewriters[pos]);
          typewriters[pos] = null;
        }
      }
      for (const pos of Object.keys(stage.slots)) {
        const slot = stage.slots[pos];
        slot.bubbleEl.style.visibility = 'hidden';
        slot.bubbleEl.textContent = '';
        slot.bubbleEl.style.opacity = '1';
        lipSyncState[pos] = false;
        stage.speak?.(pos, null);
      }
    },

    /** 一文字送りが全position完了しているか */
    isIdle() {
      return Object.values(typewriters).every(id => id === null || id === undefined);
    },

    /** 動いているタイマーを全部止める */
    destroy() {
      this.clearAll();
      resized.disconnect();
      for (const id of fades.values()) clearTimeout(id);
      fades.clear();
    }
  };
}
