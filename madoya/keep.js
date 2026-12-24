/**
 * 書きかけをしまっておく — このブラウザの中（自動）と、控えのファイル（手で）
 *
 * どちらも同じ形（doc.js の toJSON）で、素材は別にしまう。戻す時は、素材をもう一度調べ直す。
 */

import { fromJSON, LIMITS, piecesOf, toJSON } from './doc.js';
import { readPiece, Refusal } from './child.js';
import { readZip, writeZip } from './zip.js';

/** しまってある素材（File など）から組み直す係。同じ札の素材は一度だけ読む */
function rebuild(json, fileOf) {
  const pieces = new Map();
  return fromJSON(json, async (id) => {
    if (typeof id !== 'string') throw new Refusal('控えの中に、読めない所があります。');
    if (!pieces.has(id)) {
      const file = fileOf(id);
      if (!file) throw new Refusal('控えの中に、足りないファイルがあります。');
      pieces.set(id, { ...await readPiece(file), id });
    }
    return pieces.get(id);
  });
}

// ===== ブラウザの中 =====

const wait = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const settled = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = () => reject(tx.error ?? new Error('しまえませんでした'));
});

export class Elsewhere extends Error {} // 別のタブが先に書きかえた

export function createKeep() {
  let opening = null;
  let known = 0; // この頁が最後に読み書きした版。違っていれば、別のタブが書いている
  let stored = new Set(); // しまい終えた素材の札

  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('madoya', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('doc');
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('しまう場所を開けません'));
    }).catch((err) => { opening = null; throw err; });
    return opening;
  };

  /** 確かめてから書く。別のタブが書いた後なら、何も変えずに Elsewhere */
  async function write(work) {
    const db = await open();
    const tx = db.transaction(['doc', 'files'], 'readwrite');
    const done = settled(tx);
    done.catch(() => {});
    const [docs, files] = [tx.objectStore('doc'), tx.objectStore('files')];
    const now = await wait(docs.get('now'));
    if ((now?.version ?? 0) !== known) {
      tx.abort();
      throw new Elsewhere();
    }
    work(docs, files);
    await done;
  }

  return {
    /** しまってあれば、組み直した中身を返す。無ければ null */
    async load() {
      const db = await open();
      const tx = db.transaction(['doc', 'files']);
      const store = tx.objectStore('files');
      const [now, ids, files] = await Promise.all([
        wait(tx.objectStore('doc').get('now')), wait(store.getAllKeys()), wait(store.getAll()),
      ]);
      known = now?.version ?? 0;
      stored = new Set(ids);
      if (!now?.json) return null;
      const byId = new Map(ids.map((id, i) => [id, files[i]]));
      return rebuild(now.json, (id) => {
        const file = byId.get(id);
        return file && new File([file.bytes], `${file.name}.${file.ext}`);
      });
    },

    async save(doc) {
      const json = toJSON(doc);
      const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
      const fresh = await Promise.all([...pieces.values()].filter(({ id }) => !stored.has(id))
        .map(async ({ id, blob, name, ext }) => [id, { bytes: await blob.arrayBuffer(), name, ext }]));
      const version = known + 1 + Math.floor(Math.random() * 1e6); // 別のタブと同じ番号にならないように
      await write((docs, files) => {
        for (const id of stored) if (!pieces.has(id)) files.delete(id);
        for (const [id, file] of fresh) files.put(file, id);
        docs.put({ version, json }, 'now');
      });
      known = version;
      stored = new Set(pieces.keys());
    },

    /** 全部消す。別のタブが何を書いていても消す */
    async clear() {
      const db = await open();
      const tx = db.transaction(['doc', 'files'], 'readwrite');
      const done = settled(tx);
      const version = known + 1 + Math.floor(Math.random() * 1e6);
      tx.objectStore('files').clear();
      tx.objectStore('doc').put({ version }, 'now');
      await done;
      known = version;
      stored = new Set();
    },
  };
}

// ===== 控えのファイル =====

const NOTE = 'hikae.json';

export async function writeBackup(doc) {
  const pieces = [...new Map(piecesOf(doc).map((piece) => [piece.id, piece])).values()];
  const names = new Map(pieces.map((piece, i) => [piece.id, `files/${i + 1}.${piece.ext}`]));
  const json = JSON.stringify({ ...toJSON(doc), files: pieces.map(({ id, name }) => ({ id, at: names.get(id), name })) }, null, 1);
  return writeZip([
    { name: NOTE, data: new TextEncoder().encode(json) },
    ...await Promise.all(pieces.map(async ({ id, blob }) => ({ name: names.get(id), data: new Uint8Array(await blob.arrayBuffer()) }))),
  ]);
}

export async function readBackup(file) {
  const bad = 'この控えは読めませんでした。壊れているか、この頁の控えではないようです。';
  if (file.size > 2 ** 31) throw new Refusal(bad);
  let json;
  let files;
  try {
    files = await readZip(new Uint8Array(await file.arrayBuffer()), { maxFiles: LIMITS.children * (LIMITS.faces + 1) * 12 + 200, maxBytes: 2 ** 31 });
  } catch (err) {
    console.warn('控えを読めません', err);
    throw new Refusal(bad);
  }
  // 綴じ直されると、フォルダが一つ増えることがある
  const top = [...files.keys()].find((name) => name === NOTE || name.endsWith(`/${NOTE}`))?.slice(0, -NOTE.length);
  if (top == null) {
    if ([...files.keys()].some((name) => name.endsWith('worlds/mado/world.json'))) {
      throw new Refusal('これは、書き出した窓です。読み込めるのは「控えを書き出す」で作った方です。');
    }
    throw new Refusal(bad);
  }
  try {
    json = Object(JSON.parse(new TextDecoder().decode(files.get(top + NOTE))));
  } catch {
    throw new Refusal(bad);
  }
  const listed = new Map((Array.isArray(json.files) ? json.files : []).map(Object)
    .filter(({ id, at }) => typeof id === 'string' && typeof at === 'string').map((one) => [one.id, one]));
  return rebuild(json, (id) => {
    const one = listed.get(id);
    const data = one && files.get(top + one.at);
    return data && new File([data], `${typeof one.name === 'string' ? one.name : ''}.x`);
  });
}
