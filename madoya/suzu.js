/**
 * 鈴の音 — 店先（mise）と作る頁の、両方の鈴が使う。触った時だけ鳴らす
 *
 * notes: [[高さ, 何秒後], …]。long: 余韻の長さ（秒）。loud: 大きさ
 */
let ac;

export function ring(notes, long = 1.6, loud = 0.1) {
  try {
    ac ??= new (window.AudioContext || window.webkitAudioContext)();
    ac.resume();
    notes.forEach(([pitch, at]) => [1, 2.76, 5.4].forEach((m, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      const t = ac.currentTime + at;
      o.frequency.value = pitch * m;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(loud / (1 + i * 2.2), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + long / (1 + i));
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + long);
    }));
  } catch { /* 音が出せなくても、店は開く */ }
}

/** 鈴紐を引いた時の音 */
export const ringBell = () => ring([[1180, 0], [1320, 0.16], [1180, 0.36]]);
