/**
 * VRM のポーズ — 手を振る・腰に手・頬に手など、台本で選べる手のしぐさ
 *
 * 角度を決め打ちにすると、体つきや服によって手がめり込んだり浮いたりする。
 * そこで、その子の腰や頬の表面を量り、そこへ手が届くように肩と肘の角度を毎コマ計算する。
 * 体が揺れたり顔が動いたりしても、手は触れている所に付いていく。
 *
 * 向きは vrm-pose.js と同じく VRM 1.0 基準（正面が +Z、キャラの左が +X）。
 * ただし手のしぐさは左右どちらの手でも使えるよう、X だけは「体の外側が +」で書く。
 */

import * as THREE from 'three';
import { facingSign } from './vrm-pose.js';

/** その子の、ふだんのポーズを指す名前。world.json のキャラ定義の "usualPose" で選ぶ（無ければ、腕を下ろす） */
export const USUAL = 'usual';
/** 腕を下ろした、立ち姿（vrm-pose.js）のまま */
const DOWN = 'down';

const MOVE_SECONDS = 0.75;
const AROUND = 0.5; // 体をよけて回る時に、腕を外へ開く角度（ラジアン）
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const JOINTS = ['Proximal', 'Intermediate', 'Distal'];
const JOINTS_OF_THUMB = ['Proximal', 'Distal'];

/**
 * 手のしぐさ。fingers: 手首から指先への向き。palm: 手のひらの向き。elbow: 肘を逃がす向き。
 * at: 触れる所（measure の答えの名前）。無ければ upper・lower（上腕・前腕の向き）で形だけを作る。
 * around: 移る途中、腕を外へ開いて、体をよけて回る。
 * curl: 指の曲げ（人差し指から小指へ）。joints: 根元・真ん中・先の節を、それぞれ何割曲げるか（真ん中と先を深く折ると、内側の輪郭線が黒い点になってのぞく）。reach: 触れる点が、手首から指の付け根までの何倍の所に来るか（'tip' なら中指の先、'index' なら人差し指の先）。
 * thick: 触れる所から手のひらまでの厚み。edge: 手のひらではなく、親指の側を触れる所へ向ける時の厚み。
 * ahead: 触れる所より、どれだけ前か。どれも、手首から指の付け根までの何倍か。thumb: 親指を握り込む角度。
 */
