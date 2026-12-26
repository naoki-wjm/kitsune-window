/** 「窓を飾る」の札 — 背景の絵・額縁・まわりの壁・待つ間・窓の印 */

import { FRAMES, hasHole, isPlainRoom, plainRoom, WAITINGS } from './doc.js';
import { button, field, filePicker, h, select } from './ui.js';

const PICTURES = '.png,.webp,.jpg,.jpeg';
const BACKS = { outdoor: '外の景色（空の色を薄く重ねる）', indoor: '部屋（透けた所から空が見える）' };

/**
 * act: 頁の側の動き
 *   changed() … 中身が変わったので、作り直す
 *   takeRoom(spot, files) … spot（back・frame・wall・face・icon）に置く絵を受け取る
 *   tryWaiting() … 見本の窓を、少しの間だけ閉めて見せる
 */
export function roomCards(doc, urlOf, act) {
  const { room } = doc;

  const spot = (key, title) => {
    const piece = room[key];
    return h('div', { class: 'spot' },
      piece && h('img', { class: 'thumb', src: urlOf(piece), alt: '' }),
      filePicker(piece ? `${title}を取り替える` : `${title}を選ぶ`, `飾り:${key}`, PICTURES, (files) => act.takeRoom(key, files)),
      piece && button('外す', `飾り:${key}:外す`, () => { room[key] = null; act.changed(); }, { class: 'plain', label: `${title}を外す` }));
  };
  const color = (key, title) => field(title, h('input', {
    type: 'color', k: `飾り:${key}`, value: room[key],
    on: { change(e) { room[key] = e.target.value; act.changed(); } },
  }));
  const card = (key, title, ...inside) => {
    const el = h('article', { class: 'card room', label: title }, h('h3', {}, title), ...inside);
    el.dataset.spot = key; // ここに落とされた絵は、子ではなく飾りとして受け取る
    return el;
  };

  return [
    card('back', '背景',
      spot('back', '背景の絵'),
      room.back && field('見せ方', select('飾り:見せ方', Object.entries(BACKS), room.mode, (mode) => { room.mode = mode; act.changed(); })),
      room.back && room.mode === 'indoor' && !hasHole(room.back)
        && h('p', { class: 'note' }, 'この絵には透けた所が無いようなので、空は見えません。'),
      h('p', { class: 'small' }, room.back
        ? '窓は真四角です。絵は真ん中に合わせ、はみ出した所は切れます。'
        : '絵が無い時は、時間と季節で変わる空だけになります。窓の所が透けた部屋の絵を置くと、そこから空が見えます。')),
    card('frame', '額縁',
      !room.frame && h('div', { class: 'fields' },
        field('太さ', select('飾り:太さ', Object.entries(FRAMES).map(([key, { name }]) => [key, name]), room.width, (width) => { room.width = width; act.changed(); })),
        room.width !== 'none' && color('frameColor', '色')),
      spot('frame', '額縁の絵'),
      h('p', { class: 'small' }, '額縁の絵は、真ん中が透けた真四角の物を使います。子の手前に重なり、吹き出しは額縁の内側に出ます。')),
    card('wall', 'まわりの壁',
      h('div', { class: 'fields' }, color('wallColor', '色')),
      spot('wall', '模様の絵'),
      h('p', { class: 'small' }, '窓は真四角なので、画面の余った所に壁が見えます。模様の絵は、くり返して並びます。')),
    card('face', '待つ間',
      h('div', { class: 'fields' },
        field('窓の閉め方', select('飾り:待つ間', Object.entries(WAITINGS), room.waiting, (kind) => { room.waiting = kind; act.changed(); })),
        room.waiting !== 'none' && button('見てみる', '飾り:待つ間を見る', act.tryWaiting, { class: 'plain', label: '待つ間の窓を、見本の窓で見る' })),
      room.waiting === 'mist' && spot('face', '顔を出す子'),
      h('p', { class: 'small' }, `書き出した窓を開いてから、子が立つまでの間に見えます。${room.waiting === 'mist' ? '顔を出す子は、背景の透けた、顔のまわりだけの絵が似合います。選ばなければ、狐が顔を出します。' : ''}`)),
    card('icon', '窓の印',
      spot('icon', '印の絵'),
      h('p', { class: 'small' }, 'ブラウザのタブに出る、小さな絵（ファビコン）です。スマホのホーム画面に窓を置いた時の絵にもなります（地の色は、まわりの壁の色です）。とても小さくなるので、顔だけや、形のはっきりした絵が向いています。')),
    !isPlainRoom(room) && button('飾りを全部、元に戻す', '飾り:戻す', () => {
      if (!confirm('「窓を飾る」の中身を、全部はじめの形に戻します。よろしいですか。')) return;
      doc.room = plainRoom();
      act.changed();
    }, { class: 'plain' }),
  ];
}
