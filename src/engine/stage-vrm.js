/**
 * VRM ステージ — Three.js Canvas + CSS吹き出しの二層構成
 *
 * 共通インターフェース:
 *   slots, setCharacter(), setExpression(), setBase(), setPose(), setLipSync(),
 *   getModel(), onFrame(), clear(), destroy()
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { createFader } from './vrm-fader.js';
import { applyPose, facingSign } from './vrm-pose.js';
import { clearArms } from './vrm-arms.js';
import { createHands, USUAL } from './vrm-hands.js';
import { setupSprings, settleSprings } from './vrm-springs.js';
import { createLife } from './vrm-life.js';
import { addLights, fitOutlines, fixBrightShades } from './vrm-light.js';
import { closeImages, shrinkTextures, uploadTextures } from './vrm-textures.js';
import { fetchModel } from './model-cache.js';

const POSITIONS = ['left', 'center', 'right'];

// 左右スロットの立ち位置（カメラが -Z 側なので左右反転）。横長の窓では中央から 0.8m、
// 正方形や縦長の窓では、はみ出さないよう画面の幅に合わせて寄せる
const SLOT_SIDE = { left: 1, center: 0, right: -1 };
const SLOT_MAX_X = 0.8;
const SLOT_WIDTH_RATIO = 0.66;

// 吹き出しは頭のてっぺんの少し上に置く（画面の高さに対する %）
const BUBBLE_GAP = 3;
const BUBBLE_MAX = 74;

// 向き（base）: Y軸回転量
const BASE_ROTATION = {
  left:  -0.5,
  center: 0,
  right:  0.5,
};

// カメラプリセット
const CAMERA_PRESETS = {
  bust: { pos: [0, 1.25, -3.5], look: [0, 1.1, 0] },
  face: { pos: [0, 1.45, -2.0], look: [0, 1.4, 0] },
  full: { pos: [0, 0.9, -5.0],  look: [0, 0.8, 0] },
  wide: { pos: [0, 1.0, -6.0],  look: [0, 0.9, 0] },
  talk: { pos: [0, 1.8, -5.5],  look: [0, 1.2, 0] },
};

// 小さい子だけの場面では、カメラが寄る。一番背の高い子の頭がこの高さ（m）に見えるまで近づき、
// それより高い子がいれば寄らずに、背の差をそのまま見せる
const FULL_VIEW_TOP = 1.4;
const CLOSEST = 0.45;
const ZOOM_SECONDS = 1.2;

// 覚えておく人数。これを超えたら、出番のない子から忘れる
const KEEP = 4;

// vrm -> 呼吸・まばたき・視線・表情の係
const lives = new WeakMap();

// vrm -> ポーズの係
const hands = new WeakMap();

// vrm -> 揺れものを落ち着かせた場所と向き（用意してから登場するまでの間だけ持つ）
const settledAt = new WeakMap();

// vrm -> 頭のてっぺんの高さ（m。髪や帽子も含む）
const tops = new WeakMap();

export async function createVRMStage(containerEl, worldConfig) {
  const closing = new AbortController();
  const { signal } = closing; // 閉じたら止まる。リスナー・受け取り・途中の支度は、全部これを見る

  // モデルのキャッシュ。描画の係ごとに絵を渡すので、舞台をまたいで使い回せない
  const vrmCache = {}; // キャラクター名 -> vrm（の約束）
  const alive = new Set(); // 読み終えて、まだ片づけていない vrm

  function discard(vrm) {
    alive.delete(vrm);
    VRMUtils.deepDispose(vrm.scene);
  }

  // worldConfig.characters からモデルパスを構築
  const CHARACTER_MODELS = {};
  for (const [id, def] of Object.entries(worldConfig.characters || {})) {
    CHARACTER_MODELS[id] = def.model;
  }

  // --- Three.js セットアップ ---
  const width = containerEl.clientWidth;
  const height = containerEl.clientHeight;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const canvasEl = renderer.domElement;
  canvasEl.style.position = 'absolute';
  canvasEl.style.top = '0';
  canvasEl.style.left = '0';
  canvasEl.style.width = '100%';
  canvasEl.style.height = '100%';
  canvasEl.style.zIndex = '1';
  canvasEl.style.pointerEvents = 'none';
  containerEl.appendChild(canvasEl);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(20, width / height, 0.1, 100);

  // カメラプリセット適用
  const preset = CAMERA_PRESETS[worldConfig.camera] || CAMERA_PRESETS.talk;
  const view = { scale: 1, from: 1, goal: 1, t: 1 }; // scale: カメラの寄り具合（1 で寄らない）
  function setView(scale) {
    view.scale = scale;
    camera.position.set(...preset.pos).multiplyScalar(scale);
    camera.lookAt(new THREE.Vector3(...preset.look).multiplyScalar(scale));
    camera.updateMatrixWorld();
  }
  setView(1);

  // ライティング
  addLights(scene, worldConfig.light);

  // --- VRMローダー ---
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  // 1m を何画素で映すか。VRoid の絵は 2048 のままだと、全身を映す窓には細かすぎる
  const pixelsPerMeter = (height * window.devicePixelRatio)
    / (2 * Math.abs(camera.position.z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  loader.register(shrinkTextures(pixelsPerMeter > 900 ? 2048 : 1024));
  let reading = Promise.resolve(); // 受け取りは同時、広げるのは一人ずつ（メモリの山を低くする）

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

    slots[pos] = {
      element: slotEl,
      bubbleEl,
      character: null,
      base: null,
      expression: null,
      vrm: null,
    };
  }

  // --- VRM読み込み ---
  function loadVRM(id) {
    if (!vrmCache[id]) {
      vrmCache[id] = readVRM(id).catch((err) => {
        if (signal.aborted) return null;
        delete vrmCache[id]; // 失敗を覚え込まない。次に呼ばれた時に読み直す
        throw err;
      });
    }
    return vrmCache[id];
  }

  async function readVRM(id) {
    const modelPath = CHARACTER_MODELS[id];
    if (!modelPath) {
      console.warn(`Unknown character: ${id}`);
      return null;
    }

    const file = fetchModel(modelPath, signal);
    file.catch(() => {}); // 失敗は下の await で受ける
    const turn = reading.then(async () => {
      const data = await file;
      if (signal.aborted) return null;
      const read = await loader.parseAsync(data, THREE.LoaderUtils.extractUrlBase(modelPath));
      if (signal.aborted) {
        closeImages(read);
        return null;
      }
      uploadTextures(read, renderer);
      return read;
    });
    reading = turn.catch(() => {});
    const gltf = await turn;
    if (!gltf) return null; // 読んでいる間に閉じた
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error(`${id} を VRM として読めませんでした`);
    alive.add(vrm);

    VRMUtils.removeUnnecessaryJoints(vrm.scene);
    // VRoid の顔は、七つほどの部品がそれぞれ顔全体の点と変形を抱えている。使う点だけに絞る
    VRMUtils.removeUnnecessaryVertices(vrm.scene);
    tops.set(vrm, new THREE.Box3().setFromObject(vrm.scene, true).max.y);
    const rest = applyPose(vrm, worldConfig.characters[id].pose);
    setupSprings(vrm);
    settleSprings(vrm);
    clearArms(vrm);
    hands.set(vrm, createHands(vrm, worldConfig.characters[id].usualPose));
    lives.set(vrm, createLife(vrm, rest, hands.get(vrm), { mouthSpeed: worldConfig.mouthSpeed }));
    fixBrightShades(vrm);
    return vrm;
  }

  /** 覚えている人数が多すぎたら、窓にいない・次の出番もない子を忘れる */
  async function forget(needed) {
    const ids = Object.keys(vrmCache);
    let over = new Set([...ids, ...needed]).size - KEEP;
    for (const id of ids) {
      if (over <= 0) return;
      if (needed.has(id)) continue;
      const vrm = await vrmCache[id].catch(() => null);
      if (vrm?.scene.parent) continue;
      delete vrmCache[id];
      if (vrm) discard(vrm);
      over--;
    }
  }

  /** 顔ぶれに合わせてカメラを寄せる。誰か立っている時は、ゆっくり動かして終わりを待つ */
  async function frameCast(vrms) {
    const standing = POSITIONS.some((pos) => slots[pos].vrm);
    const tallest = Math.max(0, ...vrms.map((vrm) => tops.get(vrm)));
    const goal = worldConfig.cameraFit === false || !tallest
      ? 1
      : THREE.MathUtils.clamp(tallest / FULL_VIEW_TOP, CLOSEST, 1);
    if (Math.abs(goal - view.goal) < 0.01) return;
    Object.assign(view, { from: view.scale, goal, t: standing ? 0 : 1 });
    if (!standing) { setView(goal); return; }
    await new Promise((resolve) => { view.done = resolve; });
  }

  function moveView(delta) {
    if (view.t >= 1) return;
    view.t = Math.min(1, view.t + Math.min(delta, 0.1) / ZOOM_SECONDS);
    setView(THREE.MathUtils.lerp(view.from, view.goal, THREE.MathUtils.smoothstep(view.t, 0, 1)));
    for (const pos of POSITIONS) layoutSlot(pos);
    if (view.t >= 1) view.done?.();
  }

  function slotX(pos) {
    const halfWidth = Math.abs(camera.position.z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    return SLOT_SIDE[pos] * Math.min(SLOT_MAX_X * view.scale, halfWidth * SLOT_WIDTH_RATIO);
  }

  /** 窓の形に合わせて、立ち位置・吹き出しの高さ・輪郭線を決める */
  function layoutSlot(pos) {
    const { vrm, bubbleEl } = slots[pos];
    if (!vrm) return;
    vrm.scene.position.set(slotX(pos), 0, 0);

    camera.updateMatrixWorld();
    const head = new THREE.Vector3(vrm.scene.position.x, tops.get(vrm), 0).project(camera);
    const bottom = ((head.y + 1) / 2) * 100 + BUBBLE_GAP;
    bubbleEl.style.bottom = `${THREE.MathUtils.clamp(bottom, 0, BUBBLE_MAX).toFixed(1)}%`;
    fitOutlines(vrm, camera, containerEl.clientHeight, worldConfig.outline);
  }

  /** 揺れものが落ち着いた時の控え */
  const placeOf = (vrm) => `${vrm.scene.position.x} ${vrm.scene.rotation.y} ${hands.get(vrm).pose}`;

  function placeSlot(pos) {
    const { vrm } = slots[pos];
    if (!vrm) return;
    layoutSlot(pos);

    // 用意した時と同じ場所・向き・ポーズなら、揺れものはもう落ち着いている
    if (settledAt.get(vrm) !== placeOf(vrm)) settleSprings(vrm);
    settledAt.delete(vrm);
  }

  /**
   * 見えない所で一度描いて、絵や形を描画の係へ渡し終えておく。
   * 普段の画布とフェード用の画布では支度が別なので、両方で描く。
   */
  function warmUp(vrm, { position, base, pose }) {
    hands.get(vrm).set(pose, position, true);
    vrm.scene.rotation.y = (BASE_ROTATION[base || 'center'] ?? 0) + facingOffset(vrm);
    vrm.scene.position.set(slotX(position), 0, 0);
    settleSprings(vrm);
    settledAt.set(vrm, placeOf(vrm));

    scene.add(vrm.scene);
    fader.set(vrm, 0);
    fader.render(renderer, scene, camera);
    fader.set(vrm, 1);
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    scene.remove(vrm.scene);
    fader.render(renderer, scene, camera);
  }

  // --- フレームコールバック ---
  const frameCallbacks = [];
  const clock = new THREE.Clock();

  let left = false; // 頁を離れて、描画の場所を返したか
  let frame = 0;

  function animate() {
    if (left) return;
    frame = requestAnimationFrame(animate);
    const delta = clock.getDelta();

    moveView(delta);

    // VRM更新
    for (const pos of POSITIONS) {
      const slot = slots[pos];
      if (!slot.vrm) continue;
      turnToward(slot, delta);
      // 正面を向いている時は見ている人を、横を向いている時はその先を見る
      lives.get(slot.vrm).update(delta, camera, slot.base === 'center');
      slot.vrm.update(delta);
    }

    // 登録コールバック実行
    for (const cb of frameCallbacks) cb();

    fader.render(renderer, scene, camera);
  }
  const fader = createFader();
  animate();

  // リサイズ対応
  function handleResize() {
    const w = containerEl.clientWidth;
    const h = containerEl.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    for (const pos of POSITIONS) placeSlot(pos);
  }
  window.addEventListener('resize', handleResize, { signal });

  // iPhone は離れた頁のメモリをすぐには片づけない。開き直しが続くと積み重なって落ちるので、自分で返す。
  // 返した後や、描画の場所を取り上げられた後に戻ってきたら、読み直す
  window.addEventListener('pagehide', () => {
    left = true;
    renderer.forceContextLoss();
  }, { signal });
  window.addEventListener('pageshow', () => { if (left) location.reload(); }, { signal });
  document.addEventListener('visibilitychange', () => { if (left && !document.hidden) location.reload(); }, { signal });
  canvasEl.addEventListener('webglcontextrestored', () => location.reload(), { signal });

  function clear() {
    for (const pos of POSITIONS) {
      const slot = slots[pos];
      if (slot.vrm) {
        scene.remove(slot.vrm.scene);
        slot.vrm = null;
      }
      slot.character = null;
      slot.base = null;
      slot.expression = null;
    }
  }

  // --- 公開インターフェース ---
  return {
    slots,

    /** 場面が始まる前に、出番の子を読み込んで支度しておく。entries: [{ character, position, base, pose }]。scenes: 場面の指示の全部。返り値は、用意できなかった子 */
    async prepare(entries, scenes = entries) {
      const first = new Map();
      for (const e of entries) if (!first.has(e.character)) first.set(e.character, e);
      await forget(new Set(first.keys()));
      if (signal.aborted) return;
      const ready = [];
      const missing = [];
      await Promise.all([...first].map(async ([id, entry]) => {
        try {
          const vrm = await loadVRM(id);
          if (vrm) ready.push([vrm, entry]);
        } catch (err) {
          console.warn(`${id} を用意できませんでした`, err);
          missing.push(id);
        }
      }));

      if (signal.aborted) return;

      // 前の場面から立ったままの子も、顔ぶれに数える
      const staying = POSITIONS.map((pos) => slots[pos].vrm).filter(Boolean);
      await frameCast([...ready.map(([vrm]) => vrm), ...staying]);
      for (const [vrm, entry] of ready) {
        if (signal.aborted) return;
        if (!vrm.scene.parent) warmUp(vrm, entry);
        await new Promise((resolve) => setTimeout(resolve)); // 一人ごとに息をつく
      }

      // ポーズをとる場面なら、手の触れる所を先に量っておく
      if (scenes.some((cmd) => cmd.pose && cmd.pose !== USUAL)) {
        for (const [vrm] of ready) hands.get(vrm).prepare();
      }
      return missing;
    },

    async setCharacter(pos, { character, base, expression, pose, transition }) {
      const slot = slots[pos];
      if (!slot) return;

      const isInstant = transition === 'instant';

      // 退場
      if (character === 'empty') {
        if (slot.vrm) {
          if (!isInstant) {
            await fader.fade(slot.vrm, 1, 0);
            if (signal.aborted) return;
          }
          scene.remove(slot.vrm.scene);
          slot.vrm = null;
        }
        slot.character = null;
        slot.base = null;
        slot.expression = null;
        return;
      }

      const isNewCharacter = character && character !== slot.character;

      if (isNewCharacter) {
        // 既存を除去
        if (slot.vrm) {
          scene.remove(slot.vrm.scene);
          slot.vrm = null;
        }

        const vrm = await loadVRM(character);
        if (!vrm || signal.aborted) return;

        // 同キャラが別スロットにいたら除去
        for (const p of POSITIONS) {
          if (slots[p].vrm === vrm && p !== pos) {
            scene.remove(vrm.scene);
            slots[p].vrm = null;
            slots[p].character = null;
            slots[p].base = null;
            slots[p].expression = null;
          }
        }

        slot.turn = { angle: BASE_ROTATION[base || 'center'] ?? 0, speed: 0 };
        vrm.scene.rotation.y = slot.turn.angle + facingOffset(vrm);
        lives.get(vrm).setExpression(expression || 'neutral', true);
        hands.get(vrm).set(pose, pos, true);

        // フェードイン用の透明度
        fader.set(vrm, isInstant ? 1 : 0);
        scene.add(vrm.scene);

        slot.vrm = vrm;
        placeSlot(pos);
        slot.character = character;
        slot.base = base || 'center';

        if (!isInstant) {
          await fader.fade(vrm, 0, 1);
          if (signal.aborted) return;
        }
      }

      // 向き更新
      if (base && slot.vrm) {
        slot.base = base;
      }

      // 表情更新
      if (expression && slot.vrm) {
        slot.expression = expression;
        lives.get(slot.vrm).setExpression(expression);
      }

      // ポーズ更新
      if (pose && slot.vrm) hands.get(slot.vrm).set(pose, pos);
    },

    setExpression(pos, name) {
      const slot = slots[pos];
      if (!slot?.vrm) return;
      slot.expression = name;
      lives.get(slot.vrm).setExpression(name);
    },

    setBase(pos, base) {
      const slot = slots[pos];
      if (!slot?.vrm) return;
      slot.base = base;
    },

    /** 手のしぐさ（vrm-hands.js の名前）。USUAL で、その子のふだんのポーズに戻る */
    setPose(pos, name) {
      const slot = slots[pos];
      if (slot?.vrm) hands.get(slot.vrm).set(name, pos);
    },

    setLipSync(pos, value) {
      const slot = slots[pos];
      if (!slot?.vrm) return;
      lives.get(slot.vrm).setMouth(value);
    },

    /** 吹き出しに出た文字に合わせて口を動かす。喋り終わりは null */
    speak(pos, ch) {
      const slot = slots[pos];
      if (slot?.vrm) lives.get(slot.vrm).speak(ch);
    },

    onFrame(callback) {
      frameCallbacks.push(callback);
    },

    getModel(pos) {
      return slots[pos]?.vrm || null;
    },

    clear,

    destroy() {
      if (signal.aborted) return;
      closing.abort();
      cancelAnimationFrame(frame);
      view.done?.(); // カメラが寄り終わるのを待っている所を起こす
      clear();
      fader.dispose();
      for (const vrm of alive) discard(vrm);
      renderer.dispose();
      renderer.forceContextLoss();
      canvasEl.remove();
      overlayEl.remove();
    },
  };
}

// --- 向き ---

// カメラは -Z 側にいる。VRM 1.0 は正面が +Z なので半回転させる
function facingOffset(vrm) {
  return facingSign(vrm) > 0 ? Math.PI : 0;
}

// 向きを変える時は、動き出しと止まり際をなめらかに（髪が跳ねない速さで約0.8秒）
const TURN_STIFFNESS = 7;

function turnToward(slot, delta) {
  const goal = BASE_ROTATION[slot.base] ?? 0;
  const turn = slot.turn;
  let left = Math.min(delta, 0.1);
  while (left > 1e-6) {
    const dt = Math.min(left, 1 / 60);
    turn.speed += ((goal - turn.angle) * TURN_STIFFNESS ** 2 - turn.speed * 2 * TURN_STIFFNESS) * dt;
    turn.angle += turn.speed * dt;
    left -= dt;
  }
  slot.vrm.scene.rotation.y = turn.angle + facingOffset(slot.vrm);
}