const HANDS = {
  wave: {
    upper: [0.5, -0.8, 0.3], lower: [0.3, 0.95, 0.2],
    fingers: [0.12, 1, 0.05], palm: [0, 0, 1],
    curl: [0.06, 0.05, 0.08, 0.12], swing: true,
  },
  hip: {
    at: 'hip', elbow: [1, 0.1, -0.45],
    fingers: [-0.35, -0.55, 0.75], palm: [-1, 0, -0.35],
    curl: [0.16, 0.2, 0.24, 0.28], reach: 0.75,
  },
  behind: {
    at: 'back', elbow: [0.8, 0, -0.6],
    fingers: [-0.8, -0.6, 0], palm: [0, 0, -1],
    curl: [0.25, 0.3, 0.35, 0.4], reach: 0.6, backhand: true, around: true,
  },
  cheek: {
    at: 'cheek', elbow: [0.35, -1, 0.35],
    fingers: [0.2, 0.85, -0.5], palm: [-0.9, 0.1, -0.45],
    curl: [0.14, 0.18, 0.24, 0.32], reach: 0.85,
  },
  chin: {
    at: 'chin', elbow: [0.35, -1, 0.3],
    fingers: [-0.55, 0.8, 0.1], palm: [-0.25, -0.1, -1],
    curl: [0.45, 0.95, 1.05, 1.1], reach: 1.15,
  },
  // 開いた手で、口を隠す
  mouth: {
    at: 'mouth', elbow: [0.45, -1, 0.3],
    fingers: [-0.72, 0.62, 0.05], palm: [-0.15, 0, -1],
    curl: [0.12, 0.14, 0.2, 0.28], reach: 1.6, ahead: 0.12, thumb: 0.45,
  },
  // 軽く握った手の、親指の側を口へ
  cough: {
    at: 'mouth', elbow: [0.6, -1, 0.3],
    fingers: [-0.7, 0.7, 0.1], palm: [-0.6, -0.7, -0.25],
    curl: [1.35, 1.45, 1.5, 1.5], joints: [1, 0.6, 0.45], reach: 1.1, thick: 0.25, edge: 0.4, ahead: 0.1, thumb: 0.5,
  },
  // 顔の前で、もう片方の手と指先を合わせる
  tips: {
    at: 'mouth', elbow: [0.8, -1, 0.1],
    fingers: [-0.5, 0.85, 0.1], palm: [-0.85, -0.5, 0],
    curl: [0.1, 0.1, 0.1, 0.12], reach: 'tip', thick: 0.04, ahead: 0.7,
  },
  // 伸ばした人差し指の先を、頬にちょんと当てる
  poke: {
    at: 'cheek', elbow: [0.5, -1, 0.35],
    fingers: [-0.3, 0.85, -0.3], palm: [-0.75, -0.1, -0.6],
    curl: [0.06, 1.15, 1.3, 1.35], joints: [1, 0.6, 0.45], reach: 'index', thick: 0.08, thumb: 0.45,
  },
  // 胸の前で、もう片方の手と打ち合わせる
  clap: {
    at: 'chest', elbow: [0.8, -1, -0.1],
    fingers: [0, 0.8, 0.6], palm: [-1, 0, 0],
    curl: [0.06, 0.06, 0.08, 0.12], reach: 1, thick: 0.2, ahead: 1.3, clap: true,
  },
  // 頬や顎に当てた腕の、肘の下に添える
  support: {
    at: 'belly', elbow: [1, -0.7, 0.1],
    fingers: [-1, 0.1, 0.1], palm: [0, 0.15, -1],
    curl: [0.15, 0.2, 0.25, 0.3], reach: 0.2,
  },
};

// body: 立ち姿に足す角度。頭を手の方へ少し傾けるなど。
// wide: 肘が横へ張り出すポーズ。窓の端に立つ時は、縁で切れないよう、窓の内側の手を使う
const POSES = {
  wave: { right: 'wave', body: { head: [0, 0, 0.05] }, wide: true },
  hip: { left: 'hip', wide: true },
  behind: { left: 'behind', right: 'behind' },
  cheek: { right: 'cheek', body: { neck: [0, 0, 0.03], head: [0.03, 0, 0.06] } },
  mouth: { right: 'mouth', body: { head: [0.02, 0, 0.03] } },
  cough: { right: 'cough', body: { neck: [0.05, 0, 0], head: [0.08, 0, 0] } },
  fingertips: { left: 'tips', right: 'tips', body: { head: [0.03, 0, 0.04] } },
  tilt: { right: 'poke', body: { neck: [0, 0, 0.1], head: [0, 0.04, 0.2] } },
  clap: { left: 'clap', right: 'clap', body: { head: [0.03, 0, 0.03] } },
  think: { right: 'chin', left: 'support', body: { neck: [0.03, 0, 0], head: [0.05, 0.03, 0.05] } },
};

/** 左右を入れ替えたポーズ */
const mirror = ({ left, right, body = {} }) => ({
  left: right,
  right: left,
  body: Object.fromEntries(Object.entries(body).map(([bone, [x, y, z]]) => [bone, [x, -y, -z]])),
});

/** 立つ所（left・center・right）に合わせた、そのポーズの形。左に立つ子の内側は左手、右に立つ子の内側は右手 */
function shapeOf(name, position) {
  const pose = POSES[name];
  if (!pose?.wide || position === 'center') return pose;
  const hand = pose.left ? 'left' : 'right';
  return hand === position ? pose : mirror(pose);
}

