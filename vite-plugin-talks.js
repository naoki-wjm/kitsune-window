/**
 * vite-plugin-talks — talks/ テキストから scenario/ JSON を自動生成
 *
 * public/worlds/{world}/talks/ にテキストファイルを配置すると、
 * ビルド時・dev時に scenario/*.json を自動生成する。
 *
 * 構成:
 *   talks/define.txt     — 世界観定義（キャラ・表情・向き・配置）
 *   talks/morning.txt    — シナリオ（ファイル名がそのままJSONファイル名になる）
 *   talks/*.txt          — 複数ファイル対応
 *
 * 変換の中身は src/engine/talks.js。
 * scenarioManifestPlugin より前に登録すること。
 */

import { resolve, basename } from 'path';
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import './src/engine/talks.js';

// ===== プラグイン本体 =====
export default function talksCompilerPlugin() {
  let worldsDir;

  function compileTalks() {
    if (!existsSync(worldsDir)) return;
    let totalFiles = 0;

    for (const world of readdirSync(worldsDir, { withFileTypes: true })) {
      if (!world.isDirectory()) continue;
      const talksDir = resolve(worldsDir, world.name, 'talks');
      if (!existsSync(talksDir)) continue;

      // define.txt を読む
      const definePath = resolve(talksDir, 'define.txt');
      if (!existsSync(definePath)) {
        console.warn(`[talks] ${world.name}: define.txt が見つかりません、スキップ`);
        continue;
      }
      const define = readFileSync(definePath, 'utf-8');

      // scenario/ ディレクトリ確保
      const scenarioDir = resolve(worldsDir, world.name, 'scenario');
      if (!existsSync(scenarioDir)) mkdirSync(scenarioDir, { recursive: true });

      // talks/*.txt を変換
      const txtFiles = readdirSync(talksDir)
        .filter(f => f.endsWith('.txt') && f !== 'define.txt')
        .sort();

      for (const txtFile of txtFiles) {
        const text = readFileSync(resolve(talksDir, txtFile), 'utf-8');
        const { talks, errors } = globalThis.kitsuneTalks.compile(text, define);

        if (errors.length > 0) {
          console.warn(`[talks] ${world.name}/${txtFile}:`);
          for (const e of errors) console.warn(`  ${e}`);
        }

        if (talks.length > 0) {
          const jsonName = basename(txtFile, '.txt') + '.json';
          const outPath = resolve(scenarioDir, jsonName);
          writeFileSync(outPath, JSON.stringify(talks, null, 2) + '\n');
          totalFiles++;
        }
      }
    }

    if (totalFiles > 0) {
      console.log(`[talks] ${totalFiles} ファイル生成`);
    }
  }

  return {
    name: 'talks-compiler',
    buildStart() {
      worldsDir = resolve(process.cwd(), 'public/worlds');
      compileTalks();
    },
    configureServer(server) {
      worldsDir = resolve(process.cwd(), 'public/worlds');
      compileTalks();
      // talks/ 内のファイル変更を監視
      server.watcher.on('all', (event, path) => {
        if (path.includes('/talks/') && path.endsWith('.txt')) {
          compileTalks();
        }
      });
    },
  };
}
