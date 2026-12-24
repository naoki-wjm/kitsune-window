/**
 * 素材の場所を答える係 — 窓が読むファイルの住所は、全部ここに聞く
 *
 * 返すのは、そのまま使える完成した住所。blob: や https: で始まる住所を渡されたら、触らずに返す。
 * 窓の置き場は Vite の base で決まる（"./" で組めば、どの階層に置いてもよい）。root を渡すとそちらが優先。
 *
 * キャラクター素材は worlds/{world}/characters/ に置く。world.json の sharedCharacters: true の時だけ、
 * そこに無い子を共有の置き場（characters/）から探す。
 */

const isFull = (path) => /^([a-z][a-z\d+.-]*:|\/\/)/i.test(path);
const under = (root) => (path) => (isFull(path) ? path : new URL(path, root).href);

export function createPlaces(world, root) {
  const home = new URL(root ?? (import.meta.env.BASE_URL || '/'), document.baseURI);
  // base が本番の住所でも、設定・台本・背景は、いま開いている頁と同じ所から読む
  const page = root ? home : new URL(home.pathname, document.baseURI);

  const asset = under(home);
  return {
    /** 窓の置き場の一番上にある物（manifest・sw.js） */
    site: under(page),
    /** ワールドの設定・台本・背景・額縁 */
    world: under(new URL(`worlds/${world}/`, page)),
    /** エンジンとキャラクターの素材 */
    asset,
    /** キャラクター定義の住所を全部完成させた、設定の写しを返す */
    characters: (worldConfig) => resolveCharacters(worldConfig, asset, under(new URL(`worlds/${world}/`, home))),
  };
}

async function resolveCharacters(worldConfig, shared, local) {
  const resolved = JSON.parse(JSON.stringify(worldConfig));

  // 全員ぶん同時に確かめる（一人ずつだと、遠い回線では人数ぶん待つ）
  await Promise.all(Object.values(resolved.characters || {}).map(async (def) => {
    applyPath(def);
    const useShared = resolved.sharedCharacters === true && !(await existsIn(local, def));
    mapPaths(def, useShared ? shared : local);
  }));

  return resolved;
}

/** その子の素材がワールドの中にあるか */
async function existsIn(local, def) {
  const path = def.model || def.base || Object.values(def.bases || {})[0]?.base;
  if (!path || isFull(path)) return false;
  try {
    const res = await fetch(local(path), { method: 'HEAD' });
    // SPA フォールバック対策: text/html が返ったら実ファイルではない
    return res.ok && !(res.headers.get('content-type') || '').includes('text/html');
  } catch {
    return false; // つながらない時は共有の置き場へ
  }
}

/** path（その子の素材の共通の頭）を、各素材の住所に展開する */
function applyPath(def) {
  const head = def.path;
  if (!head) return;
  delete def.path;

  if (def.bases) {
    // 向き別モード: 向きの側に path がなければ、親の path を使う
    for (const dirDef of Object.values(def.bases)) {
      if (!dirDef.path) dirDef.path = head;
      applyPath(dirDef);
    }
    return;
  }
  mapPaths(def, (path) => (isFull(path) ? path : head + path));
}

/** キャラクター定義にある素材の住所を、全部 to に通す */
function mapPaths(def, to) {
  const one = (path) => (path ? to(path) : path);
  for (const key of ['model', 'base', 'mouth']) if (def[key]) def[key] = one(def[key]);
  if (def.blink) def.blink = def.blink.map(one);
  for (const [name, frames] of Object.entries(def.expressionBlink || {})) def.expressionBlink[name] = frames.map(one);
  for (const [name, path] of Object.entries(def.expressionMouth || {})) def.expressionMouth[name] = one(path);
  for (const [name, overlays] of Object.entries(def.expressions || {})) {
    // PNG は画像の一覧。Live2D の表情名（文字列）やパラメータ（オブジェクト）は住所ではない
    if (Array.isArray(overlays)) def.expressions[name] = overlays.map(one);
  }
  for (const picture of Object.values(def.pictures || {})) mapPaths(picture, to);
  for (const dirDef of Object.values(def.bases || {})) mapPaths(dirDef, to);
}
