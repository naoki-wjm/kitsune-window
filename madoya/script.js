/**
 * 作りかけの窓と、文字の台本との行き来
 *
 * 見本の窓も書き出した窓も、ここで作った同じ文字を、同じ変換（src/engine/talks.js）に通して読む。
 * だから、頁で聞いた言葉がそのまま向こうで流れる。貼られた台本を読む時も、変換は同じ物に任せる。
 */

import '../src/engine/talks.js';
import {
  anyTurns, canPose, canTurn, castOf, childOf, cleanDay, cleanWords, createWalk, DIRECTIONS, faceOf, homesOf, kindOf, LIMITS, MONTHS, newId, newSay, newScene,
  POSES, POSITIONS, SLOTS, USUAL_POSE, WEEKDAYS,
} from './doc.js';
import { standing } from './stand.js';

const compile = (text, define) => globalThis.kitsuneTalks.compile(text, define);

/** 書きかけの場面は、一行ずつこれを頭に付ける。「//」の行は窓に出ない */
const DRAFT = '//（書きかけ）';
const ANY = '条件なし';

/** 窓の中での、その子の呼び名 */
export const idOf = (doc, child) => `ko${doc.children.indexOf(child) + 1}`;

/** 表情の名前 -> 窓の中での呼び名。絵の子は名前が同じなら同じ札を使う */
export function faceIds(doc) {
  const ids = new Map();
  for (const child of doc.children) {
    for (const face of child.faces) {
      if (!ids.has(face.name)) ids.set(face.name, face.piece ? `kao${ids.size}` : face.key);
    }
  }
  return ids;
}

export function defineText(doc) {
  const rows = (pairs) => pairs.map(([ja, id]) => `${ja}: ${id}`).join('\n');
  const flip = (table) => Object.entries(table).map(([id, ja]) => [ja, id]);
  const directions = flip(DIRECTIONS).filter(([, id]) => kindOf(doc) === 'vrm' || id === 'center' || doc.children.some((child) => canTurn(child, id)));
  return `【キャラクター定義】\n${rows(doc.children.map((child) => [child.name, idOf(doc, child)]))}\n
【表情定義】\n${rows([...faceIds(doc)])}\n
【向き定義】\n${rows(directions)}\n
【配置定義】\n${rows(flip(POSITIONS))}\n`;
}

/** 場面を文字にする。返り値の at は、行の番号 -> 何番目の行として書いたか */
function writeScene(doc, scene) {
  const walk = createWalk(doc);
  const lines = [];
  const at = [];
  for (const row of scene.rows) {
    const { pos, dir, pose, usual, absent } = walk.step(row);
    at.push(lines.length);
    if (row.kind === 'wait') {
      lines.push(`待機：${row.ms}`);
    } else if (row.kind === 'leave') {
      if (!absent) lines.push(`${POSITIONS[pos]}：${row.now ? '即・' : ''}退場：：`);
    } else {
      const child = childOf(doc, row.who);
      const words = cleanWords(row.words).split('\n').join('\n　');
      // ふだんのポーズのままなら、ポーズは書かない
      const posing = canPose(child) && (pose !== USUAL_POSE || usual.pose !== USUAL_POSE) ? `・${POSES[pose]}` : '';
      lines.push(`${POSITIONS[pos]}：${row.now ? '即・' : ''}${child.name}：${DIRECTIONS[canTurn(child, dir) ? dir : 'center']}${posing}：${faceOf(child, row.face).name}：${words}`);
    }
  }
  const when = [scene.slot, scene.day].filter(Boolean).join('・') || ANY;
  return { text: `【${when}】\n${lines.join('\n')}\n`, at };
}

/** 場面を全部、文字にする。書きかけは、頼まれた時だけ、窓に出ない形で入れる */
export function scenesText(doc, { drafts }) {
  return doc.scenes.filter((scene) => drafts || !scene.draft).map((scene) => {
    const { text } = writeScene(doc, scene);
    return scene.draft ? text.replace(/^(?=[^\n])/gm, DRAFT) : text;
  }).join('\n');
}

