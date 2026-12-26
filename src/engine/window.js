/**
 * 窓 — 設定と台本を渡すと、窓が一つ立つ
 *
 *   const kitsune = createWindow(el, { config, talks, places, timeSlot, talkId });
 *   await kitsune.ready;   // 舞台が立ち、台本を流し始めた（その前に閉じた時も、ここは終わる）
 *   kitsune.retell(talks); // 台本を差し替えて、いまの場面をやめ、すぐに流す
 *   kitsune.destroy();     // 閉じて、全部片づける。読み込みの途中でもよい
 *
 * config: world.json の中身。talks: 変換済みの台本の一覧（舞台が立ってから取りに行くなら、一覧を返す関数）。
 * places: 素材の場所を答える係（places.js）。timeSlot と talkId は、空の時間帯とトークを固定したい時だけ。
 * once: true なら、一つ流し終えたら次を流さずに待つ（retell で次を渡す）。
 * config.onlyCast: true なら、場面が替わる時、次の場面に出番の無い子は帰る（無ければ、立ったまま残る）。
 * onScene: 出番の子の支度が済み、場面が始まる時に呼ぶ（渡すのは、用意できなかった子の一覧）。onTrouble: 素材が読めないなどで場面を流せなかった時に呼ぶ。
 * config.standFirst: true なら、窓が開いた時に、最初のセリフまでに出てくる子がもう立っている（無ければ、開いてから一人ずつ出てくる）。
 * config.newestOnTop: true なら、吹き出しが隣と重なった時、あとから喋った方が手前に来る（無ければ、左・中・右の順で右が手前）。
 *
 * 大きさは画面いっぱい。頁の一部に置く時は、el の CSS で --kitsune-view-width / --kitsune-view-height を決める。
 */

import './window.css';
import { createStage } from './stage.js';
import { createBubbleManager } from './bubble.js';
import { createScenarioPlayer } from './scenario.js';
import { selectTalk, nextTalkInterval } from './trigger.js';
import { getSkySlot } from './sky.js';
import { closeWindow } from './waiting.js';
import { paintBackground } from './background.js';
import { readFrame } from './frame.js';

export function createWindow(containerEl, { config, talks, places, timeSlot, talkId, once, onScene, onTrouble }) {
  const closing = new AbortController();
  const { signal } = closing;
  let stage, bubbles, player, paintTimer, nextTimer;
  let list = talks;
  let started = false;
  let turn = 0; // 台本を差し替えるたびに進む。前の台本の続きは流さない

  const skyNow = () => timeSlot || getSkySlot(); // 空の色だけ。台本の時間帯は、trigger.js が決める
  const { viewport, canvas, stageEl } = buildFrame(config.frame || {}, places);

  // VRM は支度に時間がかかるので、できるまで窓を閉めておく（立ち絵の窓でも、waiting を書けば絵が届くまで閉めておく）
  const waitingKind = config.waiting ?? (config.type === 'vrm' ? 'mist' : false);
  const waiting = closeWindow(canvas, waitingKind, skyNow(),
    config.waitingFace ? places.world(config.waitingFace) : places.asset('waiting-fox.png'));
  containerEl.appendChild(viewport);

  async function start() {
    const [made, frame] = await Promise.all([
      createStage(stageEl, config, places, signal),
      config.frame?.image ? readFrame(places.world(config.frame.image)) : null,
    ]);
    if (signal.aborted) {
      made?.destroy();
      return;
    }
    stage = made;
    bubbles = createBubbleManager(stage, { newestOnTop: config.newestOnTop === true, frame });
    player = createScenarioPlayer(stage, bubbles, {
      onlyCast: config.onlyCast === true,
      standFirst: config.standFirst === true,
      onReady(missing) {
        waiting.open();
        onScene?.(missing);
      },
    });

    const paint = () => paintBackground(stageEl, config.background, places, skyNow());
    paint();
    paintTimer = setInterval(paint, 60 * 1000);

    if (typeof talks === 'function') {
      const told = await talks();
      if (signal.aborted) return;
      if (list === talks) list = told; // 取りに行っている間に差し替えられていれば、そちらを使う
    }
    started = true;
    playNext();
  }

  async function playNext() {
    const mine = turn;
    const talk = talkId ? list.find((t) => t.id === talkId) : selectTalk(list);
    if (!talk && talkId) console.warn(`トークID "${talkId}" が見つかりません`);
    try {
      if (talk) await player.play(talk);
    } catch (err) {
      if (signal.aborted || mine !== turn) return;
      console.error('場面を流せませんでした', err);
      player.stop(); // 途中で止まったままにせず、次の出番を待つ
      onTrouble?.(err);
    }
    if (signal.aborted || mine !== turn) return;
    waiting.open(); // 流す台本が無い時も、閉めたままにしない
    if (!once) nextTimer = setTimeout(playNext, nextTalkInterval());
  }

  const ready = start().catch((err) => {
    if (signal.aborted) return;
    waiting.open();
    throw err;
  });

  return {
    ready,

    retell(newTalks) {
      list = newTalks;
      if (signal.aborted || !started) return; // 舞台が立つ前なら、立った時に流れる
      turn++;
      clearTimeout(nextTimer);
      player.interrupt();
      playNext();
    },

    destroy() {
      if (signal.aborted) return;
      closing.abort();
      clearInterval(paintTimer);
      clearTimeout(nextTimer);
      player?.destroy();
      bubbles?.destroy();
      stage?.destroy();
      waiting.destroy();
      viewport.remove();
    },
  };
}

/** viewport（額縁の外）> canvas（正方形の窓）> stage（窓の中） */
function buildFrame(frame, places) {
  const add = (parent, className) => {
    const el = document.createElement('div');
    el.className = className;
    parent?.appendChild(el);
    return el;
  };

  const viewport = add(null, 'kitsune-viewport');
  if (frame.tileColor) viewport.style.setProperty('--kitsune-tile-color', frame.tileColor);
  if (frame.tile) {
    viewport.style.backgroundImage = `url("${places.world(frame.tile)}")`;
    viewport.style.backgroundRepeat = 'repeat';
  }

  const canvas = add(viewport, 'kitsune-canvas');
  if (frame.color) canvas.style.setProperty('--kitsune-frame-color', frame.color);
  if (frame.width) canvas.style.setProperty('--kitsune-frame-width', frame.width);

  const stageEl = add(canvas, 'kitsune-stage');

  // 額縁画像レイヤー（キャンバスの上に重ねる）
  if (frame.image) {
    canvas.style.border = 'none';
    add(canvas, 'kitsune-frame').style.backgroundImage = `url("${places.world(frame.image)}")`;
  }

  return { viewport, canvas, stageEl };
}
