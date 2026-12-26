/**
 * VRM の生きている気配 — 呼吸・重心のゆらぎ・まばたき・視線・表情のなめらかな切り替え
 *
 * 立ち姿（vrm-pose.js）の角度を起点に、毎フレーム小さな動きを足す。
 * 角度の向きは vrm-pose.js と同じく VRM 1.0 基準で書き、sign で VRM 0.x に合わせる。
 */

import * as THREE from 'three';
import { createMouth } from './vrm-mouth.js';
import { facingSign } from './vrm-pose.js';

const BREATH_SECONDS = 4.2;
const BLINK = { close: 0.07, hold: 0.04, open: 0.13 };
const EXPRESSION_SPEED = 6; // 表情が切り替わる速さ（1 / 秒）

// 表情そのものが目を閉じる・口を開ける分。まばたきや口パクと足し算になると顔が崩れる。
// 目のほうは子によって違うので量る（eyesClosedBy）。笑顔は下まぶたも上がって閉じきるので、量らずに 1
const EYES_CLOSED_BY = { happy: 1 };
// 悲しい・くつろぎは下まぶたも少し上がる。上まぶたで量った値を、その分だけ増やす（五体を見比べて決めた）
const LOWER_LID = { sad: 1.6, relaxed: 1.6 };
const MOUTH_OPENED_BY = { happy: 0.6, surprised: 0.5 };

const NONE = [0, 0, 0];

const between = (min, max) => min + Math.random() * (max - min);
const ease = (now, goal, speed, dt) => now + (goal - now) * (1 - Math.exp(-speed * dt));

/** その表情が、まばたきの何割ぶん上まぶたを下ろしているかを、顔の変形から量る */
function eyesClosedBy(vrm, name) {
  const em = vrm.expressionManager;
  const shape = (n) => {
    const moves = new Map(); // 顔の部品 -> [変形, 濃さ] の一覧
    for (const bind of em?.getExpression(n)?.binds || []) {
      for (const mesh of bind.primitives || []) {
        const morph = mesh.geometry.morphAttributes.position?.[bind.index];
        if (morph) moves.set(mesh, [...(moves.get(mesh) || []), [morph, bind.weight]]);
      }
    }
    return moves;
  };
  const sum = (list, i, axis) => list.reduce((n, [morph, weight]) => n + morph.getComponent(i, axis) * weight, 0);

  const blink = shape('blink');
  const face = name ? shape(name) : new Map();
  let along = 0;
  let full = 0;
  for (const [mesh, close] of blink) {
    const other = face.get(mesh) || [];
    for (let i = 0; i < close[0][0].count; i++) {
      for (let axis = 0; axis < 3; axis++) {
        const c = sum(close, i, axis);
        if (!c) continue;
        full += c * c;
        along += c * sum(other, i, axis);
      }
    }
  }
  return full ? THREE.MathUtils.clamp(along / full, 0, 1) : 0;
}

