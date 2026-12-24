/**
 * 空の時間帯 — 窓の外の空の色を、季節の日の入りに合わせる
 *
 * 台本の時間帯（trigger.js の getTimeSlot）とは別。台本の夕方は一年中 18 時から 22 時で、空だけが季節で動く。
 * 台本の中で空に合わせて流れるのは、【夕焼け】だけ。
 * 夕焼けは、日の入りの 45 分前から 1 時間後まで。その後は夜の空になる。朝と昼の区切りは、台本と同じ。
 *
 * 見る人の居場所は尋ねない。日本のまん中あたり（北緯 35 度・東経 135 度）の空として数える。
 */

const LATITUDE = 35;
const BEFORE = 0.75;
const AFTER = 1;

/** その日の日の入り。時刻を小数で返す（16.9 なら 16 時 54 分ごろ） */
export function sunsetOf(date) {
  const day = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - new Date(date.getFullYear(), 0, 0)) / 86400000);
  const rad = Math.PI / 180;
  const tilt = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365) * rad; // 太陽の高さの、季節の傾き
  const b = (2 * Math.PI * (day - 81)) / 364;
  const drift = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60; // 南中が正午からずれる分
  const half = Math.acos((Math.sin(-0.833 * rad) - Math.sin(LATITUDE * rad) * Math.sin(tilt)) / (Math.cos(LATITUDE * rad) * Math.cos(tilt)));
  return 12 - drift + half / rad / 15;
}

export function getSkySlot(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < 5) return 'deep_night';
  if (hour < 10) return 'morning';
  if (hour < 14) return 'noon';
  const sunset = sunsetOf(date);
  if (hour < sunset - BEFORE) return 'afternoon';
  if (hour < sunset + AFTER) return 'evening';
  return 'night';
}
