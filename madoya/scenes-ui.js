/** 「台本を書く」の札 — 場面と、その中の行 */

import {
  canPose, canTurn, childOf, cleanWords, createWalk, DIRECTIONS, faceOf, LIMITS, MONTHS, newId, newSay, newScene, nextSay, POSES, POSITIONS, SLOTS, WEEKDAYS,
} from './doc.js';
import { button, field, fold, h, openFold, select } from './ui.js';

/**
 * act: 頁の側の動き
 *   edited(focus?) … 行や場面が変わったので、作り直す
 *   typed() … 言葉が変わった（作り直さない。欄を離れる時に作り直すと、押しかけたボタンが消えてしまう）
 *   play(scene, from) … from 行目から流す
 *   forget(message) … 消す前の台本を覚えておき、消したことを知らせる
 */
export function sceneCards(doc, act) {
  return doc.scenes.map((scene, i) => sceneCard(doc, scene, i, act));
}

export function addScene(doc) {
  const scene = newScene([newSay(doc.children[0])]);
  doc.scenes.push(scene);
  openFold(`${scene.id}:場面`);
  return scene;
}

/** 名前を変えた時、開いている選択肢の文字だけを直す */
export function relabel(doc, el) {
  const names = new Map(doc.children.flatMap((child) => [[child.id, child.name], ...child.faces.map((face) => [face.key, face.name])]));
  for (const box of el.querySelectorAll('select[data-k$=":誰"], select[data-k$=":顔"]')) {
    for (const option of box.options) option.textContent = names.get(option.value) ?? option.textContent;
  }
}

const whenOf = ({ slot, day }) => [slot, day].filter(Boolean).join('・') || 'いつでも';

function sceneCard(doc, scene, i, act) {
  const k = scene.id;
  const title = h('span');
  const write = () => {
    const first = scene.rows.find((row) => row.kind === 'say' && cleanWords(row.words));
    title.replaceChildren(...[
      `場面${i + 1}　${whenOf(scene)}`,
      first && h('span', { class: 'quote' }, `「${cleanWords(first.words).split('\n')[0]}」`),
      scene.draft && h('span', { class: 'tag' }, '書きかけ'),
    ].filter(Boolean));
  };
  write();

  const slots = [['', 'いつでも'], ...Object.entries(SLOTS).map(([name, hours]) => [name, `${name}（${hours}）`])];
  const days = [['', '毎日'], ...[...WEEKDAYS, ...MONTHS].map((name) => [name, name])];
  if (scene.day.includes('/')) days.push([scene.day, scene.day]); // 文字の台本から来た、月日の指定
  const draft = h('input', {
    type: 'checkbox', k: `${k}:書きかけ`, checked: scene.draft, on: { change() { scene.draft = draft.checked; act.edited(); } },
  });

  const walk = createWalk(doc);
  const rows = scene.rows.map((row, at) => {
    const now = walk.step(row);
    return h('li', { class: `row ${row.kind}` }, (row.kind === 'say' ? sayRow : otherRow)(doc, scene, row, at, now, { ...act, typed() { write(); act.typed(); } }));
  });
  const full = scene.rows.length >= LIMITS.rows;
  const add = (row) => {
    scene.rows.push(row);
    act.edited(`${row.id}:言葉`);
  };

  const card = fold(`${k}:場面`, title,
    h('div', { class: 'fields when' },
      field('いつ流すか', select(`${k}:時間帯`, slots, scene.slot, (value) => { scene.slot = value; act.edited(); })),
      field('曜日や月', select(`${k}:曜日`, days, scene.day, (value) => { scene.day = value; act.edited(); }))),
    h('ol', { class: 'rows' }, rows),
    full
      ? h('p', { class: 'small' }, `一つの場面は、${LIMITS.rows}行までです。`)
      : h('div', { class: 'buttons' }, button('台詞を足す', `${k}:足す`, () => add(nextSay(doc, scene, scene.rows.length)))),
    !full && fold(`${k}:間`, '間をあける・誰かが帰る',
      h('div', { class: 'buttons' },
        button('間をあける', `${k}:待つ`, () => add({ id: newId(), kind: 'wait', ms: 1000 }), { class: 'plain' }),
        button('誰かが帰る', `${k}:帰る`, () => add({
          id: newId(), kind: 'leave', who: scene.rows.findLast((row) => row.kind === 'say')?.who ?? doc.children[0].id, now: false,
        }), { class: 'plain' }))),
    h('div', { class: 'scene-end' },
      button('この場面を流す', `${k}:流す`, () => act.play(scene, 0), { class: 'plain' }),
      h('label', { class: 'check' }, draft, '書きかけ（まだ窓に出さない）'),
      button('場面を消す', `${k}:消す`, () => {
        act.forget(`場面${i + 1}を消しました。`);
        doc.scenes.splice(i, 1);
        act.edited();
      }, { class: 'plain' })));
  card.classList.add('card', 'scene');
  return card;
}