/** hands: ポーズの係（vrm-hands.js） */
export function createLife(vrm, rest, hands, { mouthSpeed } = {}) {
  const sign = facingSign(vrm);
  const bones = {};
  for (const name of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftShoulder', 'rightShoulder']) {
    const node = vrm.humanoid?.getNormalizedBoneNode(name);
    if (node) bones[name] = { node, base: rest[name]?.clone() || node.rotation.clone() };
  }

  let time = 0;
  const phase = Math.random() * 100; // 並んだ時に全員の動きがそろわないように

  const blink = { wait: between(1.5, 3.5), t: -1 };
  const weights = {}; // 表情名 -> いまの濃さ
  const actual = {}; // 表情名 -> その子の中での名前
  const lids = {}; // 表情名 -> 目を閉じている分（0〜1）
  let expression = 'neutral';
  const mouth = createMouth(vrm, mouthSpeed);

  const glance = { wait: between(1, 2.5), yaw: 0, pitch: 0 };
  const eyes = { yaw: 0, pitch: 0 };
  const head = { yaw: 0, pitch: 0 };
  const target = new THREE.Object3D();
  const from = new THREE.Vector3();
  const dir = new THREE.Vector3();
  if (vrm.lookAt) vrm.lookAt.target = target;
  let lean = {}; // ポーズで頭や首に足す角度

  function add(name, x, y, z) {
    const bone = bones[name];
    if (!bone) return;
    const [px, py, pz] = lean[name] ?? NONE;
    bone.node.rotation.set(bone.base.x + (x + px) * sign, bone.base.y + y + py, bone.base.z + (z + pz) * sign);
  }

  function updateBlink(dt) {
    const total = BLINK.close + BLINK.hold + BLINK.open;
    if (blink.t < 0) {
      blink.wait -= dt;
      if (blink.wait > 0) return 0;
      blink.t = 0;
    }
    blink.t += dt;
    if (blink.t >= total) {
      blink.t = -1;
      blink.wait = Math.random() < 0.15 ? 0.12 : between(2, 6); // たまに二度続ける
      return 0;
    }
    if (blink.t < BLINK.close) return blink.t / BLINK.close;
    if (blink.t < BLINK.close + BLINK.hold) return 1;
    return 1 - (blink.t - BLINK.close - BLINK.hold) / BLINK.open;
  }

  function updateGaze(dt, camera, atCamera) {
    glance.wait -= dt;
    if (glance.wait <= 0) {
      const away = Math.random() < 0.2; // ときどき、ふっと目をそらす
      glance.yaw = away ? between(0.12, 0.24) * (Math.random() < 0.5 ? -1 : 1) : between(-0.04, 0.04);
      glance.pitch = away ? between(-0.08, 0.04) : between(-0.025, 0.025);
      glance.wait = away ? between(0.5, 1.2) : between(1, 3.5);
    }

    // 体の正面を 0 とした、見たい方向
    let yaw = 0;
    let pitch = 0;
    if (atCamera && vrm.lookAt) {
      vrm.lookAt.getLookAtWorldPosition(from);
      dir.setFromMatrixPosition(camera.matrixWorld).sub(from);
      dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -vrm.scene.rotation.y);
      yaw = THREE.MathUtils.clamp(Math.atan2(dir.x * sign, dir.z * sign), -0.5, 0.5);
      pitch = THREE.MathUtils.clamp(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)), -0.3, 0.3);
    }
    eyes.yaw = ease(eyes.yaw, yaw + glance.yaw, 28, dt);
    eyes.pitch = ease(eyes.pitch, pitch + glance.pitch, 28, dt);
    // 顔は遅れて、少しだけついていく
    head.yaw = ease(head.yaw, (yaw + glance.yaw) * 0.3, 3, dt);
    head.pitch = ease(head.pitch, (pitch + glance.pitch) * 0.3, 3, dt);
  }

  function placeTarget() {
    if (!vrm.lookAt) return;
    vrm.lookAt.getLookAtWorldPosition(from);
    const flat = Math.cos(eyes.pitch) * 5;
    dir.set(Math.sin(eyes.yaw) * flat * sign, Math.sin(eyes.pitch) * 5, Math.cos(eyes.yaw) * flat * sign);
    dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, vrm.scene.rotation.y);
    target.position.copy(from).add(dir);
  }

  // VRM 0.x の「驚き」は規格外の扱いで、VRoid は Surprised と大文字で書き出す。大小を問わず探す
  function findExpression(name) {
    const list = vrm.expressionManager?.expressions || [];
    const hit = list.find((e) => e.expressionName === name)
      || list.find((e) => e.expressionName.toLowerCase() === name.toLowerCase());
    return hit?.expressionName;
  }

  function updateFace(dt) {
    const em = vrm.expressionManager;
    if (!em) return;
    let closed = 0;
    let opened = 0;
    const shown = {}; // その子の中での表情名 -> 濃さ
    for (const name of Object.keys(weights)) {
      const goal = name === expression ? 1 : 0;
      const step = EXPRESSION_SPEED * dt;
      weights[name] += THREE.MathUtils.clamp(goal - weights[name], -step, step);
      const w = weights[name] * weights[name] * (3 - 2 * weights[name]);
      if (actual[name]) em.setValue(actual[name], w);
      shown[actual[name]] = w;
      closed += w * lids[name];
      if (!mouth.canTuck(actual[name])) opened += w * (MOUTH_OPENED_BY[name] || 0);
    }
    em.setValue('blink', updateBlink(dt) * Math.max(0, 1 - closed));
    mouth.update(dt, shown, opened);
  }

  return {
    setExpression(name, instant = false) {
      expression = name || 'neutral';
      if (expression !== 'neutral' && !(expression in weights)) {
        weights[expression] = 0;
        actual[expression] = findExpression(expression);
        lids[expression] = EYES_CLOSED_BY[expression]
          ?? Math.min(1, eyesClosedBy(vrm, actual[expression]) * (LOWER_LID[expression] || 1));
      }
      if (instant) for (const key of Object.keys(weights)) weights[key] = key === expression ? 1 : 0;
    },

    speak: mouth.speak,
    setMouth: mouth.setLevel,

    update(delta, camera, atCamera) {
      const dt = Math.min(delta, 0.1);
      time += dt;
      const amount = Math.min(time / 2, 1); // 登場直後は静かに始める

      const breath = Math.sin((time / BREATH_SECONDS) * Math.PI * 2) * amount;
      const t = time + phase;
      const sway = (Math.sin(t * 0.53) + Math.sin(t * 0.31 + 1.7) * 0.6) * amount;
      const nod = (Math.sin(t * 0.43 + 0.6) + Math.sin(t * 0.71) * 0.5) * amount;

      updateGaze(dt, camera, atCamera);
      lean = hands.lean(dt);
      add('spine', -0.006 * breath, 0.006 * sway, 0.006 * sway);
      add('chest', -0.014 * breath, 0.004 * sway, 0.004 * sway);
      add('upperChest', -0.01 * breath, 0, 0);
      add('leftShoulder', 0, 0, 0.018 * breath);
      add('rightShoulder', 0, 0, -0.018 * breath);
      add('neck', 0.012 * breath - head.pitch * 0.4 + 0.006 * nod, head.yaw * 0.4, -0.006 * sway);
      add('head', 0.014 * breath - head.pitch * 0.6 + 0.008 * nod, head.yaw * 0.6 + 0.01 * sway, -0.008 * sway);
      hands.update(dt);
      placeTarget();
      updateFace(dt);
    },
  };
}
