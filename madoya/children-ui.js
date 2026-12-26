/** 「子を立たせる」の札 — 名前・大きさ・表情の絵・立つ所 */

import {
  homesOf, LIMITS, moveHome, POSITIONS, PARTS, removeFace, renameChild, renameFace, setPart, setTurn, SIZES, TURNS, turnsOf, USUAL_POSES,
} from './doc.js';
import { button, field, filePicker, fold, h, select } from './ui.js';

const PICTURES = '.png,.webp,.jpg,.jpeg';

/**
 * act: 頁の側の動き
 *   changed(show?) … 中身が変わったので、作り直す。show: { child, face } なら、見本の子にその顔をしてもらう
 *   renamed(message?) … 名前だけが変わった。nudged(show) … つまみを動かしている途中。どちらも、入力欄は作り直さない
 *   look(child, face, dir?) … 見本の子に、その顔をしてもらう
 *   takePart(child, face, part, files, dir?) … 瞬きや口の絵を受け取る
 *   takeTurn(child, face, dir, files) … 横を向いた絵を受け取る
 *   flip(child, face, dir) … 正面の絵を裏返して、横を向いた絵にする
 *   lighten(child) … VRM を軽くした写しに替える
 *   takeFaces(child, files) / replace(child, files) / remove(child)
 */
export function childCards(doc, urlOf, act) {
  return doc.children.map((child) => card(doc, child, urlOf, act));
}

function card(doc, child, urlOf, act) {
  const k = child.id;
  const picture = child.piece.kind === 'png';
  const seen = { child, face: child.faces[0] }; // 大勢の時は、いじっている子が見本の窓に居るとは限らない
  const name = h('input', {
    type: 'text', k: `${k}:名前`, maxLength: 40, autocomplete: 'off', value: child.name,
    on: {
      change() {
        const typed = name.value.trim();
        renameChild(doc, child, typed);
        name.value = child.name;
        act.renamed(child.name === typed ? '' : `名前は「${child.name}」にしました（同じ名前や、台本で使う記号は使えません）。`);
      },
    },
  });

  return h('article', { class: 'card child', label: child.name },
    h('div', { class: 'child-top' },
      picture && h('img', { class: 'thumb', src: urlOf(child.piece), alt: '' }),
      h('div', { class: 'fields' },
        field('名前', name),
        picture && field('大きさ', select(`${k}:大きさ`, Object.entries(SIZES), child.size, (size) => {
          child.size = size;
          act.changed(seen);
        })),
        !picture && field('ふだんのポーズ', select(`${k}:ふだん`, Object.entries(USUAL_POSES), child.usual, (usual) => {
          child.usual = usual;
          act.changed(seen);
        })))),
    child.piece.notes.map((note) => h('p', { class: 'note' }, note)),
    picture && partList(child, child.faces[0], urlOf, act),
    picture && turnList(doc, child, child.faces[0], urlOf, act),
    picture ? faceList(doc, child, urlOf, act) : h('p', { class: 'small' }, `選べる顔: ${child.faces.map((f) => f.name).join('・')}`),
    !picture && weight(child, act),
    fold(`${k}:ほか`, '立つ所・取り替え・外す',
      doc.children.length > 1 && field('ふだん立つ所', select(`${k}:立つ所`, Object.entries(POSITIONS), homesOf(doc).get(child.id), (pos) => {
        moveHome(doc, child, pos);
        act.changed(seen);
      })),
      h('div', { class: 'buttons' },
        filePicker(picture ? '通常の絵を取り替える' : 'VRM を取り替える', `${k}:取り替え`,
          picture && doc.children.length > 1 ? PICTURES : null, (files) => act.replace(child, files)),
        button('この子を外す', `${k}:外す`, () => act.remove(child), { class: 'plain' })),
      h('p', { class: 'small' }, '取り替えても、名前と台詞はそのまま残ります。')));
}

const MB = (blob) => `${(blob.size / 1048576).toFixed(1)}MB`;

