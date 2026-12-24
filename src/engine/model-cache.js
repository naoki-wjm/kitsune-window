/**
 * 大きなモデルを端末に覚えておく
 *
 * 二回目からは「変わっていないか」だけをサーバーに聞き、同じなら覚えている方を使う。
 * 差し替えられていれば取り直す。つながらない時も、覚えている方で開く。
 * 覚える場所を使えないブラウザや設定では、毎回取りに行くだけで、動きは変わらない。
 */

const STORE = 'kitsune-models'; // sw.js の片づけの対象から外してある
const KEEP = 12; // 覚えておく数。古い物から忘れる

/** モデルの中身を ArrayBuffer で返す。signal で受け取りを途中でやめられる */
export async function fetchModel(url, signal) {
  const store = await openStore(url);
  const kept = await store?.match(url).catch(() => undefined);
  if (kept && await isFresh(url, kept, signal)) {
    try {
      return await kept.arrayBuffer();
    } catch { /* 読めなければ取り直す */ }
  }

  const res = await fetch(url, { signal });
  const type = res.headers.get('content-type') || '';
  // 無いファイルの代わりに頁そのものが返ってくることがある
  if (!res.ok || type.includes('text/html')) throw new Error(`${url} を読み込めませんでした（${res.status}）`);
  if (store && markOf(res)) remember(store, url, res.clone());
  return res.arrayBuffer();
}

async function openStore(url) {
  if (!globalThis.caches || !/^https?:$/.test(new URL(url, location.href).protocol)) return null;
  return caches.open(STORE).catch(() => null);
}

/** 中身が変わったかを見分ける印。無ければ覚えない（古いままになるのを防ぐ） */
function markOf(res) {
  const tag = res.headers.get('etag')?.replace(/^W\//, '');
  if (tag) return tag;
  const date = res.headers.get('last-modified');
  return date ? `${date} ${res.headers.get('content-length')}` : null;
}

async function isFresh(url, kept, signal) {
  let res;
  try {
    res = await fetch(url, { method: 'HEAD', cache: 'no-cache', signal });
  } catch {
    return true; // つながらない
  }
  return res.ok && markOf(res) === markOf(kept);
}

async function remember(store, url, res) {
  try {
    await store.delete(url); // 入れ直して、新しい順に並べる
    await store.put(url, res);
    const keys = await store.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await store.delete(old);
  } catch { /* 置き場所が足りない時は、覚えずに進む */ }
}
