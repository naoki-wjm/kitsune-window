/**
 * VRM の中の絵を、ブラウザの中で WebP にする（slim.js の imagesToWebp に渡す）
 *
 * 普通に canvas へ描くと、透けた所の色が捨てられて、髪や服の縁に黒ずみが出る。
 * 色（透けていない事にした絵）と透け方を別々に書き出し、一つの WebP につなぐ。透け方は劣化しない。
 */

const QUALITY = 0.9;

/** 色だけを取り出す係。透け方を無視して、書いてある色をそのまま写す */
function createColorCopier() {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const shader = (type, source) => {
    const made = gl.createShader(type);
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform highp sampler2D picture;
    uniform int tall;
    out vec4 color;
    void main() { color = vec4(texelFetch(picture, ivec2(int(gl_FragCoord.x), tall - 1 - int(gl_FragCoord.y)), 0).rgb, 1.0); }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.disable(gl.DITHER);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  return {
    /** 写した canvas を返す。扱えない大きさなら null */
    copy(image) {
      const { width, height } = image;
      if (Math.max(width, height) > limit) return null;
      Object.assign(canvas, { width, height });
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) return null;
      gl.viewport(0, 0, width, height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.uniform1i(gl.getUniformLocation(program, 'tall'), height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return gl.getError() ? null : canvas;
    },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/** WebP として書き出す。書き出せないブラウザでは null */
async function webp(canvas, quality) {
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  return blob.type === 'image/webp' ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** WebP の中の箱。名前 -> 中身 */
function boxes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = new Map();
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    found.set(String.fromCharCode(...bytes.subarray(at, at + 4)), bytes.subarray(at + 8, at + 8 + size));
    at += 8 + size + (size & 1);
  }
  return found;
}

/** 色の箱と、透け方の箱を、一つの WebP にする */
function join(color, alpha, width, height) {
  const head = new Uint8Array(10);
  head[0] = 0x10; // 透ける所がある、の印
  [width - 1, height - 1].forEach((n, i) => { for (let k = 0; k < 3; k++) head[4 + i * 3 + k] = (n >> (8 * k)) & 255; });
  const parts = [['VP8X', head], ['ALPH', alpha], ['VP8 ', color]];
  const total = parts.reduce((n, [, data]) => n + 8 + data.length + (data.length & 1), 12);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const name = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  name(0, 'RIFF');
  view.setUint32(4, total - 8, true);
  name(8, 'WEBP');
  let at = 12;
  for (const [title, data] of parts) {
    name(at, title);
    view.setUint32(at + 4, data.length, true);
    out.set(data, at + 8);
    at += 8 + data.length + (data.length & 1);
  }
  return out;
}

async function shrinkOne({ bytes, mimeType, data }, copier) {
  const image = await createImageBitmap(new Blob([bytes], { type: mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const { width, height } = image;
    const flat = new OffscreenCanvas(width, height);
    flat.getContext('2d').drawImage(image, 0, 0);
    const whole = await webp(flat, QUALITY);
    if (!whole) return null;
    const alpha = boxes(whole).get('ALPH');
    if (!alpha && boxes(whole).has('VP8L')) return null; // 透け方だけを取り出せない書き方。色を壊すより、そのままに
    if (data && alpha) return null;

    const canvas = copier.copy(image);
    if (!canvas) return null;
    const made = [];
    if (!alpha) {
      const exact = await webp(canvas, 1);
      if (boxes(exact).has('VP8L')) made.push(exact); // 劣化なしで書けたか
    }
    if (!data) { // 凹凸など、色ではない絵は、劣化なしだけ
      const lossy = await webp(canvas, QUALITY);
      const color = boxes(lossy).get('VP8 ');
      if (color) made.push(alpha ? join(color, alpha, width, height) : lossy);
    }
    const best = made.sort((a, b) => a.length - b.length)[0];
    return best && best.length < bytes.length ? best : null;
  } finally {
    image.close();
  }
}

/** 絵の一覧を WebP にして、番号 -> 中身 で返す。変えない方がよい絵は入れない */
export async function toWebp(images, onStep = () => {}) {
  const made = new Map();
  const copier = createColorCopier();
  if (!copier) return made;
  try {
    for (const [i, image] of images.entries()) {
      onStep(i + 1, images.length);
      try {
        const small = await shrinkOne(image, copier);
        if (small) made.set(image.index, small);
      } catch (err) {
        console.warn('この絵は、そのまま残します', image.index, err);
      }
    }
  } finally {
    copier.destroy();
  }
  return made;
}

/** 見本の絵（窓には映らない）を小さくする */
export async function shrinkThumbnail(bytes, mimeType) {
  const image = await createImageBitmap(new Blob([bytes], { type: mimeType }));
  const scale = Math.min(1, 256 / Math.max(image.width, image.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return { bytes: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()), mimeType: 'image/png' };
}
