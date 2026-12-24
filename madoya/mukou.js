/**
 * 窓の向こう — 作る頁がこのブラウザにしまった中身を読んで、窓を一つ立てる（読むだけで、書きかえない）
 *
 * 立てる子が居ない・立てられない時は、body に data-empty を付ける。店先はそれを見て、窓を閉めたままにする。
 */

import { createPlaces } from '../src/engine/places.js';
import { createWindow } from '../src/engine/window.js';
import { createKeep } from './keep.js';
import { talksOf } from './script.js';
import { neverEmpty } from './stand.js';
import { worldConfig } from './world.js';

const nobody = (err) => {
  if (err) console.error(err);
  document.body.dataset.empty = '1';
};

async function open() {
  const doc = await createKeep().load();
  if (!doc?.children.length) {
    nobody();
    return;
  }
  const urls = new Map();
  const address = (piece) => {
    if (!urls.has(piece.id)) urls.set(piece.id, URL.createObjectURL(piece.blob));
    return urls.get(piece.id);
  };
  const config = worldConfig(doc, address, '窓の向こう');
  await createWindow(document.getElementById('app'), {
    config,
    places: createPlaces('mado', new URL('../', location.href).href),
    talks: neverEmpty(talksOf(doc), config),
    timeSlot: new URLSearchParams(location.search).get('timeslot'), // 空の色を、店先に合わせる
    onScene: (missing) => { if (missing.length) nobody(new Error(`立てられない子がいます: ${missing}`)); },
    onTrouble: nobody,
  }).ready;
}

open().catch(nobody);
