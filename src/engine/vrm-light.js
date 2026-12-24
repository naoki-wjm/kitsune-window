/**
 * VRM の光と輪郭線
 *
 * world.json に書ける:
 *   "light": "clear" | "soft"
 *   "outline": 0.7    （輪郭線の最低の太さ。画面上の px。0 ならモデルのまま）
 */

import * as THREE from 'three';

// three.js の光は PI で「材質の色がそのまま出る明るさ」になる
const LIGHTS = {
  // VRoid Studio の見え方に近い、素直な明るさ
  clear: { key: Math.PI * 0.95, keyColor: 0xffffff, fill: Math.PI * 0.08, from: [-1, 1.6, -3] },
  // 影をやわらげ、ほんのり温かく
  soft: { key: Math.PI * 0.72, keyColor: 0xfff4ea, fill: Math.PI * 0.3, from: [-0.6, 1.2, -3] },
};
const DEFAULT_LIGHT = 'clear';
const DEFAULT_OUTLINE = 0.7;
const MAX_THICKEN = 6; // 遠くの小さな窓で、線ばかりにならないための歯止め

export function addLights(scene, name) {
  const def = LIGHTS[name] || LIGHTS[DEFAULT_LIGHT];
  const key = new THREE.DirectionalLight(def.keyColor, def.key);
  key.position.set(...def.from);
  scene.add(key, new THREE.AmbientLight(0xffffff, def.fill));
}

const brightness = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

/**
 * 影のほうが地の色より明るい材質を直す。
 * VRoid で服の色だけを変えると、影の色が初期値（薄紫など）のまま残り、ふちが白く光って見える。
 * その時だけ、影の色に地の色を掛ける。影の色まで決めてある材質には触らない。
 */
export function fixBrightShades(vrm) {
  vrm.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    for (const mat of [obj.material].flat()) {
      if (!mat.isMToonMaterial || !mat.shadeColorFactor) continue;
      if (brightness(mat.shadeColorFactor) > brightness(mat.color)) mat.shadeColorFactor.multiply(mat.color);
    }
  });
}

/**
 * 輪郭線の太さを画面に合わせる。
 * VRoid の線は 1mm に満たず、全身を映すと画素より細くなって途切れる。
 * 足りない時だけ、画面上で minPx になるまで太らせる。
 */
export function fitOutlines(vrm, camera, viewHeight, minPx = DEFAULT_OUTLINE) {
  if (!viewHeight) return;
  const distance = Math.abs(camera.position.z);
  const metersPerPx = (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / viewHeight;
  vrm.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    for (const mat of [obj.material].flat()) {
      if (!mat.isMToonMaterial || mat.outlineWidthMode !== 'worldCoordinates') continue;
      mat.userData.outlineWidth ??= mat.outlineWidthFactor;
      const own = mat.userData.outlineWidth;
      if (own > 0) mat.outlineWidthFactor = Math.max(own, Math.min(metersPerPx * minPx, own * MAX_THICKEN));
    }
  });
}
