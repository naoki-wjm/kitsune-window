/**
 * シナリオプレイヤー — JSON scenesを逐次実行する
 */

/**
 * onReady: 出番の子の支度が済み、場面を始める直前に呼ぶ。
 * onlyCast: true なら、前の場面から立っている子のうち、この場面に出番の無い子には先に帰ってもらう。
 * standFirst: true なら、最初の場面だけ、最初のセリフまでに出てくる子を onReady の前に立たせておく
 */
const OPENING = 900; // ms。standFirst の時、窓が開いて姿が見えてから喋り始めるまでの間

export function createScenarioPlayer(stage, bubbleManager, { onReady, onlyCast, standFirst } = {}) {
  let unopened = standFirst === true;
  let playing = false;
  let closed = false;
  let turn = 0; // いま流している場面の番号。変わっていたら、前の場面はそこで降りる
  let acting = Promise.resolve(); // 登場・退場の途中なら、その終わり
  const waits = new Map(); // タイマー -> 待っている所を起こす関数

  function sleep(ms) {
    return new Promise((resolve) => {
      const id = setTimeout(() => {
        waits.delete(id);
        resolve();
      }, ms);
      waits.set(id, resolve);
    });
  }

  /** 一文字送りの完了を待つ */
  async function waitForTypewriter(over) {
    while (!over() && !bubbleManager.isIdle()) await sleep(50);
  }

  /** 最初のセリフまでに出てくる子を、登場を待たせずに立たせる。返り値は、済ませた指示の数 */
  async function standOpening(scenes) {
    let done = 0;
    for (const { text, ...cmd } of scenes) {
      if (!cmd.position || !cmd.character) break;
      await stage.setCharacter(cmd.position, { ...cmd, transition: 'instant' });
      if (text) break; // 立たせるだけ。喋るのは、窓が開いてから
      done++;
    }
    return done;
  }

  /** この場面に出番の無い子は、帰る */
  function sendHome(scenes) {
    const cast = new Set(scenes.map((cmd) => cmd.character));
    const leaving = Object.keys(stage.slots).filter((pos) => {
      const { character } = stage.slots[pos];
      return character && !cast.has(character);
    });
    return Promise.all(leaving.map((pos) => stage.setCharacter(pos, { character: 'empty' })));
  }

  /** ポーズは場面をまたがない。立っている子を、ふだんのポーズに戻す */
  function relax() {
    for (const pos of Object.keys(stage.slots)) stage.setPose?.(pos, 'usual');
  }

  /** 流している場面を降ろし、待っている所を全部起こす */
  function halt() {
    turn++;
    playing = false;
    for (const [id, wake] of waits) {
      clearTimeout(id);
      wake();
    }
    waits.clear();
  }

  return {
    get isPlaying() { return playing; },

    /**
     * 1つのトーク（scenes配列）を再生する
     */
    async play(talk) {
      if (playing) return;
      playing = true;
      const mine = ++turn;
      const over = () => closed || mine !== turn;

      bubbleManager.clearAll();
      await acting.catch(() => {}); // 降ろした場面の出入りが済んでから始める
      if (over()) return;

      // 出番の全員を先に用意しておく（途中で読み込むと、先にいる子の動きが止まる）
      const missing = await stage.prepare?.(talk.scenes.filter((cmd) => cmd.character && cmd.character !== 'empty'), talk.scenes);
      if (over()) return;
      relax();
      let done = 0;
      if (unopened) {
        acting = standOpening(talk.scenes);
        done = await acting;
        if (over()) return;
      }
      onReady?.(missing ?? []);
      if (unopened) {
        unopened = false;
        await sleep(OPENING);
        if (over()) return;
      }
      if (onlyCast) {
        acting = sendHome(talk.scenes);
        await acting;
      }

      for (const cmd of talk.scenes.slice(done)) {
        if (over()) return;

        // ウェイトコマンド
        if (cmd.wait != null) {
          await sleep(cmd.wait);
          continue;
        }

        // キャラクター表示・更新
        if (cmd.position) {
          // キャラ変更がある場合
          if (cmd.character) {
            // いなくなる子の吹き出しは、一緒に消す（退場・入れ替わり・立つ所を移った後の、元の所）
            for (const [pos, { character }] of Object.entries(stage.slots)) {
              if (character && (pos === cmd.position) !== (character === cmd.character)) bubbleManager.fadeOut(pos);
            }
            acting = stage.setCharacter(cmd.position, {
              character: cmd.character,
              base: cmd.base,
              expression: cmd.expression,
              pose: cmd.pose,
              transition: cmd.transition
            });
            await acting;
            if (over()) return;
          } else {
            // 表情・向き・ポーズのみ変更（キャラ省略時）
            const slot = stage.slots[cmd.position];
            if (slot && slot.character) {
              if (cmd.base) stage.setBase(cmd.position, cmd.base);
              if (cmd.expression) stage.setExpression(cmd.position, cmd.expression);
              if (cmd.pose) stage.setPose?.(cmd.position, cmd.pose);
            }
          }

          // セリフがあれば吹き出し表示
          if (cmd.text) {
            bubbleManager.show(cmd.position, cmd.text);
            // 一文字送り完了を待つ
            await waitForTypewriter(over);
          }
        }
      }

      if (over()) return;
      // トーク終了後、10秒タイマー開始。吹き出しが消える時に、ポーズも戻す
      bubbleManager.scheduleAllClear(relax);
      playing = false;
    },

    /** 場面を途中で降ろす。立っている子はそのまま残るので、続けて次の場面を流せる */
    interrupt() {
      halt();
      bubbleManager.clearAll();
    },

    /** 再生を中断して、誰もいない窓に戻す */
    stop() {
      this.interrupt();
      stage.clear();
    },

    /** 二度と再生しない */
    destroy() {
      closed = true;
      halt();
    }
  };
}