const smooth = (t) => t * t * (3 - 2 * t);

/** 拍手の手の開き（0 で打ち合わさる、1 でいちばん開く）。三秒ほど叩いては、少し開いたまま休む */
function clapping(time) {
  const beat = time % 5 - 0.6; // 腕が上がりきる頃に叩き始める
  const strength = smooth(THREE.MathUtils.clamp(Math.min(beat / 0.3, (3 - beat) / 0.4), 0, 1));
  return THREE.MathUtils.lerp(0.35, Math.abs(Math.sin(beat * Math.PI * 3)), strength);
}

/** 立ち姿の角度を付け終えた後（腕を開くのも済んだ後）に作る。usualPose: その子の、ふだんのポーズ */
export function createHands(vrm, usualPose = DOWN) {
  const known = (name) => name === DOWN || Object.hasOwn(POSES, name);
  if (!known(usualPose)) {
    console.warn(`ふだんのポーズ "${usualPose}" はありません`);
    usualPose = DOWN;
  }
  const h = vrm.humanoid;
  const facing = facingSign(vrm);
  const node = (name) => h?.getNormalizedBoneNode(name);

  // VRM 0.x は体が後ろ向きに入っているので、Y 軸で半回転して読み書きする
  const turnV = (v) => v.set(v.x * facing, v.y, v.z * facing);
  const turnQ = (q) => q.set(q.x * facing, q.y, q.z * facing, q.w);

  /** 手首から中指の先まで。先の節には骨の終わりが無いので、一つ手前と同じくらいと見る */
  function tipOf(side) {
    const [a, b, c] = JOINTS.map((joint) => node(`${side}Middle${joint}`)?.position.length() ?? 0);
    return a && b && c ? a + b + c * 1.9 : 0;
  }

  /** 手首から見た、人差し指の先。along: 指の向きへ、aside: 親指の側へ */
  function indexOf(side) {
    const [a, b, c] = JOINTS.map((joint) => node(`${side}Index${joint}`)?.position);
    return a && b && c ? { along: Math.abs(a.x) + b.length() + c.length() * 1.9, aside: Math.abs(a.z) } : null;
  }

  const arms = {};
  for (const side of ['left', 'right']) {
    const bones = { upper: node(`${side}UpperArm`), lower: node(`${side}LowerArm`), hand: node(`${side}Hand`) };
    const knuckle = node(`${side}MiddleProximal`);
    if (!bones.upper || !bones.lower || !bones.hand) continue;
    const fingers = FINGERS.flatMap((finger, i) => JOINTS.map((joint, j) => ({ node: node(`${side}${finger}${joint}`), i, j })))
      .filter((f) => f.node);
    const thumbs = JOINTS_OF_THUMB.map((joint) => node(`${side}Thumb${joint}`)).filter(Boolean);
    const all = [...Object.values(bones), ...fingers.map((f) => f.node), ...thumbs];
    const upperLength = bones.lower.position.length();
    arms[side] = {
      ...bones,
      fingers,
      thumbs,
      all,
      out: side === 'left' ? 1 : -1, // 体の外側は +X か -X か
      lengths: [upperLength, bones.hand.position.length()],
      palmLength: knuckle ? knuckle.position.length() : upperLength * 0.35,
      tipLength: tipOf(side) || upperLength * 0.68,
      index: indexOf(side) ?? { along: upperLength * 0.65, aside: upperLength * 0.08 },
      hanging: all.map((bone) => bone.quaternion.clone()),
      from: all.map((bone) => bone.quaternion.clone()),
      goal: all.map((bone) => bone.quaternion.clone()),
      gesture: null,
      t: 1,
    };
  }

  let pose = DOWN;
  let shape; // いまのポーズの形。腕を下ろしている時は無し
  let places = null; // 触れる所の名前 -> { bone, point }
  let time = 0;
  const body = {}; // 骨の名前 -> いま足している角度

  /** 体の中での、骨の場所と向き */
  function frameOf(bone) {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (let n = bone; n && n !== vrm.scene; n = n.parent) {
      p.applyQuaternion(n.quaternion).add(n.position);
      q.premultiply(n.quaternion);
    }
    return { p: turnV(p), q: turnQ(q) };
  }

  /** 触れる所を、くっついている骨から見た場所で覚える */
  function remember() {
    places = {};
    for (const [name, { bone, point }] of Object.entries(measure(vrm, turnV, frameOf))) {
      const { p, q } = frameOf(node(bone));
      places[name] = { bone, point: point.sub(p).applyQuaternion(q.invert()) };
    }
  }

  function solve(arm, name) {
    const g = HANDS[name];
    const vec = ([x, y, z]) => new THREE.Vector3(x * arm.out, y, z).normalize();
    const shoulder = frameOf(arm.upper);
    const parent = frameOf(arm.upper.parent).q;
    let fingers = vec(g.fingers);
    const palm = vec(g.palm);
    let U;
    let L;

    if (g.at) {
      const place = places[`${g.at}${arm.out > 0 ? 'Left' : 'Right'}`];
      if (!place) return false;
      const anchor = frameOf(node(place.bone));
      const contact = place.point.clone().applyQuaternion(anchor.q).add(anchor.p);
      const open = g.clap ? clapping(time) : 0;
      fingers.applyAxisAngle(new THREE.Vector3(0, 0, 1), -open * 0.25 * arm.out);
      palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
      const thick = arm.palmLength * (g.thick ?? 0.22);
      const thumbward = new THREE.Vector3().crossVectors(palm, fingers).multiplyScalar(arm.out);
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(anchor.q);
      const reach = { tip: arm.tipLength, index: arm.index.along }[g.reach] ?? arm.palmLength * g.reach;
      const edge = g.reach === 'index' ? arm.index.aside : arm.palmLength * (g.edge ?? 0);
      const wrist = contact.addScaledVector(fingers, -reach)
        .addScaledVector(palm, g.backhand ? thick : -thick)
        .addScaledVector(thumbward, -edge)
        .addScaledVector(front, arm.palmLength * (g.ahead ?? 0));
      wrist.x += open * arm.palmLength * 0.75 * arm.out;
      [U, L] = bend(shoulder.p, wrist, arm.lengths, vec(g.elbow));
    } else {
      U = vec(g.upper);
      L = vec(g.lower);
      if (g.swing) {
        // 三度ほど振っては、少し休む
        const beat = time % 4.6;
        const strength = smooth(THREE.MathUtils.clamp(Math.min(beat / 0.4, (3 - beat) / 0.6), 0, 1));
        const angle = Math.sin(beat * Math.PI * 2 * 1.15) * strength;
        const axis = new THREE.Vector3(0, 0, 1);
        L.applyAxisAngle(axis, angle * 0.16);
        fingers.applyAxisAngle(axis, angle * 0.34);
      }
    }

    // 腕を横に伸ばした時の向き。肘は前へ曲がるので、曲げの軸は上下
    const along = new THREE.Vector3(arm.out, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3().crossVectors(U, L).multiplyScalar(-arm.out).normalize();
    const upperQ = between(along, up, U, n);
    const lowerQ = between(along, up, L, n);
    const handQ = between(along, up, fingers, palm.clone().negate());

    // 手首だけをひねると袖口がねじれる。ひねりの半分は前腕に持たせる
    const twist = lowerQ.clone().invert().multiply(handQ);
    const angle = 2 * Math.atan2(twist.x * arm.out, twist.w);
    const half = THREE.MathUtils.clamp(THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI, -2, 2) * 0.55;
    lowerQ.multiply(new THREE.Quaternion().setFromAxisAngle(along, half));

    arm.goal[0].copy(turnQ(parent.invert().multiply(upperQ)));
    arm.goal[1].copy(turnQ(upperQ.clone().invert().multiply(lowerQ)));
    arm.goal[2].copy(turnQ(lowerQ.clone().invert().multiply(handQ)));
    arm.fingers.forEach((f, k) => {
      const curl = g.curl[f.i] * (g.joints?.[f.j] ?? 1);
      arm.goal[3 + k].copy(turnQ(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -curl * arm.out)));
    });
    arm.thumbs.forEach((_, k) => {
      const i = 3 + arm.fingers.length + k;
      arm.goal[i].copy(arm.hanging[i]);
      if (g.thumb) arm.goal[i].premultiply(turnQ(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.thumb * arm.out)));
    });
    return true;
  }

  return {
    get pose() { return pose; },

    /** 触れる所を先に量っておく。場面の途中で量ると、動きが一瞬止まる */
    prepare() {
      if (!places) remember();
    },

    /** position: 立つ所。instant: true なら、動かさずにその姿勢にする */
    set(name, position = 'center', instant = false) {
      if (name && name !== USUAL && !known(name)) console.warn(`ポーズ "${name}" はありません`);
      const next = name !== USUAL && known(name) ? name : usualPose;
      if (next !== DOWN && !places) remember();
      const wanted = shapeOf(next, position);
      if (next !== pose || wanted?.left !== shape?.left || wanted?.right !== shape?.right) {
        pose = next;
        shape = wanted;
        time = 0;
        for (const [side, arm] of Object.entries(arms)) {
          const gesture = shape?.[side] ?? null;
          if (gesture === arm.gesture) continue;
          arm.around = Boolean(HANDS[gesture]?.around || HANDS[arm.gesture]?.around);
          arm.gesture = gesture;
          arm.t = 0;
          arm.all.forEach((bone, i) => arm.from[i].copy(bone.quaternion));
        }
      }
      if (!instant) return;
      for (const arm of Object.values(arms)) arm.t = 1;
      for (const name of ['neck', 'head']) body[name] = [...(shape?.body?.[name] ?? [0, 0, 0])];
      this.update(0);
    },

    /** 立ち姿に足す角度を進める。体を動かす前に呼ぶ */
    lean(dt) {
      for (const name of ['neck', 'head']) {
        const goal = shape?.body?.[name] ?? [0, 0, 0];
        const now = body[name] ??= [0, 0, 0];
        for (let i = 0; i < 3; i++) now[i] += (goal[i] - now[i]) * (1 - Math.exp(-4 * dt));
      }
      return body;
    },

    /** 腕を動かす。体と頭を動かした後に呼ぶ */
    update(dt) {
      time += dt;
      for (const arm of Object.values(arms)) {
        if (!arm.gesture && arm.t >= 1 && arm.still) continue;
        arm.t = Math.min(1, arm.t + dt / MOVE_SECONDS);
        const solved = arm.gesture && solve(arm, arm.gesture);
        const goal = solved ? arm.goal : arm.hanging;
        const w = smooth(arm.t);
        arm.all.forEach((bone, i) => bone.quaternion.slerpQuaternions(arm.from[i], goal[i], w));
        if (arm.around && arm.t < 1) {
          const open = turnQ(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(w * Math.PI) * AROUND * arm.out));
          arm.upper.quaternion.premultiply(open);
        }
        arm.still = !arm.gesture && arm.t >= 1;
      }
    },
  };
}

