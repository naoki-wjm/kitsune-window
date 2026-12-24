/**
 * 下ろした手が、広がったスカートや裾に埋もれないようにする
 *
 * 手や指が布の内側に入っている子だけ、当たらなくなるまで腕を少しずつ開く。
 * 布とみなすのは、腰から下の骨（脚・スカート・裾）に付いている面。翼や髪は見ない。
 */

import * as THREE from 'three';

const STEP = 0.03; // 一度に開く角度（ラジアン）
const MAX_OPEN = 0.75;
const GAP = 0.012; // 布とのすき間（m）

// 骨の位置から手袋や袖の表面までの、おおよその厚み（m）
const PARTS = {
  LowerArm: 0, // 肘。当たりは見ない（手首との中間を下で足す）
  Hand: 0.03,
  ThumbDistal: 0.012,
  IndexProximal: 0.015, IndexDistal: 0.012,
  MiddleProximal: 0.015, MiddleDistal: 0.012,
  RingProximal: 0.015, RingDistal: 0.012,
  LittleProximal: 0.015, LittleDistal: 0.012,
};

/** 揺れものが落ち着いた後に呼ぶ。開いた角度（ラジアン）を左右で返す */
export function clearArms(vrm) {
  const h = vrm.humanoid;
  const opened = { left: 0, right: 0 };
  const hips = h?.getRawBoneNode('hips');
  if (!hips) return opened;

  h.update();
  vrm.scene.updateWorldMatrix(true, true);
  const cloth = clothTriangles(vrm, hips, h.getRawBoneNode('spine'));
  const middle = hips.getWorldPosition(new THREE.Vector3()).x;

  for (const side of ['left', 'right']) {
    const arm = h.getNormalizedBoneNode(`${side}UpperArm`);
    const hand = h.getRawBoneNode(`${side}Hand`);
    if (!arm || !hand) continue;
    const out = Math.sign(hand.getWorldPosition(new THREE.Vector3()).x - middle);
    const faces = cloth.filter((t) => Math.max(t[0] * out, t[3] * out, t[6] * out) > middle * out);

    // 骨が布の内側にある時だけ直す。触れている程度の子の立ち姿は変えない
    if (depth(h, side, out, faces, false) <= 0) continue;
    const down = Math.sign(arm.rotation.z);
    while (opened[side] < MAX_OPEN && depth(h, side, out, faces, true) > 0) {
      arm.rotation.z -= down * STEP;
      opened[side] += STEP;
      h.update();
      vrm.scene.updateWorldMatrix(true, true);
    }
  }
  return opened;
}

/** 腰から下の骨に付いている面を、いまの姿勢での座標で集める */
function clothTriangles(vrm, hips, spine) {
  const lower = new Set();
  (function walk(node) {
    if (node === spine) return;
    lower.add(node);
    node.children.forEach(walk);
  })(hips);

  const triangles = [];
  const v = new THREE.Vector3();
  vrm.scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !mesh.geometry.index) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const { index } = mesh.geometry;
    const places = new Map(); // 点の番号 -> 座標（布でなければ null）

    const place = (i) => {
      if (places.has(i)) return places.get(i);
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      const bone = mesh.skeleton.bones[skinIndex.getComponent(i, best)];
      let p = null;
      if (lower.has(bone)) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        p = [v.x, v.y, v.z];
      }
      places.set(i, p);
      return p;
    };

    for (let i = 0; i < index.count; i += 3) {
      const a = place(index.getX(i));
      const b = a && place(index.getX(i + 1));
      const c = b && place(index.getX(i + 2));
      if (c) triangles.push([...a, ...b, ...c]);
    }
  });
  return triangles;
}

/** 手や指が布にどれだけ入り込んでいるか（m）。正なら埋もれている */
function depth(humanoid, side, out, faces, withThickness) {
  const points = [];
  const at = {};
  for (const [part, radius] of Object.entries(PARTS)) {
    const bone = humanoid.getRawBoneNode(side + part);
    if (!bone) continue;
    at[part] = bone.getWorldPosition(new THREE.Vector3());
    if (radius) points.push([at[part], radius]);
  }
  if (at.LowerArm && at.Hand) points.push([at.LowerArm.clone().lerp(at.Hand, 0.6), 0.035]);

  let worst = -Infinity;
  for (const [p, radius] of points) {
    const surface = surfaceAt(faces, p.y, p.z, out);
    if (surface !== -Infinity) worst = Math.max(worst, surface - p.x * out + (withThickness ? radius + GAP : 0));
  }
  return worst;
}

/** 高さ y・奥行き z の所で、体の横へいちばん張り出している布の位置 */
function surfaceAt(faces, y, z, out) {
  let far = -Infinity;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of faces) {
    const area = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
    if (!area) continue;
    const u = ((y - ay) * (cz - az) - (cy - ay) * (z - az)) / area;
    if (u < 0 || u > 1) continue;
    const w = ((by - ay) * (z - az) - (y - ay) * (bz - az)) / area;
    if (w < 0 || u + w > 1) continue;
    far = Math.max(far, (ax + (bx - ax) * u + (cx - ax) * w) * out);
  }
  return far;
}
