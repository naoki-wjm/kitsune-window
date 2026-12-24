/**
 * PNG ステージ — DOM画像重ね合わせ + CSS吹き出し + 呼吸アニメーション
 *
 * 最軽量版。Three.js も PixiJS も不要。
 * ベース画像 + オーバーレイ（表情差分・口パク）を DOM で合成する。
 *
 * キャラ定義は2形式をサポート:
 *   1枚モード: { base, mouth?, blink?, expressions? }
 *   向き別モード: { bases: { left: {...}, right: {...}, ... } }
 *   height（なくてもよい）: 立たせる高さ。窓の幅に対する %。書くと、小さい絵もこの高さになり、吹き出しは頭の上に出る
 *   margin（height がある時だけ）: 絵のまわりの透けた余白 { top, right, bottom, left }。絵の幅・高さに対する割合（0〜1）。
 *     余白を除いた中身が height の高さになり、足元が窓の下に、体が立ち位置の真ん中に来る
 *   pictures（なくてもよい）: 表情ごとに、絵を丸ごと差し替える { 表情名: { base, height, margin } }。
 *     height と margin の意味は上と同じ。その表情の間は、いつもの瞬き・口パク・重ねる絵は出さない。
 *     その絵に合わせた blink・mouth・blinkFrameMs を中に書けば、それを使う
 *
 * 共通インターフェース:
 *   slots, setCharacter(), setExpression(), setBase(), setLipSync(),
 *   getModel(), onFrame(), clear(), destroy()
 */

const POSITIONS = ['left', 'center', 'right'];
const FADE_DURATION = 1500; // ms
const NO_BLINK = [];
const LOAD_LIMIT = 15000; // ms。絵が届くのを待つのは、一枚につきここまで

// height のある子の吹き出しは、頭のてっぺんの少し上に置く（窓に対する %）
const BUBBLE_GAP = 3;
const BUBBLE_MAX = 74;