/** 肩と手首の場所から、上腕と前腕の向きを決める。届かない時は、届く所まで伸ばす */
function bend(shoulder, wrist, [a, b], elbow) {
  const line = wrist.clone().sub(shoulder);
  const far = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 0.01, (a + b) * 0.995);
  line.normalize();
  const side = elbow.clone().addScaledVector(line, -elbow.dot(line)).normalize();
  const cos = THREE.MathUtils.clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1);
  const U = line.clone().multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos));
  const L = line.multiplyScalar(far).addScaledVector(U, -a).normalize();
  return [U, L];
}

/** 向き x0・y0 を、向き x1・y1 に合わせる回転 */
function between(x0, y0, x1, y1) {
  const basis = (x, y) => {
    const z = new THREE.Vector3().crossVectors(x, y).normalize();
    return new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z);
  };
  return new THREE.Quaternion().setFromRotationMatrix(basis(x1, y1).multiply(basis(x0, y0).transpose()));
}

// ===== 触れる所を量る =====

/** いまの姿勢で、腰の横・腰の後ろ・お腹・胸・頬・顎・口の表面を探す */
function measure(vrm, turnV, frameOf) {
  const h = vrm.humanoid;
  h.update();
  vrm.scene.updateWorldMatrix(true, false);
  vrm.scene.updateMatrixWorld(true); // updateWorldMatrix だけだと、向きを変えた直後の服や肌の点がずれる
  const { torso, face } = surfaces(vrm, turnV);
  const at = (name) => {
    const bone = h.getNormalizedBoneNode(name);
    return bone && frameOf(bone).p;
  };
  const places = {};
  const hips = at('hips');
  const spine = at('spine');
  const neck = at('neck') ?? at('head');
  const head = at('head');
  if (!hips || !spine || !head) return places;
  const tall = neck.y - hips.y; // 胴の長さ。小さい子にも合うよう、寸法はこれの何割かで決める

  const put = (name, bone, faces, from, to) => {
    const point = hit(faces, from, to);
    if (point) places[name] = { bone, point };
  };
  for (const [side, out] of [['Left', 1], ['Right', -1]]) {
    const v = (x, y, z) => new THREE.Vector3(hips.x + x * out, y, z);
    const waist = hips.y + tall * 0.2;
    put(`hip${side}`, 'hips', torso, v(1, waist, hips.z + tall * 0.02), v(0, waist, hips.z + tall * 0.02));
    const low = hips.y + tall * 0.1;
    put(`back${side}`, 'hips', torso, v(tall * 0.08, low, -1), v(tall * 0.08, low, hips.z));
    const mid = hips.y + tall * 0.42;
    put(`belly${side}`, 'spine', torso, v(tall * -0.1, mid, 1), v(tall * -0.1, mid, spine.z));
  }

  const chest = ['upperChest', 'chest', 'spine'].find(at);
  for (const side of ['Left', 'Right']) {
    const y = hips.y + tall * 0.7;
    // 真ん中は面の継ぎ目で、すり抜けることがある。わずかに横を量って、真ん中へ戻す
    const beside = hips.x + tall * 0.02;
    put(`chest${side}`, chest, torso, new THREE.Vector3(beside, y, 1), new THREE.Vector3(beside, y, spine.z));
    places[`chest${side}`] ??= { bone: chest, point: new THREE.Vector3(hips.x, y, spine.z + tall * 0.3) };
    places[`chest${side}`].point.setX(hips.x);
  }

  const chin = findChin(face, head);
  if (chin) {
    const size = chin.z - head.z; // 首の付け根から顎先までの奥行き
    for (const [side, out] of [['Left', 1], ['Right', -1]]) {
      places[`chin${side}`] = { bone: 'head', point: chin.clone().add(new THREE.Vector3(size * 0.12 * out, -size * 0.04, 0)) };
      const y = chin.y + size * 0.26;
      const middle = new THREE.Vector3(head.x, y, head.z + size * 0.35);
      put(`cheek${side}`, 'head', face, new THREE.Vector3(head.x + out, y, middle.z + 0.55), middle);
      const lips = mouthHeight(vrm, turnV) ?? chin.y + size * 0.2;
      put(`mouth${side}`, 'head', face, new THREE.Vector3(head.x, lips, 1), new THREE.Vector3(head.x, lips, head.z));
    }
  }
  return places;
}

