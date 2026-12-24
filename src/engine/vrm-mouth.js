/**
 * VRM の口 — 吹き出しに出てくる文字に合わせて動かす
 *
 * かなは母音の形、「……」や句読点は閉じる。漢字は読みが分からないので、字ごとに決まった形を当てる。
 * 文字送りは話し言葉より速いので、一つの形を少し保ち、間の文字は飛ばす。
 */

import * as THREE from 'three';

const HOLD = 0.13; // 一つの形を保つ秒数（これより早く次の形へ移らない）
const DIP = 0.06; // 同じ形が続く時、いったんすぼめる秒数
const OPEN_SPEED = 24;
const CLOSE_SPEED = 16;
const FACE_SPEED = 9; // 表情の口を引っ込める・戻す速さ
const FACE_MOUTH = 0.8; // 喋っている間、表情の口をどれだけ引っ込めるか

const SHAPES = { a: ['aa', 0.62], i: ['ih', 0.5], u: ['ou', 0.5], e: ['ee', 0.5], o: ['oh', 0.6] };
const NAMES = Object.values(SHAPES).map(([name]) => name);

const KANA = {
  a: 'あかさたなはまやらわがざだばぱぁゃゎ',
  i: 'いきしちにひみりぎじぢびぴぃゐ',
  u: 'うくすつぬふむゆるぐずづぶぷぅゅゔ',
  e: 'えけせてねへめれげぜでべぺぇゑ',
  o: 'おこそとのほもよろをごぞどぼぽぉょ',
};
const VOWEL = new Map(Object.entries(KANA).flatMap(([v, list]) => [...list].map((ch) => [ch, v])));
const UNKNOWN = ['a', 'o', 'i', 'e', 'u'];

/** 文字の口の形。閉じるなら ''、前の形のままなら null */
export function vowelOf(ch) {
  if (/[ーっッ〜～]/.test(ch)) return null;
  // カタカナはひらがなに直して引く
  const kana = ch >= 'ァ' && ch <= 'ヴ' ? String.fromCharCode(ch.charCodeAt(0) - 0x60) : ch;
  if (VOWEL.has(kana)) return VOWEL.get(kana);
  const latin = ch.toLowerCase();
  if ('aiueo'.includes(latin)) return latin;
  if (/[\p{L}\p{N}]/u.test(ch) && kana !== 'ん') return UNKNOWN[ch.codePointAt(0) % 5];
  return '';
}

/** speed: 口の動きの速さ（world.json の mouthSpeed） */
export function createMouth(vrm, speed = 2) {
  const em = vrm.expressionManager;
  const now = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const faces = findFaceMouths(vrm);
  let shape = '';
  let next = null;
  let held = HOLD;
  let dip = 0;
  let speaking = false;
  let level = 0; // 文字によらず「あ」を開く量（setLipSync 用）
  let tucked = 0;

  return {
    /** 文字が一つ出るたびに呼ぶ。喋り終わったら null */
    speak(ch) {
      speaking = ch != null;
      if (!speaking) { next = ''; return; }
      const v = vowelOf(ch);
      if (v != null) next = v;
    },

    setLevel(value) {
      level = value;
    },

    /** faceWeights: 表情名 -> 濃さ。opened: 口の分を切り離せない表情が、すでに口を開けている量 */
    update(dt, faceWeights, opened) {
      if (!em) return;
      held += dt;
      if (next != null && (held * speed >= HOLD || next === '')) {
        if (next) {
          held = 0;
          dip = next === shape ? DIP / speed : 0;
        }
        shape = next;
        next = null;
      }
      dip -= dt;
      const [name, size] = SHAPES[shape] || [];
      tucked += ((speaking || level > 0 ? FACE_MOUTH : 0) - tucked) * (1 - Math.exp(-FACE_SPEED * dt));

      for (const n of NAMES) {
        const goal = n === name ? size * (dip > 0 ? 0.3 : 1) : 0;
        now[n] += (goal - now[n]) * (1 - Math.exp(-(goal > now[n] ? OPEN_SPEED : CLOSE_SPEED) * speed * dt));
        const value = n === 'aa' ? Math.max(now[n], level) : now[n];
        em.setValue(n, value * Math.max(0, 1 - opened));
      }

      for (const [face, parts] of Object.entries(faces)) {
        const w = -(faceWeights[face] || 0) * tucked;
        for (const { mesh, index, weight } of parts) mesh.morphTargetInfluences[index] = w * weight;
      }
    },

    /** その表情の口だけを引っ込められるか */
    canTuck: (face) => !!faces[face]?.length,
  };
}

/** 変形の名前の一覧。VRoid（VRM 0.x）は面ごとに、規格どおりの子は形ごとに名前を持つ */
function morphNames(mesh) {
  const own = mesh.geometry.userData.targetNames;
  if (Array.isArray(own)) return own;
  const names = [];
  for (const [name, index] of Object.entries(mesh.morphTargetDictionary || {})) names[index] = name;
  return names;
}

/**
 * VRoid の表情（Fcl_ALL_Joy など）は、眉・目・口の変形の足し算でできている。
 * 口だけの変形（Fcl_MTH_Joy）を逆向きに足すと、表情から口の分だけを引ける。
 * ほかの作り方の子では見つからないので、何もしない。
 */
function findFaceMouths(vrm) {
  const list = vrm.expressionManager?.expressions || [];
  const used = new Set();
  const key = (mesh, index) => `${mesh.uuid}:${index}`;
  const each = (expression, fn) => {
    for (const bind of expression.binds || []) for (const mesh of bind.primitives || []) fn(mesh, bind.index, bind.weight);
  };
  for (const e of list) each(e, (mesh, index) => used.add(key(mesh, index)));

  const found = {};
  for (const e of list) {
    const parts = [];
    each(e, (mesh, index, weight) => {
      const own = morphNames(mesh)[index];
      if (!own?.includes('Fcl_ALL_')) return;
      const mouth = morphNames(mesh).indexOf(own.replace('Fcl_ALL_', 'Fcl_MTH_'));
      if (mouth >= 0 && !used.has(key(mesh, mouth))) parts.push({ mesh, index: mouth, weight });
    });
    if (parts.length) found[e.expressionName] = parts;
  }
  return found;
}