/** VRM の重さと、軽くするボタン。改変を禁じている子は、軽くしない */
function weight(child, act) {
  const { blob, light, terms } = child.piece;
  if (light) return h('p', { class: 'small' }, `重さ: ${MB(blob)}（軽くしてあります）`);
  const k = `${child.id}:重さ`;
  if (terms.change === 'no') {
    return fold(k, `重さ: ${MB(blob)}`,
      h('p', { class: 'small' }, 'この子には「改変禁止」と書かれているので、軽くすることはできません。自分で作った子なら、改変を許す設定で書き出し直すと、軽くできます。'));
  }
  return fold(k, `重さ: ${MB(blob)}（軽くできます）`,
    h('p', { class: 'small' }, '見た目をほとんど変えずに、窓に入れる写しだけを軽くします。中の絵の形式を変え、動かない所の情報を省きます。手元の VRM ファイルは変わりません。'),
    terms.change === 'keep' && h('p', { class: 'note' }, 'この子には「改変はよいが、変えた物を配るのはだめ」と書かれています。窓を公開すると、軽くした写しも、見に来た人が保存できる状態になります。自分の子か、作者が許している時だけにしてください。'),
    terms.change === 'unsaid' && h('p', { class: 'note' }, '改変してよいかは、この子の中には書かれていません。人からもらった子の時は、作者の利用規約を確かめてください。'),
    h('p', { class: 'small' }, '軽くした写しは、ほかのソフトでは開けないことがあります。元に戻す時は、「VRM を取り替える」で元のファイルを選んでください。'),
    button('軽くする', `${k}:軽く`, () => act.lighten(child)));
}

/** その顔の、瞬きと口の絵。dir があれば、横を向いた時の物 */
function partList(child, face, urlOf, act, dir) {
  const look = dir ? face.turns[dir] : face;
  const k = `${child.id}:${look.key}`;
  const has = Object.keys(PARTS).filter((part) => look.parts?.[part]).length;
  return fold(`${k}:瞬き`, `瞬きと口（${has ? `${has}枚` : 'まだ無し'}）`,
    h('p', { class: 'small' }, `「${look.name}」の絵と同じ大きさの絵を足すと、ときどき瞬きをし、喋る間は口が動きます。まるごと描いた絵でも、目や口だけを描いた透ける絵でも使えます。どれか一枚だけでも動きます。`),
    Object.entries(PARTS).map(([part, title]) => {
      const piece = look.parts?.[part];
      return h('div', { class: 'spot' },
        piece && h('img', { class: 'thumb', src: urlOf(piece), alt: '' }),
        filePicker(piece ? `${title}を取り替える` : `${title}を選ぶ`, `${k}:${part}`, PICTURES, (files) => act.takePart(child, face, part, files, dir)),
        piece && button('外す', `${k}:${part}:外す`, () => { setPart(child, look, part, null); act.changed({ child, face, dir }); }, { class: 'plain', label: `${title}を外す` }));
    }));
}

/** その顔で、横を向いた絵 */
function turnList(doc, child, face, urlOf, act) {
  const k = `${child.id}:${face.key}`;
  const has = turnsOf(face).map((turn) => turn.name).join('・');
  return fold(`${k}:横向き`, `横を向いた絵（${has || 'まだ無し'}）`,
    h('p', { class: 'small' }, face.piece
      ? `「${face.name}」の顔で横を向いた絵です。無い時は、「通常」の横向きの絵で立ちます。`
      : '足すと、台詞ごとに向きを選べます。描いた絵が無ければ、いまの絵を裏返しても作れます。ただし着物の子は、裏返すと合わせが逆になるので、向きごとに描いた絵を使ってください。'),
    Object.entries(TURNS).map(([dir, title]) => {
      const turn = face.turns?.[dir];
      return h('div', {},
        h('div', { class: 'spot' },
          turn && h('img', { class: 'thumb', src: urlOf(turn.piece), alt: '' }),
          filePicker(turn ? `${title}の絵を取り替える` : `${title}の絵を選ぶ`, `${k}:${dir}`, PICTURES, (files) => act.takeTurn(child, face, dir, files)),
          !turn && button('裏返して作る', `${k}:${dir}:裏返す`, () => act.flip(child, face, dir), { class: 'plain', label: `「${face.name}」の絵を裏返して、${title}の絵にする` }),
          turn && button('見る', `${k}:${dir}:見る`, () => act.look(child, face, dir), { class: 'plain', label: `${title}を見本の窓で見る` }),
          turn && button('外す', `${k}:${dir}:外す`, () => { setTurn(doc, child, face, dir, null); act.changed({ child, face }); }, { class: 'plain', label: `${title}の絵を外す` })),
        turn?.flipped && h('p', { class: 'small' }, '裏返して作った絵です。元の絵や、瞬き・口の絵を後から替えた時は、いちど外して作り直してください。'),
        turn && !turn.fit.sure && turn.zoom === 1 && turn.shift === 0
          && h('p', { class: 'note' }, '大きさを合わせきれなかったようです。「見る」で確かめて、つまみで直してください。'),
        turn && fitKnobs(child, face, act, dir),
        turn && partList(child, face, urlOf, act, dir));
    }));
}

