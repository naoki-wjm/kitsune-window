/**
 * 見本の窓 — 作りかけの中身に合わせて、立て直したり、場面を流したりする
 *
 * 子や絵が変わった時だけ立て直す。立ち絵は、新しい窓ができてから古い窓と入れ替える（ちらつかない）。
 * VRM は重いので、古い窓を片づけてから立てる。
 */

import { createWindow } from '../src/engine/window.js';
import { closeWindow } from '../src/engine/waiting.js';
import { getSkySlot } from '../src/engine/sky.js';
import { kindOf, piecesOf } from './doc.js';
import { worldConfig } from './world.js';
import { standTalk } from './script.js';

/** onBuild: 立て始める。onShow: 立った。onFail(err): 立てられなかった */
export function createSample(el, places, { onBuild, onShow, onFail }) {
  const urls = new Map(); // 素材の札 -> 貸し出した住所
  let shown = null; // いま見えている窓
  let coming = null; // 支度中の窓
  let key = '';
  let curtain = null; // 試しに閉めた窓
  let curtainTimer;

  const urlOf = (piece) => {
    if (!urls.has(piece.id)) urls.set(piece.id, URL.createObjectURL(piece.blob));
    return urls.get(piece.id);
  };

  function close(one) {
    one?.kitsune.destroy();
    one?.box.remove();
  }

  /** もう使わない素材の住所を返す */
  function sweep(doc) {
    const needed = new Set(piecesOf(doc).map((piece) => piece.id));
    for (const [id, url] of urls) {
      if (needed.has(id)) continue;
      URL.revokeObjectURL(url);
      urls.delete(id);
    }
  }

  function closeAll() {
    close(coming);
    close(shown);
    coming = shown = null;
    key = '';
  }

  function build(doc, config, talk) {
    close(coming);
    coming = null;
    if (kindOf(doc) === 'vrm') {
      close(shown);
      shown = null;
    }
    onBuild();
    const box = Object.assign(document.createElement('div'), { className: 'sample-box' });
    if (shown) box.style.visibility = 'hidden';
    el.append(box);

    const mine = { box, pieces: piecesOf(doc) };
    const alive = () => coming === mine || shown === mine;
    const failed = (err) => {
      if (!alive() || mine.failed) return;
      mine.failed = true;
      console.error(err);
      onFail(err);
    };
    coming = mine;
    mine.kitsune = createWindow(box, {
      config,
      talks: [talk],
      places,
      once: true,
      onScene(missing) {
        if (coming !== mine) return;
        close(shown);
        shown = mine;
        coming = null;
        box.style.visibility = '';
        if (missing.length) failed(new Error(`立てられない子がいます: ${missing}`));
        else if (!mine.failed) onShow();
      },
      onTrouble: failed,
    });
    mine.kitsune.ready.catch(failed);
  }

  return {
    urlOf,

    /** 中身に合わせる。talk を渡すと、それを流す。変わっていなければ、窓はそのまま */
    show(doc, talk) {
      if (!doc.children.length) {
        closeAll();
        sweep(doc);
        return;
      }
      const config = worldConfig(doc, urlOf);
      const next = JSON.stringify(config);
      if (next !== key) {
        key = next;
        build(doc, config, talk ?? standTalk(doc));
      } else if (talk) {
        (coming ?? shown)?.kitsune.retell([talk]);
      }
      sweep(doc);
    },

    /** 待つ間の窓を、少しの間だけ閉めて見せる。見せられなければ false */
    tryWaiting({ waiting, face }) {
      const canvas = shown?.box.querySelector('.kitsune-canvas');
      if (!canvas) return false;
      clearTimeout(curtainTimer);
      curtain?.destroy();
      curtain = closeWindow(canvas, waiting, getSkySlot(), face ? urlOf(face) : places.asset('waiting-fox.png'));
      curtainTimer = setTimeout(curtain.open, 5000);
      return true;
    },

    close: closeAll,
  };
}
