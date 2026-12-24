/**
 * VRM の揺れもの（髪・服）
 *
 * 暴れる原因は二つ。どちらも「一瞬で大きく動いた」と計算が受け取ることで起きる。
 *   - Tポーズの時の毛先を覚えたまま、腕を下ろしたり立ち位置へ移したりする
 *   - 読み込みや、別のタブから戻った直後に、時間が一気に進む
 * そこで、立ち位置と姿勢が決まってから基準を取り直し、見えないうちに落ち着かせる。
 * 時間は 1/60 秒ずつ刻み、溜まりすぎた分は捨てる。
 */

const STEP = 1 / 60;
const MAX_STEPS = 4;
const SETTLE_STEPS = 120; // 2秒ぶん

// VRoid の服には抵抗 0 のものがあり、いつまでも揺れ続けるので下限を設ける
const MIN_DRAG = 0.2;

export function setupSprings(vrm) {
  const manager = vrm.springBoneManager;
  if (!manager) return;

  for (const joint of manager.joints) {
    // VRoid は体の根元を揺れの基準にしていて、体ごと向きを変えても揺れない。
    // 立ち位置へ移した後は settleSprings で取り直すので、基準を外して世界に対して揺らす
    joint.center = null;
    joint.settings.dragForce = Math.max(joint.settings.dragForce, MIN_DRAG);
  }

  const update = manager.update.bind(manager);
  let rest = 0;
  manager.update = (delta) => {
    rest = Math.min(rest + delta, STEP * MAX_STEPS);
    // 端数の誤差で一歩ぶん遅れないよう、わずかに甘く見る
    while (rest >= STEP - 1e-4) {
      update(STEP);
      rest = Math.max(rest - STEP, 0);
    }
  };
}

/** 立ち位置と姿勢が決まった後、画面に出す前に呼ぶ */
export function settleSprings(vrm) {
  const manager = vrm.springBoneManager;
  if (!manager) return;
  vrm.humanoid?.update(); // 姿勢を実際の骨へ写す
  vrm.scene.updateWorldMatrix(true, true);
  manager.reset();
  for (let i = 0; i < SETTLE_STEPS; i++) manager.update(STEP);
}
