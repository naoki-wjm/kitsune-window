import './style.css';
import { createPlaces } from './engine/places.js';
import { createWindow } from './engine/window.js';
import { loadTalks } from './engine/load-talks.js';

const params = new URLSearchParams(location.search);
const world = params.get('world') || 'example';
const places = createPlaces(world);

/** 頁の側（PWA の manifest と、端末の枠の色）をワールドに合わせる */
function dressPage(config) {
  const manifestLink = document.querySelector('link[rel="manifest"]');
  if (manifestLink) manifestLink.href = places.site(`manifest-${world}.json`);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && config.themeColor) themeMeta.content = config.themeColor;
}

async function init() {
  const config = await (await fetch(places.world('world.json'))).json();
  dressPage(config);

  // ?timeslot= と ?talk= は、時間帯とトークを固定するテスト用
  await createWindow(document.getElementById('app'), {
    config,
    talks: () => loadTalks(places, config),
    places,
    timeSlot: params.get('timeslot'),
    talkId: params.get('talk'),
  }).ready;
}

init().catch((err) => console.error(err));

// Service Worker 登録
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(places.site('sw.js')).catch(() => {});
}
