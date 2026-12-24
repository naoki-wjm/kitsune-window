/**
 * 「見本から始める」 — アリス・ボブ・キャロルと、その台本
 *
 * 絵も台本も、窓の見本の世界（worlds/example）の物をそのまま使う。台詞を直す時は、そちらの talks/talks.txt だけを直す。
 * 絵は三人とも左向き。元の世界と同じく、裏返した物を右向きに使う（和服の子ではないので、裏返しても合わせは崩れない）。
 */

import '../src/engine/talks.js';
import source from 'virtual:sample-talks'; // worlds/example/talks/talks.txt（vite-plugin-madoya.js が渡す）
import { mirrored, readPiece } from './child.js';
import { addChild, addFace, cleanWords, newDoc, setTurn } from './doc.js';
import { readScript } from './script.js';

const CAST = { アリス: 'alice', ボブ: 'bob', キャロル: 'carol' };
const FACES = { 通常: 'base', 笑顔: 'smile' };

/** 元の世界の言い方を、この頁の言い方に。絵が左向きなので、「左向き」がこの頁の「正面」（いつもの絵） */
const TEXT = source.replaceAll('：左向き：', '：正面：').replaceAll('：右向き：', '：右：');

/** 見本の三人が立っている、新しい中身を作る。worlds: 窓の世界の置き場の住所 */
export async function sampleDoc(worlds) {
  const fetchPiece = async (who, face, name) => {
    const res = await fetch(new URL(`example/characters/${who}/${face}.png`, worlds));
    if (!res.ok) throw new Error(`見本の絵を受け取れませんでした（${res.status}）`);
    const piece = await readPiece(new File([await res.blob()], `${name}.png`));
    return { piece, right: await mirrored(piece) };
  };
  const cast = await Promise.all(Object.entries(CAST).map(([name, who]) => Promise.all([
    fetchPiece(who, FACES.通常, name), fetchPiece(who, FACES.笑顔, '笑顔'),
  ])));

  const doc = newDoc();
  for (const [usual, smile] of cast) {
    const child = addChild(doc, usual.piece);
    const smiling = addFace(doc, child, smile.piece);
    setTurn(doc, child, child.faces[0], 'right', usual.right);
    setTurn(doc, child, smiling, 'right', smile.right);
    child.size = 'small'; // 胸から上の絵なので、ふつうの大きさだと、三人の肩がぶつかる
    child.sample = true;
  }
  doc.scenes = readScript(doc, TEXT).scenes;
  return doc;
}

let lines = null;
/** 見本のままの台詞か（鈴紐は、自分で書いた分だけを数える） */
export function isSampleWords(words) {
  lines ??= new Set(globalThis.kitsuneTalks.compile(TEXT, `【キャラクター定義】\n${Object.entries(CAST).map((one) => one.join(': ')).join('\n')}
【表情定義】\n通常: normal\n笑顔: smile\n【向き定義】\n正面: center\n右: right\n【配置定義】\n左: left\n中: center\n右: right`)
    .talks.flatMap((talk) => talk.scenes).filter((row) => row.text).map((row) => cleanWords(row.text)));
  return lines.has(cleanWords(words));
}