/** 行を動かす・消すボタン。どの種類の行にも付く */
function rowButtons(doc, scene, row, at, act) {
  const k = row.id;
  const move = (step) => {
    const to = at + step;
    if (to < 0 || to >= scene.rows.length) return;
    [scene.rows[at], scene.rows[to]] = [scene.rows[to], scene.rows[at]];
    act.edited();
  };
  const quiet = (off) => ({ class: 'plain', ariaDisabled: off ? 'true' : null });
  return [
    button('上へ', `${k}:上へ`, () => move(-1), quiet(at === 0)),
    button('下へ', `${k}:下へ`, () => move(1), quiet(at === scene.rows.length - 1)),
    button('消す', `${k}:消す`, () => {
      act.forget('一行消しました。');
      scene.rows.splice(at, 1);
      if (!scene.rows.length) scene.rows.push(newSay(doc.children[0]));
      const next = scene.rows[Math.min(at, scene.rows.length - 1)];
      act.edited(next.kind === 'say' ? `${next.id}:言葉` : `${next.id}:消す`);
    }, { class: 'plain' }),
  ];
}

const whoSelect = (doc, row, change) => select(`${row.id}:誰`, doc.children.map((child) => [child.id, child.name]), row.who, change);

function sayRow(doc, scene, row, at, now, act) {
  const k = row.id;
  const child = childOf(doc, row.who);
  const alone = doc.children.length === 1;
  const insert = () => {
    if (scene.rows.length >= LIMITS.rows) return;
    const next = nextSay(doc, scene, at + 1);
    scene.rows.splice(at + 1, 0, next);
    act.edited(`${next.id}:言葉`);
  };

  const words = h('textarea', {
    k: `${k}:言葉`, rows: 2, maxLength: LIMITS.words, value: row.words, label: `${at + 1}行目の言葉`,
    placeholder: at === 0 ? '例：おかえり。今日は寒かったね。' : '',
    on: {
      input() { row.words = words.value; act.typed(); },
      change() { row.words = words.value = cleanWords(words.value); act.typed(); },
      keydown(e) {
        // 変換を決める Enter では足さない
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        row.words = cleanWords(words.value);
        insert();
      },
    },
  });

  const places = [['', `前のまま（${POSITIONS[now.usual.pos]}）`], ...Object.entries(POSITIONS)];
  const directions = [['', `前のまま（${DIRECTIONS[now.usual.dir]}）`], ...Object.entries(DIRECTIONS).filter(([dir]) => canTurn(child, dir))];
  const poses = [['', `前のまま（${POSES[now.usual.pose]}）`], ...Object.entries(POSES)];
  const turns = directions.length > 2; // 「前のまま」と「正面」のほかに、向ける所があるか
  const stand = [`${POSITIONS[now.pos]}に立つ`, now.dir !== 'center' && canTurn(child, now.dir) && `${DIRECTIONS[now.dir]}向き`].filter(Boolean).join('・');
  const instant = h('input', {
    type: 'checkbox', k: `${k}:すぐ`, checked: row.now, on: { change() { row.now = instant.checked; act.edited(); } },
  });

  return [
    h('div', { class: 'line' },
      !alone && field('誰が', whoSelect(doc, row, (who) => {
        const next = childOf(doc, who);
        const same = next.faces.find((face) => face.name === faceOf(child, row.face).name);
        Object.assign(row, { who, face: (same ?? next.faces[0]).key });
        act.edited();
      })),
      field('顔', select(`${k}:顔`, child.faces.map((face) => [face.key, face.name]), row.face, (face) => { row.face = face; act.edited(); })),
      canPose(child) && field('ポーズ', select(`${k}:ポーズ`, poses, row.pose ?? '', (pose) => {
        row.pose = pose && pose !== now.usual.pose ? pose : null;
        act.edited();
      })),
      button('▶ ここから', `${k}:再生`, () => act.play(scene, at), { class: 'plain play', label: `${at + 1}行目から流す` })),
    words,
    now.swapped && h('p', { class: 'small' }, `ここで、${childOf(doc, now.swapped).name}と入れ替わります。`),
    fold(`${k}:ほか`, `並べ替え・立つ所（${stand}）`,
      h('div', { class: 'buttons' },
        rowButtons(doc, scene, row, at, act),
        button('下に一行足す', `${k}:挟む`, insert, { class: 'plain' })),
      h('div', { class: 'fields' },
        field('立つ所', select(`${k}:立つ所`, places, row.pos ?? '', (pos) => {
          row.pos = pos && pos !== now.usual.pos ? pos : null;
          act.edited();
        })),
        turns && field('向き', select(`${k}:向き`, directions, row.dir ?? '', (dir) => {
          row.dir = dir && dir !== now.usual.dir ? dir : null;
          act.edited();
        }))),
      h('label', { class: 'check' }, instant, 'ふわっと出ずに、すぐ現れる')),
  ];
}

function otherRow(doc, scene, row, at, now, act) {
  const buttons = h('div', { class: 'buttons' }, rowButtons(doc, scene, row, at, act));
  if (row.kind === 'wait') {
    const seconds = h('input', {
      type: 'number', k: `${row.id}:言葉`, min: 0, max: LIMITS.wait / 1000, step: 'any', inputMode: 'decimal', value: row.ms / 1000,
      on: {
        change() {
          const ms = Math.round(Number(seconds.value) * 1000);
          row.ms = seconds.value !== '' && Number.isFinite(ms) ? Math.min(LIMITS.wait, Math.max(0, ms)) : 1000;
          seconds.value = row.ms / 1000;
          act.typed();
        },
      },
    });
    return [h('div', { class: 'line' }, field('間（秒）', seconds)), buttons];
  }
  return [
    h('div', { class: 'line' }, field('帰る子', whoSelect(doc, row, (who) => { row.who = who; act.edited(); }))),
    now.absent && h('p', { class: 'small' }, 'この子は、ここではまだ立っていません。'),
    buttons,
  ];
}