export async function createPNGStage(containerEl, worldConfig) {
  let closed = false;

  // worldConfig.characters からキャラ定義を構築
  const CHARACTER_DEFS = {};
  for (const [id, def] of Object.entries(worldConfig.characters || {})) {
    if (def.bases) {
      // 向き別モード
      CHARACTER_DEFS[id] = { multiBase: true, bases: {} };
      for (const [dir, dirDef] of Object.entries(def.bases)) {
        CHARACTER_DEFS[id].bases[dir] = buildSingleDef(dirDef);
      }
    } else {
      // 1枚モード
      CHARACTER_DEFS[id] = { multiBase: false, single: buildSingleDef(def) };
    }
  }

  /** 単一向きの定義を正規化 */
  function buildSingleDef(def) {
    return {
      base: def.base,
      height: Number(def.height) || null,
      margin: { top: 0, right: 0, bottom: 0, left: 0, ...def.margin },
      mouth: def.mouth || null,
      blink: def.blink || [],
      blinkFrameMs: def.blinkFrameMs || 90,
      noBlink: new Set(def.noBlink || []),
      expressionBlink: def.expressionBlink || {},
      expressionMouth: def.expressionMouth || {},
      expressions: def.expressions || {},
      pictures: Object.fromEntries(Object.entries(def.pictures || {}).map(([name, picture]) => [name, buildSingleDef(picture)])),
    };
  }

  /** その表情の時に見せる絵（丸ごと差し替える絵が無ければ、いつもの絵） */
  function getPicture(dirDef, expression) {
    return Object.hasOwn(dirDef.pictures, expression) ? dirDef.pictures[expression] : dirDef;
  }

  /** その表情の時の、瞬きの絵。いつもの絵に合わせた物は、絵を丸ごと差し替えている間は使わない */
  function getBlink(dirDef, expression) {
    const picture = getPicture(dirDef, expression);
    if (picture !== dirDef) return picture.blink;
    return dirDef.noBlink.has(expression) ? NO_BLINK : dirDef.expressionBlink[expression] || dirDef.blink;
  }

  /** その表情の時の、開いた口の絵（無ければ null） */
  function getMouth(dirDef, expression) {
    const picture = getPicture(dirDef, expression);
    return picture === dirDef ? (dirDef.mouth && (dirDef.expressionMouth[expression] || dirDef.mouth)) : picture.mouth;
  }

  /** いつもの絵か、差し替える絵のどれかが持っているか */
  const someLook = (dirDef, test) => [dirDef, ...Object.values(dirDef.pictures)].some(test);

  function dirDefOf(slot) {
    const charDef = CHARACTER_DEFS[slot.character];
    return charDef ? getDirectionDef(charDef, slot.base || 'center') : null;
  }

  /** キャラ定義から向きに対応する定義を取得（フォールバック付き） */
  function getDirectionDef(charDef, base) {
    if (!charDef.multiBase) return charDef.single;
    const bases = charDef.bases;
    if (bases[base]) return bases[base];
    // フォールバック: center → 最初に定義された向き
    if (bases.center) return bases.center;
    const keys = Object.keys(bases);
    return keys.length > 0 ? bases[keys[0]] : null;
  }

  // --- キャラ描画レイヤー ---
  const charLayer = document.createElement('div');
  charLayer.className = 'kitsune-char-layer';
  charLayer.style.position = 'absolute';
  charLayer.style.top = '0';
  charLayer.style.left = '0';
  charLayer.style.width = '100%';
  charLayer.style.height = '100%';
  charLayer.style.zIndex = '1';
  charLayer.style.pointerEvents = 'none';
  charLayer.style.display = 'flex';
  charLayer.style.alignItems = 'flex-end';
  charLayer.style.justifyContent = 'center';
  containerEl.appendChild(charLayer);

  // --- CSS DOM（吹き出しレイヤー） ---
  const overlayEl = document.createElement('div');
  overlayEl.className = 'kitsune-overlay';
  overlayEl.style.position = 'absolute';
  overlayEl.style.top = '0';
  overlayEl.style.left = '0';
  overlayEl.style.width = '100%';
  overlayEl.style.height = '100%';
  overlayEl.style.zIndex = '2';
  overlayEl.style.pointerEvents = 'none';
  containerEl.appendChild(overlayEl);

  // --- 呼吸アニメーション用CSS注入 ---
  injectBreathingCSS();

  // --- スロット管理 ---
  const slots = {};

  for (const pos of POSITIONS) {
    const slotEl = document.createElement('div');
    slotEl.className = `slot slot-${pos}`;

    const bubbleEl = document.createElement('div');
    bubbleEl.className = 'bubble';
    bubbleEl.style.visibility = 'hidden';

    slotEl.appendChild(bubbleEl);
    overlayEl.appendChild(slotEl);

    const charContainer = document.createElement('div');
    charContainer.className = `png-char png-char-${pos}`;
    charContainer.style.position = 'absolute';
    charContainer.style.bottom = '0';
    charContainer.style.display = 'none';
    charContainer.style.alignItems = 'flex-end';
    charContainer.style.justifyContent = 'center';
    switch (pos) {
      case 'left':   charContainer.style.left = '2%';  charContainer.style.width = '38%'; break;
      case 'center': charContainer.style.left = '50%'; charContainer.style.transform = 'translateX(-50%)'; charContainer.style.width = '38%'; break;
      case 'right':  charContainer.style.right = '2%'; charContainer.style.width = '38%'; break;
    }
    charLayer.appendChild(charContainer);

    slots[pos] = {
      element: slotEl,
      bubbleEl,
      charContainer,
      character: null,
      base: null,
      expression: null,
      baseImg: null,
      mouthImg: null,
      blinkImg: null,
      blinkTimer: null,
      overlayImgs: [],
    };
  }

  // --- レスポンシブ対応 ---
  /** 正方形キャンバスの48%をキャラ最大高さとする（正方形なのでcqw=cqh） */
  function getCharMaxHeight() {
    return '48cqw';
  }

  function updateCharLayout() {
    const maxH = getCharMaxHeight();
    for (const pos of POSITIONS) {
      const imgs = slots[pos].charContainer.querySelectorAll('.png-base:not(.png-sized)');
      for (const img of imgs) img.style.maxHeight = maxH;
    }
  }
  window.addEventListener('resize', updateCharLayout);

  // --- フレームコールバック ---
  const frameCallbacks = [];
  let animRunning = false;

  function startAnimLoop() {
    if (animRunning) return;
    animRunning = true;
    function tick() {
      if (closed) return;
      for (const cb of frameCallbacks) cb();
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // --- キャラ表示 ---
  function buildCharacterDOM(container, dirDef, expression) {
    container.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'png-char-wrapper breathing';
    wrapper.style.position = 'relative';
    wrapper.style.display = 'inline-block';
    wrapper.style.maxWidth = '100%';
    wrapper.style.maxHeight = '100%';

    const picture = getPicture(dirDef, expression);
    const baseImg = buildBaseImage(wrapper, picture);
    wrapper.appendChild(baseImg);

    const overlayImgs = [];
    const exprOverlays = picture.expressions[expression || 'normal'] || [];
    for (const src of exprOverlays) {
      const img = document.createElement('img');
      img.src = src;
      img.className = 'png-overlay';
      img.style.position = 'absolute';
      img.style.top = '0';
      img.style.left = '0';
      img.style.width = '100%';
      img.style.height = 'auto';
      wrapper.appendChild(img);
      overlayImgs.push(img);
    }

    let blinkImg = null;
    if (someLook(dirDef, (look) => look.blink.length > 0)) {
      blinkImg = document.createElement('img');
      blinkImg.className = 'png-blink';
      blinkImg.style.position = 'absolute';
      blinkImg.style.top = '0';
      blinkImg.style.left = '0';
      blinkImg.style.width = '100%';
      blinkImg.style.height = 'auto';
      blinkImg.style.display = 'none';
      wrapper.appendChild(blinkImg);
    }

    let mouthImg = null;
    if (someLook(dirDef, (look) => look.mouth)) {
      const mouthSrc = getMouth(dirDef, expression || 'normal');
      mouthImg = document.createElement('img');
      if (mouthSrc) mouthImg.src = mouthSrc;
      mouthImg.className = 'png-mouth';
      mouthImg.style.position = 'absolute';
      mouthImg.style.top = '0';
      mouthImg.style.left = '0';
      mouthImg.style.width = '100%';
      mouthImg.style.height = 'auto';
      mouthImg.style.opacity = '0';
      wrapper.appendChild(mouthImg);
    }

    container.appendChild(wrapper);
    return { baseImg, mouthImg, overlayImgs, blinkImg };
  }

  /** 立ち姿の絵を一枚用意し、その絵の大きさと余白に合わせて包みを整える */
  function buildBaseImage(wrapper, picture) {
    // 開いてある絵をそのまま使う（切り替えた瞬間に、姿が消えない）
    const baseImg = openedImgs.get(picture) || document.createElement('img');
    if (baseImg.getAttribute('src') !== picture.base) baseImg.src = picture.base;
    baseImg.className = 'png-base';
    baseImg.style.display = 'block';
    baseImg.style.width = 'auto';
    baseImg.style.height = 'auto';
    baseImg.style.maxHeight = getCharMaxHeight();
    baseImg.style.maxWidth = '100%';
    if (picture.height) {
      const { top, right, bottom, left } = picture.margin;
      baseImg.classList.add('png-sized');
      baseImg.style.height = `${picture.height / (1 - top - bottom)}cqw`;
      baseImg.style.maxHeight = 'none';
      baseImg.style.maxWidth = 'none';
      wrapper.style.maxWidth = 'none';
      wrapper.style.maxHeight = 'none';
      wrapper.style.flex = 'none';
      wrapper.style.translate = `${(right - left) * 50}% ${bottom * 100}%`;
    } else {
      wrapper.style.maxWidth = '100%';
      wrapper.style.maxHeight = '100%';
      wrapper.style.flex = '';
      wrapper.style.translate = '';
    }
    return baseImg;
  }

  function placeBubble(slot, { height }) {
    slot.bubbleEl.style.bottom = height ? `${Math.min(height + BUBBLE_GAP, BUBBLE_MAX)}%` : '';
  }

  // --- 絵の受け取り ---
  const loads = new Map(); // 住所 -> 描ける状態になったか（の約束）
  const ready = new Set(); // 描ける状態になった住所
  const openedImgs = new Map(); // 立ち姿の絵の定義 -> 開いてある絵

  /** 絵を一枚、描ける状態にする。届かない・壊れている・遅すぎる時は false（待ち続けない） */
  function load(src, img = new Image()) {
    if (!loads.has(src)) {
      img.src = src;
      loads.set(src, new Promise((resolve) => {
        const timer = setTimeout(resolve, LOAD_LIMIT);
        img.decode().then(() => ready.add(src), () => loads.delete(src)) // だめだった絵は、次に要る時に取り直す
          .then(() => { clearTimeout(timer); resolve(); });
      }).then(() => ready.has(src)));
    }
    return loads.get(src);
  }

  function openBase(def) {
    if (!openedImgs.has(def) || !loads.has(def.base)) {
      const img = new Image();
      openedImgs.set(def, img);
      if (!loads.has(def.base)) return load(def.base, img);
      img.src = def.base;
    }
    return load(def.base);
  }

  /** その向き・その表情で立つのに要る絵を、全部描ける状態にする */
  function openLook(dirDef, expression = 'normal') {
    const picture = getPicture(dirDef, expression);
    const parts = [...(picture.expressions[expression] || []), ...getBlink(dirDef, expression), getMouth(dirDef, expression)];
    return Promise.all([openBase(picture), ...parts.filter(Boolean).map((src) => load(src))]);
  }

  /** 残りの表情の絵も受け取っておく（表情が替わる時に待たせない） */
  function openRest(charId) {
    const charDef = CHARACTER_DEFS[charId];
    if (!charDef || closed) return;
    for (const dirDef of charDef.multiBase ? Object.values(charDef.bases) : [charDef.single]) {
      for (const name of new Set(['normal', ...['expressions', 'expressionBlink', 'expressionMouth', 'pictures'].flatMap((key) => Object.keys(dirDef[key]))])) {
        openLook(dirDef, name);
      }
    }
  }

  /** 次の姿の絵がまだ届いていなければ、今の姿のままにして、届いてから redo する */
  function isReady(slot, picture, redo) {
    if (ready.has(picture.base)) return true;
    const { character, base, expression } = slot;
    openBase(picture).then((ok) => {
      if (ok && !closed && slot.character === character && slot.base === base && slot.expression === expression) redo(slot);
    });
    return false;
  }

  /** スロットの表示を向きに合わせて全再構築する（向き変更・新規登場用） */
  function rebuildSlot(slot) {
    const charDef = CHARACTER_DEFS[slot.character];
    if (!charDef) return;
    const dirDef = getDirectionDef(charDef, slot.base || 'center');
    if (!dirDef) return;
    if (!isReady(slot, getPicture(dirDef, slot.expression), rebuildSlot)) return;

    stopBlink(slot);
    const wasVisible = slot.charContainer.style.display !== 'none';
    const { baseImg, mouthImg, overlayImgs, blinkImg } = buildCharacterDOM(
      slot.charContainer, dirDef, slot.expression
    );
    slot.baseImg = baseImg;
    slot.mouthImg = mouthImg;
    slot.blinkImg = blinkImg;
    slot.overlayImgs = overlayImgs;
    placeBubble(slot, getPicture(dirDef, slot.expression));
    startBlink(slot, dirDef);
    if (wasVisible) {
      slot.charContainer.style.display = 'flex';
      slot.charContainer.style.opacity = '1';
    }
  }

  /** 表情オーバーレイだけを差し替える（DOM全再構築より軽量） */
  function updateExpression(slot) {
    const charDef = CHARACTER_DEFS[slot.character];
    if (!charDef) return;
    const dirDef = getDirectionDef(charDef, slot.base || 'center');
    if (!dirDef) return;

    const wrapper = slot.charContainer.querySelector('.png-char-wrapper');
    if (!wrapper) return;
    const picture = getPicture(dirDef, slot.expression);
    if (!isReady(slot, picture, updateExpression)) return;

    // 既存オーバーレイを除去
    for (const img of slot.overlayImgs) img.remove();
    slot.overlayImgs = [];

    // 絵を丸ごと差し替える表情
    if (slot.baseImg && slot.baseImg.getAttribute('src') !== picture.base) {
      const baseImg = buildBaseImage(wrapper, picture);
      slot.baseImg.replaceWith(baseImg);
      slot.baseImg = baseImg;
      placeBubble(slot, picture);
      // 前の姿に合わせた目と口を残さない
      if (slot.blinkImg) slot.blinkImg.style.display = 'none';
      if (slot.mouthImg) slot.mouthImg.style.opacity = '0';
    }

    // 新しいオーバーレイを挿入（瞬き・口パク画像の前に）
    const exprOverlays = picture.expressions[slot.expression || 'normal'] || [];
    const insertBefore = slot.blinkImg || null;
    for (const src of exprOverlays) {
      const img = document.createElement('img');
      img.src = src;
      img.className = 'png-overlay';
      img.style.position = 'absolute';
      img.style.top = '0';
      img.style.left = '0';
      img.style.width = '100%';
      img.style.height = 'auto';
      wrapper.insertBefore(img, insertBefore);
      slot.overlayImgs.push(img);
    }

    // 表情ごとの口パク差し替え
    if (slot.mouthImg) {
      const mouthSrc = getMouth(dirDef, slot.expression);
      if (mouthSrc) slot.mouthImg.src = mouthSrc;
    }
  }

  /** single-base モードで向き指定に応じて自動反転（元画像は左向き前提） */
  function applyAutoFlip(slot, pos) {
    const charDef = CHARACTER_DEFS[slot.character];
    if (!charDef || charDef.multiBase) return;
    const flipped = slot.base === 'right';
    slot.flipped = flipped;
    const baseTransform = pos === 'center' ? 'translateX(-50%)' : '';
    slot.charContainer.style.transform = flipped ? `${baseTransform} scaleX(-1)` : baseTransform;
  }

  function clear() {
    for (const pos of POSITIONS) {
      const slot = slots[pos];
      stopBlink(slot);
      slot.charContainer.style.display = 'none';
      slot.charContainer.innerHTML = '';
      slot.character = null;
      slot.base = null;
      slot.expression = null;
      slot.baseImg = null;
      slot.mouthImg = null;
      slot.blinkImg = null;
      slot.overlayImgs = [];
    }
  }

  // --- 公開インターフェース ---
  return {
    slots,

    /** 場面が始まる前に、その場面で使う絵を全部、描ける状態にしておく。scenes: 場面の全部の指示 */
    async prepare(entries, scenes = entries) {
      const looks = [];
      const at = {}; // 場所 -> そこに立つ子の姿
      for (const pos of POSITIONS) at[pos] = { ...slots[pos] };
      for (const { position, character, base, expression } of scenes) {
        const one = at[position];
        if (!one) continue;
        if (character === 'empty') { one.character = null; continue; }
        if (character && character !== one.character) Object.assign(one, { character, base: 'center', expression: 'normal' });
        if (base) one.base = base;
        if (expression) one.expression = expression;
        const charDef = CHARACTER_DEFS[one.character];
        const dirDef = charDef && getDirectionDef(charDef, one.base);
        if (dirDef) looks.push(openLook(dirDef, one.expression));
      }
      await Promise.all(looks);
    },

    async setCharacter(pos, { character, base, expression, transition }) {
      const slot = slots[pos];
      if (!slot) return;

      const isInstant = transition === 'instant';

      // 退場
      if (character === 'empty') {
        stopBlink(slot);
        if (!isInstant) {
          await fadeElement(slot.charContainer, 1, 0, () => closed);
          if (closed) return;
        }
        slot.charContainer.style.display = 'none';
        slot.charContainer.innerHTML = '';
        slot.character = null;
        slot.base = null;
        slot.expression = null;
        slot.baseImg = null;
        slot.mouthImg = null;
        slot.blinkImg = null;
        slot.overlayImgs = [];
        return;
      }

      const isNewCharacter = character && character !== slot.character;

      if (isNewCharacter) {
        const charDef = CHARACTER_DEFS[character];
        if (!charDef) {
          console.warn(`Unknown character: ${character}`);
          return;
        }

        // 同キャラが別スロットにいたら除去
        for (const p of POSITIONS) {
          if (slots[p].character === character && p !== pos) {
            stopBlink(slots[p]);
            slots[p].charContainer.style.display = 'none';
            slots[p].charContainer.innerHTML = '';
            slots[p].character = null;
            slots[p].base = null;
            slots[p].expression = null;
            slots[p].baseImg = null;
            slots[p].mouthImg = null;
            slots[p].blinkImg = null;
            slots[p].overlayImgs = [];
          }
        }

        slot.character = character;
        slot.base = base || 'center';
        slot.expression = expression || 'normal';

        const dirDef = getDirectionDef(charDef, slot.base);
        if (!dirDef) return;

        // 絵が届いてから姿を出す。残りの表情の絵は、後ろで受け取っておく
        await openLook(dirDef, slot.expression);
        if (closed) return;
        openRest(character);

        const { baseImg, mouthImg, overlayImgs, blinkImg } = buildCharacterDOM(
          slot.charContainer, dirDef, slot.expression
        );
        slot.baseImg = baseImg;
        slot.mouthImg = mouthImg;
        slot.blinkImg = blinkImg;
        slot.overlayImgs = overlayImgs;
        placeBubble(slot, getPicture(dirDef, slot.expression));
        startBlink(slot, dirDef);

        // 反転を適用してからフェードイン
        applyAutoFlip(slot, pos);
        if (isInstant) {
          slot.charContainer.style.display = 'flex';
          slot.charContainer.style.opacity = '1';
        } else {
          slot.charContainer.style.display = 'flex';
          slot.charContainer.style.opacity = '0';
          await fadeElement(slot.charContainer, 0, 1, () => closed);
        }
        return;
      }

      // 既存キャラの向き変更
      if (base && base !== slot.base) {
        slot.base = base;
        rebuildSlot(slot);
      }

      // 既存キャラの表情変更
      if (expression && expression !== slot.expression) {
        slot.expression = expression;
        updateExpression(slot);
      }
    },

    setExpression(pos, name) {
      const slot = slots[pos];
      if (!slot?.character) return;
      if (name === slot.expression) return;
      slot.expression = name;
      updateExpression(slot);
    },

    setBase(pos, base) {
      const slot = slots[pos];
      if (!slot?.character) return;
      if (base === slot.base) return;
      slot.base = base;
      const charDef = CHARACTER_DEFS[slot.character];
      if (charDef && !charDef.multiBase) {
        applyAutoFlip(slot, pos);
      } else {
        rebuildSlot(slot);
      }
    },

    /** 左右反転 */
    setFlip(pos, flipped) {
      const slot = slots[pos];
      if (!slot?.character) return;
      slot.flipped = flipped;
      const base = pos === 'center' ? 'translateX(-50%)' : '';
      slot.charContainer.style.transform = flipped ? `${base} scaleX(-1)` : base;
    },

    /** 口パク (0-1): 0.5以上で口を開く */
    setLipSync(pos, value) {
      const slot = slots[pos];
      if (!slot?.mouthImg) return;
      const dirDef = dirDefOf(slot);
      // 次の姿の絵を待っている間は、今の姿と口が合わないので出さない
      const settled = dirDef && slot.baseImg?.getAttribute('src') === getPicture(dirDef, slot.expression).base;
      slot.mouthImg.style.opacity = value > 0.4 && settled && getMouth(dirDef, slot.expression) ? '1' : '0';
    },

    onFrame(callback) {
      frameCallbacks.push(callback);
      startAnimLoop();
    },

    getModel(pos) {
      return slots[pos]?.baseImg || null;
    },

    clear,

    destroy() {
      if (closed) return;
      closed = true;
      window.removeEventListener('resize', updateCharLayout);
      clear();
      openedImgs.clear();
      charLayer.remove();
      overlayEl.remove();
    },
  };

  // --- 瞬きアニメーション ---

  function startBlink(slot, dirDef) {
    if (!slot.blinkImg) return;
    stopBlink(slot);

    function scheduleNext() {
      const interval = 2000 + Math.random() * 4000;
      slot.blinkTimer = setTimeout(() => {
        if (getBlink(dirDef, slot.expression).length) playBlinkSequence(slot, dirDef);
        scheduleNext();
      }, interval);
    }
    scheduleNext();
  }

  function playBlinkSequence(slot, dirDef) {
    const picture = getPicture(dirDef, slot.expression);
    const frames = getBlink(dirDef, slot.expression);
    const { blinkFrameMs: frameMs } = picture;
    const { blinkImg } = slot;
    if (slot.baseImg?.getAttribute('src') !== picture.base) return; // 次の姿の絵を待っている
    let i = 0;

    function nextFrame() {
      if (slot.blinkImg !== blinkImg) return; // 瞬きの途中で、いなくなったか、立て直された
      if (i >= frames.length || getBlink(dirDef, slot.expression) !== frames) {
        slot.blinkImg.style.display = 'none';
        return;
      }
      const src = frames[i];
      if (src) {
        slot.blinkImg.src = src;
        slot.blinkImg.style.display = 'block';
      } else {
        slot.blinkImg.style.display = 'none';
      }
      i++;
      setTimeout(nextFrame, frameMs);
    }
    nextFrame();
  }

  function stopBlink(slot) {
    if (slot.blinkTimer) {
      clearTimeout(slot.blinkTimer);
      slot.blinkTimer = null;
    }
    if (slot.blinkImg) {
      slot.blinkImg.style.display = 'none';
    }
  }
}

// --- フェードアニメーション ---

function fadeElement(el, from, to, isClosed) {
  return new Promise(resolve => {
    el.style.opacity = String(from);
    const start = performance.now();
    const tick = () => {
      if (isClosed()) { resolve(); return; }
      const elapsed = performance.now() - start;
      const t = Math.min(elapsed / FADE_DURATION, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      el.style.opacity = String(from + (to - from) * eased);
      if (t < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}

// --- 呼吸アニメーションCSS ---

function injectBreathingCSS() {
  if (document.getElementById('kitsune-breathing-css')) return;
  const style = document.createElement('style');
  style.id = 'kitsune-breathing-css';
  style.textContent = `
    @keyframes kitsune-breathing {
      0%, 100% { transform: scaleY(1) translateY(0); }
      50% { transform: scaleY(1.002) translateY(-0.05%); }
    }
    .png-char-wrapper.breathing {
      animation: kitsune-breathing 4s ease-in-out infinite;
      transform-origin: bottom center;
    }
  `;
  document.head.appendChild(style);
}
