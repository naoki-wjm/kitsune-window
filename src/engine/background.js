/**
 * 窓の中の背景 — 時間帯の空と、ワールドの背景画像
 *
 * world.json の background: { image, color, mode }。mode が indoor なら画像の透ける所から空が見え、
 * それ以外は画像の上に時間帯の色を薄く重ねる。
 */

const BG_GRADIENTS = {
  deep_night: 'linear-gradient(180deg, #050510 0%, #0a0a1a 30%, #0f1528 60%, #111830 100%)',
  morning:    'linear-gradient(180deg, #2a2050 0%, #5a4080 25%, #b08098 55%, #e0b0a0 80%, #f0d0c0 100%)',
  noon:       'linear-gradient(180deg, #4080c0 0%, #60a0d8 30%, #90c8e8 60%, #c8e4f4 100%)',
  afternoon:  'linear-gradient(180deg, #5090c8 0%, #70a8d0 30%, #90c0d8 55%, #d0dcc0 85%, #e8e0c8 100%)',
  evening:    'linear-gradient(180deg, #1a1040 0%, #502858 25%, #a04050 55%, #d87040 80%, #e8a050 100%)',
  night:      'linear-gradient(180deg, #0a0a20 0%, #101838 30%, #182850 60%, #1e3468 100%)',
};

const BG_GRADIENTS_OVERLAY = {
  deep_night: 'linear-gradient(180deg, rgba(5,5,16,0.85) 0%, rgba(10,10,26,0.8) 30%, rgba(15,21,40,0.75) 60%, rgba(17,24,48,0.7) 100%)',
  morning:    'linear-gradient(180deg, rgba(42,32,80,0.6) 0%, rgba(90,64,128,0.5) 25%, rgba(176,128,152,0.4) 55%, rgba(224,176,160,0.3) 80%, rgba(240,208,192,0.25) 100%)',
  noon:       'linear-gradient(180deg, rgba(64,128,192,0.3) 0%, rgba(96,160,216,0.25) 30%, rgba(144,200,232,0.2) 60%, rgba(200,228,244,0.15) 100%)',
  afternoon:  'linear-gradient(180deg, rgba(80,144,200,0.45) 0%, rgba(112,168,208,0.4) 30%, rgba(144,192,216,0.35) 55%, rgba(208,220,192,0.3) 85%, rgba(232,224,200,0.25) 100%)',
  evening:    'linear-gradient(180deg, rgba(26,16,64,0.7) 0%, rgba(80,40,88,0.6) 25%, rgba(160,64,80,0.5) 55%, rgba(216,112,64,0.4) 80%, rgba(232,160,80,0.35) 100%)',
  night:      'linear-gradient(180deg, rgba(10,10,32,0.8) 0%, rgba(16,24,56,0.75) 30%, rgba(24,40,80,0.7) 60%, rgba(30,52,104,0.65) 100%)',
};

export function paintBackground(el, config, places, timeSlot) {
  const image = config?.image ? places.world(config.image) : null;
  const color = config?.color || null;
  const sky = BG_GRADIENTS[timeSlot] || BG_GRADIENTS.night;

  if (image && config.mode === 'indoor') {
    // 屋内モード: 室内画像の透明部分から時間帯グラデーション（空）が透ける
    el.style.background = `url("${image}") center/cover no-repeat, ${sky}`;
  } else if (image) {
    // 野外モード: 背景画像の上に半透明グラデーション
    const overlay = BG_GRADIENTS_OVERLAY[timeSlot] || BG_GRADIENTS_OVERLAY.night;
    el.style.background = `${overlay}, url("${image}") center/cover no-repeat`;
    if (color) el.style.backgroundColor = color;
  } else {
    el.style.background = color || sky;
  }
}
