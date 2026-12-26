/**
 * 書き出す世界を作る係 — 設定・台本・名前の対応表・案内
 */

import { anyTurns, FRAMES, homesOf, isCrowd, kindOf, picturesOf, plainRoom, TURNS } from './doc.js';
import { defineText, faceIds, idOf, scriptText } from './script.js';

/** 背景・額縁・壁。はじめのままの所は書かない（窓の決まりに任せる） */
function roomConfig(room, address) {
  const plain = plainRoom();
  const put = (spot, name) => room[spot] && address(room[spot], `${name}.${room[spot].ext}`, 'room');
  const frame = {
    ...(room.frame ? { image: put('frame', 'frame') } : {
      ...(FRAMES[room.width].size && { width: FRAMES[room.width].size }),
      ...(room.frameColor !== plain.frameColor && { color: room.frameColor }),
    }),
    ...(room.wall && { tile: put('wall', 'wall') }),
    ...(room.wallColor !== plain.wallColor && { tileColor: room.wallColor }),
  };
  return {
    ...(room.back && { background: { image: put('back', 'background'), mode: room.mode } }),
    ...(Object.keys(frame).length && { frame }),
  };
}

/** 瞬きと口パク */
function partsConfig({ parts = {} }, name, address) {
  const put = (part) => parts[part] && address(parts[part], `${name}-${part}.${parts[part].ext}`);
  const [shut, half, mouth] = ['shut', 'half', 'open'].map(put);
  const blink = [half, shut, shut && half].filter(Boolean);
  return {
    ...(blink.length && { blink, blinkFrameMs: blink.length > 1 ? 70 : 130 }),
    ...(mouth && { mouth }),
  };
}

/** 待つ間の窓と、窓の印。見本の窓では使わない */
function doorConfig({ waiting, face, icon }, address) {
  return {
    waiting: waiting !== 'none' && waiting, // 絵や VRM が届くまで、窓を閉めておく
    ...(waiting === 'mist' && face && { waitingFace: address(face, `face.${face.ext}`, 'room') }),
    ...(icon && { icon: address(icon, `icon.${icon.ext}`, 'room') }),
    standFirst: true,
  };
}

/** 窓の設定。address(素材, 書き出す時の名前, 置くフォルダ) が、素材の住所を答える。title は、書き出す時だけ */
export function worldConfig(doc, address, title) {
  const homes = homesOf(doc);
  const ids = faceIds(doc);
  const turning = kindOf(doc) === 'png' && anyTurns(doc);
  const characters = {};
  for (const child of doc.children) {
    const id = idOf(doc, child);
    const home = homes.get(child.id);
    if (child.piece.kind === 'vrm') {
      characters[id] = { home, model: address(child.piece, `${id}.vrm`), ...(child.usual !== 'down' && { usualPose: child.usual }) };
      continue;
    }
    const pictures = picturesOf(doc, child);
    const [usual, ...others] = child.faces;
    const put = (look, name) => {
      const { piece, height, margin } = pictures.get(look.key);
      return { base: address(piece, `${name}.${piece.ext}`), height, margin, ...partsConfig(look, name, address) };
    };
    /** その向きの立ち姿と、表情ごとの絵。横向きの「通常」が無ければ、無い所は正面の絵で補う */
    const side = (dir) => {
      const turned = dir && usual.turns?.[dir];
      const made = turned ? put(turned, `${id}-${dir}`) : put(usual, id);
      const faces = others.flatMap((face) => {
        const label = ids.get(face.name);
        const turn = dir && face.turns?.[dir];
        if (turn) return [[label, put(turn, `${id}-${label}-${dir}`)]];
        return turned ? [] : [[label, put(face, `${id}-${label}`)]];
      });
      return { ...made, ...(faces.length && { pictures: Object.fromEntries(faces) }) };
    };
    const sides = Object.keys(TURNS).filter((dir) => child.faces.some((face) => face.turns?.[dir]));
    // 向き別に書いた子は、裏返らない。だれかが横を向ける窓では、向けない子もこの書き方にする
    characters[id] = turning
      ? { home, bases: { center: side(), ...Object.fromEntries(sides.map((dir) => [dir, side(dir)])) } }
      : { home, ...side() };
  }
  return {
    ...(title && { name: title, ...doorConfig(doc.room, address) }),
    type: kindOf(doc),
    onlyCast: true, // 場面が替わる時、出番の無い子は帰る
    newestOnTop: true, // 吹き出しが重なったら、あとから喋った方が手前
    ...roomConfig(doc.room, address),
    characters,
    talks: ['talks/talks.txt'],
  };
}

