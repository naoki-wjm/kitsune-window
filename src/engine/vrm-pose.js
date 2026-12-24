/**
 * VRM の立ち姿
 *
 * 角度は VRM 1.0 の向き（正面が +Z、キャラの左が +X）で書く。
 * VRM 0.x は正面が逆なので、適用時に X と Z の符号を返す。
 * world.json のキャラ定義で "pose" に名前か、上書きしたい骨だけの表を書ける:
 *   "pose": "relaxed"
 *   "pose": { "base": "contrapposto", "leftUpperArm": [0, 0, -1.1] }
 */

// 腕を下ろして肘と指をゆるめる。どの姿勢にも共通
const ARMS = {
  leftShoulder: [0, 0, -0.04],
  rightShoulder: [0, 0, 0.04],
  leftUpperArm: [-0.02, 0, -1.34],
  rightUpperArm: [-0.02, 0, 1.34],
  leftLowerArm: [0, -0.28, -0.04],
  rightLowerArm: [0, 0.28, 0.04],
  leftHand: [0, 0, -0.06],
  rightHand: [0, 0, 0.06],
};

// 指は小指へ向かうほど深く曲がる
for (const [i, finger] of ['Index', 'Middle', 'Ring', 'Little'].entries()) {
  const curl = 0.2 + i * 0.07;
  for (const joint of ['Proximal', 'Intermediate', 'Distal']) {
    ARMS[`left${finger}${joint}`] = [0, 0, -curl];
    ARMS[`right${finger}${joint}`] = [0, 0, curl];
  }
}

const POSES = {
  // まっすぐ、楽に立つ
  relaxed: {
    ...ARMS,
    leftUpperLeg: [0, 0.1, 0.015],
    rightUpperLeg: [0, -0.1, -0.015],
  },
  // 左足に重心をのせ、右ひざをゆるめる
  contrapposto: {
    ...ARMS,
    hipsShift: 0.024,
    hips: [0, -0.04, 0.045],
    spine: [0.01, 0.02, -0.03],
    chest: [0, 0.02, -0.02],
    neck: [0, 0, 0.02],
    head: [0.02, 0, 0.025],
    leftUpperLeg: [0, 0.12, -0.075],
    rightUpperLeg: [-0.12, -0.16, -0.085],
    rightLowerLeg: [0.2, 0, 0],
    rightFoot: [-0.08, 0, 0.04],
    leftFoot: [0, 0, 0.03],
    leftUpperArm: [-0.02, 0, -1.33],
    rightUpperArm: [0.05, 0, 1.36],
    rightLowerArm: [0, 0.36, 0.04],
  },
};

const DEFAULT_POSE = 'contrapposto';

/** 立ち姿をとらせる。以後の動きの起点になる角度の表を返す */
export function applyPose(vrm, pose = DEFAULT_POSE) {
  const table = typeof pose === 'string'
    ? POSES[pose] || POSES[DEFAULT_POSE]
    : { ...(POSES[pose.base] || POSES[DEFAULT_POSE]), ...pose };
  const sign = facingSign(vrm);
  const rest = {};

  for (const [name, value] of Object.entries(table)) {
    if (!Array.isArray(value)) continue;
    const bone = vrm.humanoid?.getNormalizedBoneNode(name);
    if (!bone) continue; // 指やつま先の骨が無い子もいる
    bone.rotation.set(value[0] * sign, value[1], value[2] * sign);
    rest[name] = bone.rotation.clone();
  }

  const hips = vrm.humanoid?.getNormalizedBoneNode('hips');
  if (hips && table.hipsShift) hips.position.x += table.hipsShift * sign;
  return rest;
}

/** 正面の向き。VRM 1.0 は 1、VRM 0.x は -1 */
export function facingSign(vrm) {
  return vrm.meta?.metaVersion === '0' ? -1 : 1;
}
