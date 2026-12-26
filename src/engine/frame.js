/**
 * 額縁の絵の、内側の縁を測る係
 *
 * 額縁は絵ごとに太さも形も違うので、透けている所を絵から読む。吹き出しが額縁の下に隠れないようにするため。
 * 縁とみなすのは、窓の端から LIMIT までの物だけ。まん中を横切る桟や、大きな飾りは気にしない。
 * 測れない絵（読めない・透けた所が無い）では null を返し、額縁が無い時と同じに扱う。
 */

const GRID = 200; // 縦横をこの数に分けて見る
const LIMIT = GRID * 0.2;
const SOLID = 128; // これより濃ければ、隠れるとみなす（影やぼかしは数えない）
const PERCENT = 100 / GRID;

export async function readFrame(url) {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    return measure(img);
  } catch (err) {
    console.warn('額縁の絵の縁を測れませんでした', err);
    return null;
  }
}

function measure(img) {
  const canvas = Object.assign(document.createElement('canvas'), { width: GRID, height: GRID });
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  // 窓に重ねる時と同じく、縦横の比を保って、まん中に収める（window.css の contain）
  const width = img.naturalWidth || GRID;
  const height = img.naturalHeight || GRID;
  const scale = GRID / Math.max(width, height);
  pen.drawImage(img, (GRID - width * scale) / 2, (GRID - height * scale) / 2, width * scale, height * scale);
  const { data } = pen.getImageData(0, 0, GRID, GRID);
  const solid = (x, y) => data[(y * GRID + x) * 4 + 3] >= SOLID;

  /** 端から内へ見て、いちばん内側の濃い所まで。LIMIT の所まで濃い列は、縁の太さが分からないので 0 */
  const edge = (at) => {
    if (at(LIMIT)) return 0;
    for (let i = LIMIT - 1; i >= 0; i--) if (at(i)) return i + 1;
    return 0;
  };
  const steps = Array.from({ length: GRID }, (_, i) => i);
  const left = steps.map((y) => edge((i) => solid(i, y)));
  const right = steps.map((y) => edge((i) => solid(GRID - 1 - i, y)));
  const top = steps.map((x) => edge((i) => solid(x, i)));
  if (![left, right, top].some((list) => list.some(Boolean))) return null;

  const thickest = (list, from, to) => Math.max(0, ...list.slice(
    Math.max(0, Math.floor(from / PERCENT)), Math.max(1, Math.ceil(to / PERCENT)),
  )) * PERCENT;

  // どれも、窓の幅に対する %
  return {
    /** 下から bottom〜top の高さで、隠れない横の範囲 [左, 右] */
    sides: (bottom, upper) => [thickest(left, 100 - upper, 100 - bottom), 100 - thickest(right, 100 - upper, 100 - bottom)],
    /** 横が from〜to の所で、上から隠れる分 */
    top: (from, to) => thickest(top, from, to),
  };
}