/** ホーム画面に置いた時の名前と絵。icon: 窓の印を選んでいない時の絵（Blob） */
async function homeFiles(doc, title, icon) {
  const { wallColor } = doc.room;
  const draw = async (side) => {
    const img = await createImageBitmap(doc.room.icon?.blob ?? icon);
    const canvas = new OffscreenCanvas(side, side);
    const pen = canvas.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    pen.fillStyle = wallColor; // 透けたままだと、iPhone では黒くなる
    pen.fillRect(0, 0, side, side);
    const size = side * (doc.room.icon ? 0.8 : 1); // 端末が角を丸く切るので、選んだ絵は少し内側に
    pen.drawImage(img, (side - size) / 2, (side - size) / 2, size, size);
    img.close();
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  };
  const icons = await Promise.all([192, 512].map(async (side) => ({ name: `home-${side}.png`, side, data: await draw(side) })));
  const manifest = {
    name: title,
    short_name: [...title].slice(0, 12).join(''),
    start_url: './',
    scope: './',
    display: 'standalone',
    theme_color: wallColor,
    background_color: wallColor,
    icons: icons.map(({ name, side }) => ({ src: name, sizes: `${side}x${side}`, type: 'image/png' })),
  };
  return [
    { name: 'manifest.webmanifest', data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`) },
    ...icons.map(({ name, data }) => ({ name, data })),
  ];
}

const README = (kind) => `狐の窓

■ 開き方
このフォルダの中身を全部、形を変えずに、自分のサイトなどに上げてください。
上げた場所の住所を開くと、窓が開きます。
index.html を手元でダブルクリックしただけでは、窓は開きません（案内が出ます）。

■ 言葉を増やす
worlds/mado/talks/talks.txt を開くと、台本が入っています。書き方もその中にあります。
書き足して保存し、そのファイルだけを置き直せば、次に窓を開いた時から流れます。
ほかのファイルを作り直す必要はありません。
書き間違えた行は飛ばされ、残りはそのまま流れます。
場面がいくつかある時は、一分ほどおきに、その時の時間帯などに合う物から選ばれます。

■ ホーム画面に置く
スマホで窓を開いて、iPhone なら共有のボタンから「ホーム画面に追加」、
Android ならブラウザのメニューから「ホーム画面に追加」を選ぶと、アプリのように開けます。
見る時は、ネットにつながっている必要があります。

■ 気をつけること
公開した窓の${kind === 'vrm' ? ' VRM ' : '絵'}と台本のファイルは、見に来た人が保存しようと思えばできます。
ほかの人が作った子の時は、公開してよいか、先に作者の利用規約を確かめてください。

■ 中身
index.html と assets … 窓の本体
worlds/mado … あなたの世界（子・台本・背景や額縁・設定）
icon-192.png・waiting-fox.png … はじめから付いている、窓の印と、待つ間に顔を出す狐
manifest.webmanifest・home-192.png・home-512.png … スマホのホーム画面に置いた時の、名前と絵
licenses.txt … 窓の本体が使っている部品の利用条件
`;

/** 書き出す世界のファイル。[{ name, data }]。文字の物は、手元の道具で開いて読めるよう、印（BOM）と CRLF を付ける */
export async function worldFiles(doc, icon) {
  const forNotepad = (text) => new TextEncoder().encode(`\uFEFF${text.replace(/\n/g, '\r\n')}`);
  const pieces = new Map();
  const address = (piece, name, folder = 'characters') => {
    pieces.set(`${folder}/${name}`, piece);
    return `${folder}/${name}`;
  };
  const title = `${doc.children.slice(0, 3).map((child) => child.name).join('と')}${isCrowd(doc) ? 'たち' : ''}の窓`;
  const config = worldConfig(doc, address, title);
  return [
    { name: 'readme.txt', data: forNotepad(README(kindOf(doc))) },
    { name: 'worlds/mado/world.json', data: new TextEncoder().encode(`${JSON.stringify(config, null, 2)}\n`) },
    { name: 'worlds/mado/talks/define.txt', data: forNotepad(defineText(doc)) },
    { name: 'worlds/mado/talks/talks.txt', data: forNotepad(scriptText(doc)) },
    ...await homeFiles(doc, title, icon),
    ...await Promise.all([...pieces].map(async ([name, { blob }]) => (
      { name: `worlds/mado/${name}`, data: new Uint8Array(await blob.arrayBuffer()) }
    ))),
  ];
}
