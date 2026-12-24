/**
 * VRM の絵（テクスチャ）のメモリを抑える
 *
 * VRoid の子は一人で 100〜250MB ぶんの絵を持つ。iPhone は使いすぎた頁を落とすので、
 * 画面に対して大きすぎる絵は読む時に縮め、描画の係へ渡し終えた元の絵はすぐ捨てる。
 * VRM のファイルには触らない。
 */

/** 読み込みの途中で、長い辺が limit を超える絵を縮める（GLTFLoader の register に渡す） */
export function shrinkTextures(limit) {
  return (parser) => {
    const loader = parser.textureLoader;
    if (loader.isImageBitmapLoader) {
      const load = loader.load.bind(loader);
      loader.load = (url, onLoad, onProgress, onError) => load(
        url,
        (image) => { shrink(image, limit).then(onLoad, onError); },
        onProgress,
        onError,
      );
    }
    return { name: 'KITSUNE_shrink_textures' };
  };
}

async function shrink(image, limit) {
  const scale = limit / Math.max(image.width, image.height);
  if (scale >= 1) return image;
  try {
    const small = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * scale)),
      resizeHeight: Math.max(1, Math.round(image.height * scale)),
      resizeQuality: 'high',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    image.close();
    return small;
  } catch {
    return image; // 縮め方を知らないブラウザでは、元の大きさのまま
  }
}

/** 絵を描画の係へ渡し終えて、元の絵を捨てる */
export function uploadTextures(gltf, renderer) {
  const textures = new Set();
  gltf.scene.traverse((obj) => {
    for (const material of [obj.material || []].flat()) {
      const uniforms = Object.values(material.uniforms || {}).map((u) => u?.value);
      for (const value of [...Object.values(material), ...uniforms]) if (value?.isTexture) textures.add(value);
    }
  });
  for (const texture of textures) if (texture.image) renderer.initTexture(texture);

  for (const texture of textures) texture.image?.close?.();
  closeImages(gltf);
}

/** 読み込みの控えに残っている元の絵を捨てる。どの材質にも使われなかった絵も、ここに残る */
export function closeImages(gltf) {
  for (const item of gltf.parser.associations.keys()) if (item?.isTexture) item.image?.close?.();
}