/** 書き出す台本。書き足し方の案内を頭に付ける */
export function scriptText(doc) {
  const faces = doc.children.map((child) => `//   ${child.name} … ${child.faces.map((face) => face.name).join('・')}`).join('\n');
  const [who] = doc.children;
  const pos = POSITIONS[homesOf(doc).get(who.id)];
  return `// この窓の台本です。書き足して保存すると、窓を開き直した時から流れます。
// 「//」で始まる行は、窓には出ません。
//
// 一行の形は「立つ所：名前：向き：顔：言葉」です。例:
//   ${pos}：${who.name}：正面：通常：こんにちは。
// 途中で行を変えたい時は、次の行を全角の空白で始めます。
//
// 場面を一つ増やすには、【】の行と、その下の行をまるごと写して、言葉を変えます。
// 【${ANY}】は、【朝】【昼】【午後】【夕方】【夜】【深夜】【朝焼け】【夕焼け】【月曜日】【12月】【12/24】【朝・月曜日】などに替えられます。
//
// 立つ所: ${Object.values(POSITIONS).join('・')}
// 向き: ${Object.entries(DIRECTIONS).filter(([dir]) => doc.children.some((child) => canTurn(child, dir))).map(([, name]) => name).join('・')}${kindOf(doc) === 'png' && anyTurns(doc) ? '（その向きの絵が無い子は、正面のまま）' : ''}${kindOf(doc) === 'vrm' ? `
// ポーズ: ${Object.values(POSES).join('・')}（「正面・腰に手」のように、向きの後ろに足します。次に書くまで続き、「普段」で、その子のふだんのポーズに戻ります）` : ''}
// 名前と、選べる顔:
${faces}
//
// 「${pos}：退場：：」で、そこの子が帰ります。「待機：1000」で、一秒待ちます。

${scenesText(doc, { drafts: false })}`;
}

/** 書き出した窓が読むのと同じ、変換済みの台本 */
export const talksOf = (doc) => compile(scenesText(doc, { drafts: false }), defineText(doc)).talks;

// ===== 見本の窓に流す =====

/** 場面の途中から流す時の、その時点の顔ぶれ。窓が台本を読む時と同じ決まりでたどる */
function castBefore(commands, until) {
  const at = {};
  const place = ({ position, character, base, expression, pose }) => {
    if (!position) return;
    if (character === 'empty') { delete at[position]; return; }
    const same = at[position] && (!character || at[position].character === character);
    if (!same && !character) return;
    if (!same) {
      for (const pos of Object.keys(at)) if (at[pos].character === character) delete at[pos];
      at[position] = { character };
    }
    if (base) at[position].base = base;
    if (expression) at[position].expression = expression;
    if (pose) at[position].pose = pose;
  };
  commands.slice(0, until).forEach(place);
  // これから喋る子は、出てくるのを待たずに立っていてもらう
  if (commands[until]?.character !== 'empty') place(commands[until] ?? {});
  return at;
}

/** 場面を、from 行目から流す形にする。流す物が無ければ null */
export function previewTalk(doc, scene, from = 0) {
  const { text, at } = writeScene(doc, scene);
  const commands = compile(text, defineText(doc)).talks[0]?.scenes;
  if (!commands || at[from] >= commands.length) return null;
  const cast = castBefore(commands, at[from]);
  return {
    id: 'mihon',
    trigger: 'any',
    scenes: [
      ...Object.keys(POSITIONS).filter((pos) => !cast[pos]).map((position) => ({ position, character: 'empty', transition: 'instant' })),
      ...Object.entries(cast).map(([position, one]) => ({ position, ...one, transition: 'instant' })),
      ...commands.slice(at[from]),
    ],
  };
}

/** 立てるだけの子に、黙って立ってもらう。look { child, face, dir? } があれば、その子はその顔で、その向きで */
export function standTalk(doc, look) {
  const homes = homesOf(doc);
  const ids = faceIds(doc);
  const children = castOf(doc, look?.child);
  const cast = Object.fromEntries(children.map((child) => [idOf(doc, child), { home: homes.get(child.id) }]));
  const scenes = standing(cast).map((command, i) => {
    const child = children[i];
    const face = look?.child === child ? look.face : child.faces[0];
    return { ...command, expression: ids.get(face.name), ...(look?.child === child && look.dir && { base: look.dir }) };
  });
  const empty = Object.keys(POSITIONS).filter((pos) => !scenes.some((command) => command.position === pos))
    .map((position) => ({ position, character: 'empty', transition: 'instant' }));
  return { id: 'mihon', trigger: 'any', scenes: [...empty, ...scenes] };
}

// ===== 文字の台本を読む =====

/** 見出しの日本語が、変換を通ると何になるか。逆に引くための表 */
const WHEN = new Map([
  ...Object.keys(SLOTS).map((name) => [name, 'slot']),
  ...[...WEEKDAYS, ...MONTHS].map((name) => [name, 'day']),
].map(([name, kind]) => [compile(`【${name}】\n待機：1`, '').talks[0].trigger, { name, kind }]));

function readWhen(parts) {
  const when = { slot: '', day: '' };
  for (const part of parts) {
    if (part === 'any') continue;
    const known = WHEN.get(part) ?? (cleanDay(part) && { name: cleanDay(part), kind: 'day' });
    if (!known || when[known.kind]) return null;
    when[known.kind] = known.name;
  }
  return when;
}

/** 変換の係の知らせを、この頁の言葉にする */
const plain = (error) => error
  .replace(/トリガー（【】）の前にコマンドがあります/, '【朝】のような見出しより前に書かれています')
  .replace(/書式エラー/, '「立つ所：名前：向き：顔：言葉」の形になっていません')
  .replace(/未定義の配置「(.*)」/s, '立つ所「$1」が分かりません（左・中・右のどれかです）')
  .replace(/未定義のキャラクター「(.*)」/s, '「$1」という名前の子がいません')
  .replace(/未定義の向き「(.*)」/s, '向き「$1」が分かりません（正面・左・右のどれかです。VRM の子は「正面・腰に手」のように、ポーズも足せます）')
  .replace(/未定義の表情「(.*)」/s, '「$1」という顔がありません');

/** 貼られた台本を読む。{ scenes, errors: [「n行目: …」] } */
export function readScript(doc, raw) {
  const errors = [];
  const trouble = (line, message) => errors.push([line, `${line}行目: ${message}`]);

  // 見出しに行番号の札を足しておくと、変換した後でも、どの場面が何行目からだったかが分かる
  let inDraft = false;
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map((whole, i) => {
    const marked = whole.startsWith(DRAFT);
    const line = marked ? whole.slice(DRAFT.length) : whole;
    const header = line.startsWith('　') ? null : line.trim().match(/^【(.+?)】$/);
    if (header) {
      inDraft = marked;
      return `【${header[1]}・#${marked ? '書' : ''}${i + 1}】`;
    }
    return marked && !inDraft ? whole : line;
  }).join('\n');

  // 向きの絵が無ければ正面だけ。よその台本の「左」「右」は、正面として読む（向きの絵があれば、後ろの対応表が勝つ）
  const define = `${kindOf(doc) === 'png' ? '【向き定義】\n左: center\n右: center\n' : ''}【配置定義】\n中央: center\n真ん中: center\n${defineText(doc)}`;
  const { talks, errors: unread } = compile(text, define);
  for (const error of unread) trouble(parseInt(error, 10), plain(error.replace(/^\d+行目: /, '')));

  const names = new Map([...faceIds(doc)].map(([name, id]) => [id, name]));
  const scenes = talks.map((talk) => {
    const parts = talk.trigger.split('×');
    const [, draft, number] = parts.findLast((part) => part.startsWith('#'))?.match(/^#(書?)(\d+)$/) ?? [];
    const line = Number(number) || 1;
    const scene = newScene();
    const when = readWhen(parts.filter((part) => !part.startsWith('#')));
    if (when) Object.assign(scene, when, { draft: Boolean(draft) });
    else {
      scene.draft = true;
      trouble(line, 'いつ流すかを読めないので、書きかけにしました（時間帯を一つと、曜日・月・日付のどれか一つが書けます）');
    }

    const walk = createWalk(doc);
    if (kindOf(doc) !== 'vrm' && talk.scenes.some(({ pose }) => pose)) trouble(line, 'この場面のポーズ（「腰に手」など）は、VRM の子だけがとれるので外しました');
    for (const { wait, position, character, base, expression, pose: posed, transition, text: words } of talk.scenes) {
      const now = transition === 'instant';
      if (wait != null) {
        if (wait > LIMITS.wait) trouble(line, 'この場面の「待機」が長すぎるので、10分にしました');
        scene.rows.push({ id: newId(), kind: 'wait', ms: Math.min(wait, LIMITS.wait) });
        continue;
      }
      const who = character === 'empty' || !character ? walk.at[position] : doc.children[Number(character.slice(2)) - 1].id;
      if (character === 'empty') {
        if (!who) continue; // もともと誰もいない
        const row = { id: newId(), kind: 'leave', who, now };
        walk.step(row);
        scene.rows.push(row);
        continue;
      }
      if (!who) {
        trouble(line, `この場面の「${POSITIONS[position]}」には誰もいないので、名前の無い行を飛ばしました`);
        continue;
      }
      const child = childOf(doc, who);
      const usual = walk.expect(who);
      const same = walk.at[position] === who;
      const face = expression
        ? child.faces.find((f) => (f.piece ? f.name === names.get(expression) : f.key === expression))
        : faceOf(child, same ? walk.faceOf(who) : null);
      if (!face) trouble(line, `この場面で、${child.name}に「${names.get(expression)}」の顔が無いので、通常にしました`);
      if (words && [...words].length > LIMITS.words) trouble(line, `この場面に、長すぎる言葉があります。${LIMITS.words}字までで切りました`);
      const asked = base ?? (same ? usual.dir : 'center');
      const dir = canTurn(child, asked) ? asked : 'center';
      const pose = canPose(child) ? posed ?? (same ? usual.pose : USUAL_POSE) : USUAL_POSE;
      const row = newSay(child, {
        face: (face ?? child.faces[0]).key,
        words: cleanWords(words),
        pos: position === usual.pos ? null : position,
        dir: dir === usual.dir ? null : dir,
        pose: pose === usual.pose ? null : pose,
        now,
      });
      walk.step(row);
      scene.rows.push(row);
    }
    if (scene.rows.length > LIMITS.rows) {
      trouble(line, `この場面は長すぎるので、${LIMITS.rows}行までにしました`);
      scene.rows.length = LIMITS.rows;
    }
    return scene;
  }).filter((scene) => scene.rows.length);

  return { scenes, errors: errors.sort((a, b) => a[0] - b[0]).map(([, message]) => message) };
}