/** 大きさと位置のつまみ。dir があれば、横を向いた絵の物 */
function fitKnobs(child, face, act, dir) {
  const look = dir ? face.turns[dir] : face;
  const k = `${child.id}:${look.key}`;
  const knob = (title, key, min, max) => {
    const input = h('input', {
      type: 'range', k: `${k}:${key}`, min, max, step: 1, value: Math.round(look[key] * 100),
      on: { input() { look[key] = Number(input.value) / 100; act.nudged({ child, face, dir }); } },
    });
    return field(title, input);
  };
  return fold(`${k}:直す`, '大きさと位置を直す',
    knob('大きさ', 'zoom', 50, 200),
    knob('左右', 'shift', -30, 30),
    button('自動に戻す', `${k}:戻す`, () => {
      Object.assign(look, { zoom: 1, shift: 0 });
      act.changed({ child, face, dir });
    }, { class: 'plain' }));
}

function faceList(doc, child, urlOf, act) {
  const extra = child.faces.slice(1);
  const unsure = extra.filter((face) => !face.fit.sure && face.zoom === 1 && face.shift === 0);
  return fold(`${child.id}:表情`, `表情の絵（${extra.length ? `通常と、あと${extra.length}枚` : '通常だけ'}）`,
    h('p', { class: 'small' }, '同じ子の、顔やポーズの違う絵を足すと、台詞ごとに選べます。大きさと足元は、自動でそろえます。'),
    unsure.length > 0 && h('p', { class: 'note' }, `大きさを合わせきれなかった絵があります（${unsure.map((f) => f.name).join('・')}）。「見る」で確かめて、つまみで直してください。`),
    h('ul', { class: 'faces' }, extra.map((face) => faceRow(doc, child, face, urlOf, act))),
    extra.length < LIMITS.faces
      ? filePicker('表情の絵を足す', `${child.id}:表情を足す`, PICTURES, (files) => act.takeFaces(child, files), { multiple: true })
      : h('p', { class: 'small' }, `表情の絵は、${LIMITS.faces}枚までです。`));
}

function faceRow(doc, child, face, urlOf, act) {
  const k = `${child.id}:${face.key}`;
  const name = h('input', {
    type: 'text', k: `${k}:名前`, maxLength: 40, autocomplete: 'off', value: face.name,
    on: { change() { renameFace(doc, child, face, name.value); name.value = face.name; act.renamed(); } },
  });
  return h('li', {},
    h('img', { class: 'thumb', src: urlOf(face.piece), alt: '' }),
    h('div', { class: 'fields' },
      field('顔の名前', name),
      h('div', { class: 'buttons' },
        button('見る', `${k}:見る`, () => act.look(child, face), { class: 'plain', label: `${face.name}を見本の窓で見る` }),
        button('消す', `${k}:消す`, () => {
          const used = doc.scenes.flatMap((scene) => scene.rows).filter((row) => row.who === child.id && row.face === face.key).length;
          if (used && !confirm(`「${face.name}」の絵を消します。使っている台詞 ${used} 行は「通常」の顔になります。`)) return;
          removeFace(doc, child, face);
          act.changed();
        }, { class: 'plain', label: `${face.name}の絵を消す` })),
      fitKnobs(child, face, act),
      partList(child, face, urlOf, act),
      turnList(doc, child, face, urlOf, act)));
}