/** 口の高さ。「あ」の口にした時に動く所の、真ん中 */
function mouthHeight(vrm, turnV) {
  const toBody = vrm.scene.matrixWorld.clone().invert();
  const move = new THREE.Vector3();
  let [sum, total] = [0, 0];
  for (const { primitives, index } of vrm.expressionManager?.getExpression('aa')?.binds ?? []) {
    for (const mesh of primitives ?? []) {
      const morph = mesh.geometry.morphAttributes.position?.[index];
      if (!morph) continue;
      for (let i = 0; i < morph.count; i++) {
        const weight = move.fromBufferAttribute(morph, i).lengthSq();
        if (weight < 1e-8) continue;
        sum += weight * turnV(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(toBody)).y;
        total += weight;
      }
    }
  }
  return total ? sum / total : null;
}

/** 顔の正面を上から下へなぞり、奥へ引っ込む手前を顎とみなす */
function findChin(face, head) {
  let deepest = -Infinity;
  let chin = null;
  for (let y = head.y + 0.16; y > head.y - 0.12; y -= 0.004) {
    const point = hit(face, new THREE.Vector3(head.x, y, 1), new THREE.Vector3(head.x, y, head.z));
    if (!point) { if (chin) break; continue; }
    deepest = Math.max(deepest, point.z - head.z);
    if (point.z - head.z < deepest * 0.72) break;
    chin = point;
  }
  return chin;
}

