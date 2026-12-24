/**
 * ステージ振り分け — world.json の type に応じて適切なステージを生成
 *
 * 共通インターフェース:
 *   slots, setCharacter(), setExpression(), setBase(), setLipSync(),
 *   getModel(), onFrame(), clear(), destroy()
 *
 * destroy() は、描画・リスナー・タイマー・描画メモリを全部返す。読み込みの途中で呼んでもよい。
 * signal が止まった後は、舞台を立てずに null を返す。
 *
 * 各ステージには、素材の住所を完成させた設定を渡す（places.js）
 */

export async function createStage(containerEl, worldConfig, places, signal) {
  const type = worldConfig?.type || 'live2d';
  if (type === 'live2d') await loadCubismCore();
  const resolved = await places.characters(worldConfig);

  switch (type) {
    case 'live2d': {
      const { createLive2DStage } = await import('./stage-live2d.js');
      if (signal?.aborted) return null;
      return createLive2DStage(containerEl, resolved);
    }
    case 'vrm': {
      const { createVRMStage } = await import('./stage-vrm.js');
      if (signal?.aborted) return null;
      return createVRMStage(containerEl, resolved);
    }
    case 'png': {
      const { createPNGStage } = await import('./stage-png.js');
      if (signal?.aborted) return null;
      return createPNGStage(containerEl, resolved);
    }
    default:
      throw new Error(`Unknown stage type: ${type}`);
  }
}

let cubismCore = null;

/** Live2D の心臓部。配布元から読む決まりなので、使う時に一度だけ取りに行く */
function loadCubismCore() {
  if (window.Live2DCubismCore) return Promise.resolve();
  cubismCore ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js';
    script.onload = resolve;
    script.onerror = () => {
      cubismCore = null; // 次に呼ばれた時に読み直す
      reject(new Error('Cubism Core の読み込みに失敗しました'));
    };
    document.head.appendChild(script);
  });
  return cubismCore;
}
