/**
 * 空の時間帯 — 窓の外の空の色を、季節の日の出と日の入りに合わせる
 *
 * 台本の時間帯（trigger.js の getTimeSlot）とは別。台本の朝は一年中 5 時から 10 時、夕方は 18 時から 22 時で、空だけが季節で動く。
 * 台本の中で空に合わせて流れるのは、【朝焼け】と【夕焼け】だけ（glowNow）。
 * 朝の空は、日の出の 1 時間前から 3 時間後まで（冬はおよそ 6 時から 10 時、夏は 4 時前から 8 時前）。
 * 夕焼けは、日の入りの 45 分前から 1 時間後まで。その後は夜の空になる。昼と午後の区切りは、台本と同じ 14 時。
 *
 * 見る人の居場所は尋ねない。日本のまん中あたり（北緯 35 度・東経 135 度）の空として数える。
 */

const LATITUDE = 35;
const DAWN = { before: 1, after: 3 };
const DUSK = { before: 0.75, after: 1 };
const SUNRISE = { before: 1, after: 0.75 }; // 台本の【朝焼け】。朝の空の色はこの後も続くが、空が焼けるのは日の出の前後だけ

/** その日の日の出と日の入り。時刻を小数で返す（16.9 なら 16 時 54 分ごろ） */
export function sunOf(date) {
  const day = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - new Date(date.getFullYear(), 0, 0)) / 86400000);
  const rad = Math.PI / 180;
  const tilt = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365) * rad; // 太陽の高さの、季節の傾き
  const b = (2 * Math.PI * (day - 81)) / 364;
  const drift = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60; // 南中が正午からずれる分
  const half = Math.acos((Math.sin(-0.833 * rad) - Math.sin(LATITUDE * rad) * Math.sin(tilt)) / (Math.cos(LATITUDE * rad) * Math.cos(tilt)));
  return { rise: 12 - drift - half / rad / 15, set: 12 - drift + half / rad / 15 };
}

/** 台本の【朝焼け】【夕焼け】の間なら 'sunrise'・'sunset'。どちらでもなければ null */
export function glowNow(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60;
  const { rise } = sunOf(date);
  if (hour >= rise - SUNRISE.before && hour < rise + SUNRISE.after) return 'sunrise';
  return getSkySlot(date) === 'evening' ? 'sunset' : null;
}

export function getSkySlot(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60;
  const { rise, set } = sunOf(date);
  if (hour < rise - DAWN.before) return 'deep_night';
  if (hour < rise + DAWN.after) return 'morning';
  if (hour < 14) return 'noon';
  if (hour < set - DUSK.before) return 'afternoon';
  if (hour < set + DUSK.after) return 'evening';
  return 'night';
}
