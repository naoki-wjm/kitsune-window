/**
 * 書き出した窓の入口
 *
 * worlds/mado/ の設定・台本・素材を読んで、窓を一つ立てる。住所は全部、この頁からの相対。
 */

import { createPlaces } from '../../src/engine/places.js';
import { createWindow } from '../../src/engine/window.js';
import { loadTalks } from '../../src/engine/load-talks.js';
import { neverEmpty } from '../stand.js';

const places = createPlaces('mado', './');
const notice = window.kitsuneNotice;

async function readConfig() {
  const res = await fetch(places.world('world.json'), { cache: 'no-cache' });
  return res.json();
}

const missing = () => notice('この子を読めませんでした', 'worlds フォルダの中身が全部置けているか、確かめてください。置いてあるのに出る時は、開いているブラウザが立体の表示に対応していないのかもしれません。');

/** 絵の窓は、絵が無くても黙って進む。先に開けるかを見ておく */
function checkPictures({ base, pictures = {}, bases = {} }) {
  Object.values(bases).forEach(checkPictures);
  for (const one of [base, ...Object.values(pictures).map((picture) => picture.base)]) {
    if (!one) continue;
    const img = new Image();
    img.onerror = missing;
    img.src = places.world(one);
  }
}

async function open() {
  const config = await readConfig();
  if (config.name) document.title = config.name;
  if (config.icon) document.querySelector('link[rel="icon"]').href = places.world(config.icon);
  Object.values(config.characters).forEach(checkPictures);

  await createWindow(document.getElementById('app'), {
    config,
    places,
    talks: async () => neverEmpty(await loadTalks(places, config), config),
    onTrouble: missing,
  }).ready;
}

open().catch((err) => {
  console.error(err);
  notice('窓を開けませんでした', 'zip から出てきた物が、フォルダの形のまま全部置けているか、確かめてください。');
});
