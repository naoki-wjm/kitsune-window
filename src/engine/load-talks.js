/**
 * 台本を取りに行く係
 *
 * world.json に "talks": ["talks/talks.txt"] があれば、台本の文字ファイルをそのまま読む（組み立て直しは要らない）。
 * 日本語の名前は、台本と同じフォルダの define.txt で引く。
 * 無ければ、変換済みの scenario/*.json を manifest.json の順に読む。
 *
 * 文字ファイルの方は、読めない行やファイルがあっても、そこを飛ばして残りを返す。飛ばした所は console に出す。
 */

import './talks.js';

export async function loadTalks(places, config) {
  const talks = Array.isArray(config.talks)
    ? await readTexts(places, config.talks)
    : await readCompiled(places);
  console.log(`トーク読み込み完了: ${talks.length}件`);
  return talks;
}

async function readCompiled(places) {
  const readJSON = async (path) => (await fetch(places.world(path))).json();
  const talks = [];
  for (const file of await readJSON('manifest.json')) {
    const data = await readJSON(`scenario/${file}`);
    if (Array.isArray(data)) talks.push(...data);
  }
  return talks;
}

async function readTexts(places, files) {
  const talks = [];
  for (const file of files) {
    try {
      const [text, define] = await Promise.all([
        readText(places.world(file)),
        readText(places.world(file.replace(/[^/]*$/, 'define.txt'))),
      ]);
      const read = globalThis.kitsuneTalks.compile(text, define);
      for (const error of read.errors) console.warn(`台本 ${file} ${error}`);
      talks.push(...read.talks);
    } catch (err) {
      console.warn(`台本 ${file} を読めませんでした`, err);
    }
  }
  return talks;
}

async function readText(url) {
  const res = await fetch(url, { cache: 'no-cache' }); // 書き足した分が、すぐ出るように
  // 無いファイルの代わりに頁そのものが返ってくることがある
  if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) {
    throw new Error(`${url} がありません（${res.status}）`);
  }
  return decode(new Uint8Array(await res.arrayBuffer()));
}

/** 手元の道具で保存し直すと、文字の種類が変わることがある。UTF-8 で読めなければ、昔ながらの日本語として読む */
function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}
