/**
 * VRM の登場・退場フェード
 *
 * 材質の transparent / opacity には触らない。触ると目や髪の重ね順が壊れ、瞳が消える。
 * フェード中のキャラだけを別の画布に普通に描き、できあがった一枚絵を薄く重ねる。
 */

import * as THREE from 'three';

const FADE_DURATION = 1500; // ms
const KEEP_TARGET = 5000; // ms。フェードが無くなってから、別の画布を片づけるまで

export function createFader() {
  const levels = new Map(); // フェード中の vrm -> 濃さ（0〜1）。1 になったら外す
  const tokens = new Map(); // 後から始まったフェードを優先するための札
  const size = new THREE.Vector2();
  let target = null;
  let usedAt = 0;

  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, level: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D map;
      uniform float level;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(map, vUv);
        if (c.a <= 0.0) discard;
        gl_FragColor = vec4(c.rgb / c.a, 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb, 1.0) * c.a * level;
      }`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);

  function set(vrm, level) {
    tokens.delete(vrm);
    if (level >= 1) levels.delete(vrm);
    else levels.set(vrm, level);
  }

  return {
    set,

    fade(vrm, from, to) {
      const token = {};
      set(vrm, from);
      tokens.set(vrm, token);
      return new Promise((resolve) => {
        const start = performance.now();
        const tick = () => {
          if (tokens.get(vrm) !== token) { resolve(); return; }
          const t = Math.min((performance.now() - start) / FADE_DURATION, 1);
          const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
          if (t < 1) {
            levels.set(vrm, from + (to - from) * eased);
            requestAnimationFrame(tick);
          } else {
            set(vrm, to);
            resolve();
          }
        };
        requestAnimationFrame(tick);
      });
    },

    render(renderer, scene, camera) {
      const fading = [...levels.keys()].filter((vrm) => vrm.scene.parent === scene);
      if (!fading.length) {
        if (target && performance.now() - usedAt > KEEP_TARGET) {
          target.dispose();
          target = null;
        }
        renderer.render(scene, camera);
        return;
      }

      usedAt = performance.now();
      renderer.getDrawingBufferSize(size);
      if (!target) {
        target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
        material.uniforms.map.value = target.texture;
      } else if (target.width !== size.x || target.height !== size.y) {
        target.setSize(size.x, size.y);
      }

      // まず、フェードしていないキャラを普通に描く
      const shown = scene.children.filter((obj) => obj.visible && !obj.isLight);
      for (const vrm of fading) vrm.scene.visible = false;
      renderer.render(scene, camera);

      // フェード中のキャラを一人ずつ、一枚絵にしてから重ねる
      const autoClear = renderer.autoClear;
      for (const vrm of fading) {
        for (const obj of shown) obj.visible = obj === vrm.scene;
        renderer.setRenderTarget(target);
        renderer.autoClear = true;
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.autoClear = false;
        material.uniforms.level.value = levels.get(vrm);
        renderer.render(quadScene, camera);
      }
      renderer.autoClear = autoClear;
      for (const obj of shown) obj.visible = true;
    },

    /** 途中のフェードはその場で終わらせ、描画メモリを返す */
    dispose() {
      tokens.clear();
      levels.clear();
      target?.dispose();
      target = null;
      quad.geometry.dispose();
      material.dispose();
    },
  };
}
