/**
 * vite-plugin-madoya — 書き出しに入れる「窓の本体」を組み立てて、窓屋さんの頁に持たせる
 *
 * madoya/window/ を、どこに置いても動く形（相対の base）で別に組み、madoya/body/ として一緒に出す。
 * npm run build 一回で済み、dev でも同じ物を配る。
 *
 *   madoya/body/files.json … 中身の一覧 [{ as: zip の中での名前, file: 置いてある名前, size }]
 *
 * public/ は丸ごと写さず、下の EXTRAS に書いた物だけを入れる（個人の世界やキャラを混ぜない）。
 * html は .txt を付けて置く。サーバーが頁だと思って手を加えたり、住所を書き換えたりするのを避けるため。
 */

import { build } from 'vite';
import { resolve, dirname } from 'path';
import { existsSync, readdirSync, readFileSync } from 'fs';

const EXTRAS = ['icon-192.png', 'waiting-fox.png'];

/** 書き出す窓は VRM と立ち絵だけ。Live2D の部品は入れない */
const withoutLive2D = {
  name: 'madoya-without-live2d',
  enforce: 'pre',
  resolveId: (id) => (id.endsWith('/stage-live2d.js') ? 'no-live2d' : null),
  load: (id) => (id === 'no-live2d'
    ? 'export function createLive2DStage() { throw new Error("この窓は Live2D に対応していません"); }'
    : null),
};

async function buildBody(root) {
  const { output } = await build({
    configFile: false,
    root: resolve(root, 'madoya/window'),
    base: './',
    publicDir: false,
    logLevel: 'warn',
    plugins: [withoutLive2D],
    build: { write: false, chunkSizeWarningLimit: 1000 },
  });

  const files = output.map((item) => ({ as: item.fileName, source: Buffer.from(item.code ?? item.source) }));
  for (const name of EXTRAS) files.push({ as: name, source: readFileSync(resolve(root, 'public', name)) });
  files.push({ as: 'licenses.txt', source: Buffer.from(licenses(output)) });

  const body = files.map(({ as, source }) => ({ as, file: as.endsWith('.html') ? `${as}.txt` : as, source }));
  const list = body.map(({ as, file, source }) => ({ as, file, size: source.length }));
  return [...body, { file: 'files.json', source: Buffer.from(JSON.stringify(list, null, 1)) }];
}

/** 本体に入っている他の人の部品の、利用条件の写し（配る時に添える決まり） */
function licenses(output) {
  const found = new Map();
  for (const id of output.flatMap((item) => Object.keys(item.modules || {}))) {
    const at = id.replace(/\\/g, '/').match(/^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (!at || found.has(at) || !existsSync(`${at}/package.json`)) continue;
    const { name, version, license } = JSON.parse(readFileSync(`${at}/package.json`, 'utf-8'));
    const file = readdirSync(at).find((f) => /^licen[sc]e/i.test(f));
    if (!file) console.warn(`[madoya] ${name}: 利用条件の文が見つかりません（${license}）`);
    found.set(at, `${name} ${version} (${license})\n\n${file ? readFileSync(`${at}/${file}`, 'utf-8').trim() : ''}\n`);
  }
  return `この窓は、次の部品を使っています。\n\n${[...found.values()].join('\n----------------------------------------\n\n')}`;
}

const TYPES = { js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png' };

const SAMPLE_TALKS = 'virtual:sample-talks';

export default function madoyaPlugin() {
  let root;

  return {
    name: 'madoya',
    configResolved(config) { root = config.root; },

    // 作る頁に、見本の世界の台本を渡す。public/ の物は、頁から直に読み込めない
    resolveId: (id) => (id === SAMPLE_TALKS ? `\0${SAMPLE_TALKS}` : null),
    load(id) {
      if (id !== `\0${SAMPLE_TALKS}`) return null;
      const file = resolve(root, 'public/worlds/example/talks/talks.txt');
      this.addWatchFile(file);
      return `export default ${JSON.stringify(readFileSync(file, 'utf-8').replace(/\r\n?/g, '\n'))};`;
    },

    async generateBundle() {
      const files = await buildBody(root);
      for (const { file, source } of files) this.emitFile({ type: 'asset', fileName: `madoya/body/${file}`, source });
      console.log(`[madoya] 窓の本体 ${files.length - 1} ファイル`);
    },

    configureServer(server) {
      let made = null; // 頁が取りに来た時に組む。元が変わったら組み直す
      const dirs = ['src', 'madoya/window'].map((d) => resolve(root, d).replace(/\\/g, '/'));
      server.watcher.on('all', (event, path) => {
        if (dirs.some((dir) => dirname(path).replace(/\\/g, '/').startsWith(dir))) made = null;
      });
      server.middlewares.use(async (req, res, next) => {
        const file = req.url?.match(/^\/madoya\/body\/([^?]+)/)?.[1];
        if (!file) return next();
        try {
          made ??= buildBody(root);
          const found = (await made).find((f) => f.file === file);
          if (!found) { res.statusCode = 404; res.end('none'); return; }
          res.setHeader('Content-Type', TYPES[file.split('.').pop()] || 'text/plain; charset=utf-8');
          res.end(found.source);
        } catch (err) {
          made = null;
          next(err);
        }
      });
    },
  };
}
