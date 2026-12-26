#!/usr/bin/env node
/*
 * three.js を assets/vendor/three/ に同梱し直す。
 *
 * なぜ同梱か
 *   このサイトは CDN を使わない（CSP で外の script を止めている）。npm install もしない。
 *   だから three.js は配布物（npm の tarball）から必要なファイルだけを写して持つ。
 *
 * なぜ import を書き換えるか
 *   three.js の addons は `import ... from 'three'` と裸の名前で読む。ブラウザでこれを解くには
 *   import map（インラインの <script type="importmap">）が要り、CSP の script-src にハッシュを足すことになる。
 *   写すときに 'three' を相対パスへ書き換えておけば、import map 無しで素の ES modules のまま読める。
 *
 * 使い方（three の tarball を展開した package/ を渡す）:
 *   curl -sL https://registry.npmjs.org/three/-/three-<版>.tgz | tar xz -C /tmp
 *   node tools/vendor-three.mjs /tmp/package
 *
 * 写すのは ADDONS に挙げたファイルと、それが相対パスで読むファイル（たどって全部）。
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'assets/vendor/three');
const ADDONS = [
  'loaders/GLTFLoader.js',
  'loaders/HDRLoader.js',
  'utils/SkeletonUtils.js',
  'postprocessing/EffectComposer.js',
  'postprocessing/RenderPass.js',
  'postprocessing/UnrealBloomPass.js',
  'postprocessing/OutputPass.js',
  // 動きを焼き込む道具（tools/bake-zombie.html）だけが使う。ゲームの画面は読まない
  'exporters/GLTFExporter.js',
  'loaders/FBXLoader.js',
];

const pkg = process.argv[2];
if (!pkg || !existsSync(join(pkg, 'package.json'))) {
  console.error('three の tarball を展開した package/ の場所を渡す: node tools/vendor-three.mjs /tmp/package');
  process.exit(1);
}
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'addons'), { recursive: true });
for (const f of ['three.module.js', 'three.core.js']) {
  writeFileSync(join(OUT, f), readFileSync(join(pkg, 'build', f)));
}
writeFileSync(join(OUT, 'LICENSE'), readFileSync(join(pkg, 'LICENSE')));
writeFileSync(join(OUT, 'VERSION'), `${version}\n`);

// import 文（行頭の import / export ... from）だけを見る。JSDoc の使い方の例にも from 'three/addons/...' があるが、
// それはコメントの中なので書き換えない
const IMPORT_RE = /^(\s*(?:import|export)\b[^;]*?\bfrom\s*)'([^']+)'/gm;
const done = new Set();
const queue = [...ADDONS];
while (queue.length) {
  const rel = queue.shift();
  if (done.has(rel)) continue;
  done.add(rel);
  const src = join(pkg, 'examples/jsm', rel);
  if (!existsSync(src)) throw new Error(`three ${version} に ${rel} が無い`);
  const dst = join(OUT, 'addons', rel);
  const toCore = relative(dirname(dst), join(OUT, 'three.module.js'));
  const text = readFileSync(src, 'utf8').replace(IMPORT_RE, (m, head, spec) => {
    if (spec === 'three') return `${head}'${toCore.startsWith('.') ? toCore : `./${toCore}`}'`;
    if (spec.startsWith('.')) {
      queue.push(join(dirname(rel), spec).replaceAll('\\', '/'));
      return m;
    }
    throw new Error(`${rel} が想定外のものを読む: ${spec}`);
  });
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, text);
}
console.log(`three ${version}: ${done.size} 個の addon を ${relative(ROOT, OUT)} に写した`);