/** 胴まわり（スカートや裾も）と顔の面を、体から見た座標で集める。翼・髪・袖は入れない */
function surfaces(vrm, turnV) {
  const raw = (name) => vrm.humanoid.getRawBoneNode(name);
  const spine = raw('spine');
  const trunk = new Set(['spine', 'chest', 'upperChest'].map(raw).filter(Boolean));
  (function walk(bone) {
    if (!bone || bone === spine) return;
    trunk.add(bone);
    bone.children.forEach(walk);
  })(raw('hips'));
  // 胸の前の服は、胸だけを揺らす骨に付いていることが多い
  for (const bone of [...trunk]) {
    for (const child of bone.children) if (/bust|breast/i.test(child.name)) child.traverse((b) => trunk.add(b));
  }

  // 顔は、表情で動く部品。見つからなければ頭の骨に付いた面
  const faceMeshes = new Set();
  for (const name of ['blink', 'aa']) {
    for (const bind of vrm.expressionManager?.getExpression(name)?.binds ?? []) {
      for (const mesh of bind.primitives ?? []) faceMeshes.add(mesh);
    }
  }
  const headBone = raw('head');
  const toBody = vrm.scene.matrixWorld.clone().invert();

  const torso = [];
  const face = [];
  vrm.scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !mesh.geometry.index) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const { index } = mesh.geometry;
    const isFace = faceMeshes.has(mesh);
    const seen = new Map();
    const place = (i) => {
      if (seen.has(i)) return seen.get(i);
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      const bone = mesh.skeleton.bones[skinIndex.getComponent(i, best)];
      const list = trunk.has(bone) ? torso : (isFace || (!faceMeshes.size && bone === headBone)) ? face : null;
      const made = list && {
        list,
        p: turnV(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(toBody)),
      };
      seen.set(i, made);
      return made;
    };
    for (let i = 0; i < index.count; i += 3) {
      const a = place(index.getX(i));
      const b = a && place(index.getX(i + 1));
      const c = b && place(index.getX(i + 2));
      if (c && a.list === b.list && b.list === c.list) a.list.push([a.p, b.p, c.p]);
    }
  });
  return { torso, face };
}

/** from から to へ向かって、最初に当たる面の上の点 */
function hit(faces, from, to) {
  const ray = new THREE.Ray(from, to.clone().sub(from).normalize());
  const limit = from.distanceTo(to);
  const point = new THREE.Vector3();
  let best = null;
  let near = limit;
  for (const [a, b, c] of faces) {
    if (!ray.intersectTriangle(a, b, c, false, point)) continue;
    const far = point.distanceTo(from);
    if (far < near) { near = far; best = point.clone(); }
  }
  return best;
}
