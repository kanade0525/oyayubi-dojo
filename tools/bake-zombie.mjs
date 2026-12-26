#!/usr/bin/env node
/*
 * ゾンビのモデルに動きを焼き込み、assets/3d/zombies/<名前>.glb に書く。
 * 中身は tools/bake/bake.js（画面なしの Chrome で開く）。ここはサーバーと Chrome を立てて結果を受け取るだけ。
 *
 * 使い方:
 *   node tools/bake-zombie.mjs <名前> <tools/bake/in/ からのモデルの場所> [preset=..] [scheme=..] [height=..]
 *   例) node tools/bake-zombie.mjs hazmat tools/bake/in/sf/zombie_hazmat/scene.gltf height=1.78
 *   いまの 5 体の焼き方（模型は Sketchfab から落とした glTF の zip を tools/bake/in/sf/<名前>/ に展開したもの）:
 *     hazmat … sf/zombie_hazmat/scene.gltf height=1.78
 *     woman  … sf/fuse_female_zombie_1/scene.gltf height=1.63
 *     ghoul  … sf/zombie/scene.gltf scheme=biped height=1.8
 *     undead … sf/possessed_undead/scene.gltf scheme=undead height=1.82
 *     pale   … sf/zombie_walk_test/scene.gltf preset=specgloss height=1.76
 *
 * 入力は tools/bake/in/ に置く（git には入れない）。
 *   - UAL2_Standard.glb … Quaternius «Universal Animation Library 2»（CC0）の Standard 版の Unreal-Godot/ にある glb
 *       https://opengameart.org/content/universal-animation-library-2
 *   - AnimationLibrary_Godot_Standard.glb … 同じく «Universal Animation Library»（CC0）の Godot/ にある glb
 *       https://opengameart.org/content/universal-animation-library
 *   - モデル本体。出所とライセンスは assets/3d/CREDITS.md に書く
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, relative } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const [name, model, ...rest] = process.argv.slice(2);
if (!name || !model) {
  console.error('使い方: node tools/bake-zombie.mjs <名前> <モデルの場所> [preset=..] [scheme=..] [height=..]');
  process.exit(1);
}
if (!existsSync(join(ROOT, model))) throw new Error(`モデルが無い: ${model}`);
for (const f of ['UAL2_Standard.glb', 'AnimationLibrary_Godot_Standard.glb']) {
  if (!existsSync(join(ROOT, 'tools/bake/in', f))) throw new Error(`動きの集が無い: tools/bake/in/${f}（取り方はこのファイルの冒頭）`);
}

// glb に埋め込まれた画像を、glb の隣のファイル（<名前>/<番号>.jpg）に出す。
// GLTFLoader は埋め込みの画像を blob: の URL で読む（ImageBitmapLoader なら fetch）。CSP の connect-src は
// 'self' とランキング API だけで blob: を許していないので、埋め込みのままだと画像が読めない。
// 別のファイルにすればサイトの中の URL なので、CSP を広げずに済む
function splitImages(buf, name) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('glb でない');
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
  const imageViews = new Set();
  const images = [];
  for (const [i, im] of (gltf.images || []).entries()) {
    if (im.bufferView == null) continue;
    const bv = gltf.bufferViews[im.bufferView];
    const ext = im.mimeType === 'image/png' ? 'png' : im.mimeType === 'image/jpeg' ? 'jpg' : null;
    if (!ext) throw new Error(`知らない画像の形式: ${im.mimeType}`);
    const uri = `${name}/${i}.${ext}`;
    images.push({ uri, bytes: Buffer.from(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)) });
    imageViews.add(im.bufferView);
    delete im.bufferView;
    im.uri = uri;
  }
  // 画像の分を抜いて、残りの bufferView を詰め直す（4 バイト境界）
  const keep = [];
  const remap = new Map();
  const parts = [];
  let off = 0;
  for (const [i, bv] of gltf.bufferViews.entries()) {
    if (imageViews.has(i)) continue;
    const pad = (4 - (off % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    parts.push(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
    remap.set(i, keep.length);
    keep.push({ ...bv, byteOffset: off });
    off += bv.byteLength;
  }
  gltf.bufferViews = keep;
  for (const a of gltf.accessors || []) {
    if (a.bufferView != null) a.bufferView = remap.get(a.bufferView);
    if (a.sparse) { a.sparse.indices.bufferView = remap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = remap.get(a.sparse.values.bufferView); }
  }
  for (const v of [...(gltf.accessors || []).map((a) => a.bufferView), ...keep.map((b) => b.buffer)]) {
    if (v === undefined) throw new Error('bufferView の付け替えに漏れがある');
  }
  const newBin = Buffer.concat([...parts, Buffer.alloc((4 - (off % 4)) % 4)]);
  gltf.buffers = [{ byteLength: newBin.length }];
  let js = Buffer.from(JSON.stringify(gltf), 'utf8');
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + js.length + 8 + newBin.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  return { glb: Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(newBin.length, 0x004e4942), newBin]), images };
}

function findChrome() {
  const cands = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const cache = join(homedir(), '.cache/puppeteer/chrome');
  if (existsSync(cache)) for (const d of readdirSync(cache)) cands.push(join(cache, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'));
  const hit = cands.find((c) => c && existsSync(c));
  if (!hit) throw new Error('Chrome が見つからない（CHROME= で場所を渡せる）');
  return hit;
}

const port = 8600 + Math.floor(Math.random() * 300);
const server = spawn(process.execPath, [join(ROOT, 'scripts/dev-server.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => server.stdout.once('data', res));

const prof = mkdtempSync(join(tmpdir(), 'bake-'));
const chrome = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const quit = (code) => { chrome.kill(); server.kill(); process.exit(code); };
try {
  const devPort = await new Promise((res, rej) => {
    let b = '';
    const t = setTimeout(() => rej(new Error('Chrome が起動しない')), 20000);
    chrome.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(t); res(m[1]); } });
  });
  const targets = await (await fetch(`http://127.0.0.1:${devPort}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type !== 'warning') console.log('  ', m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown') console.log('  例外:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
  await send('Runtime.enable');
  const qs = new URLSearchParams({ src: `/${relative(ROOT, resolve(ROOT, model))}` });
  for (const kv of rest) { const [k, v] = kv.split('='); qs.set(k, v); }
  await send('Page.navigate', { url: `http://localhost:${port}/tools/bake-zombie.html?${qs}` });
  const t0 = Date.now();
  while (!(await ev('window.__ready === true'))) {
    if (Date.now() - t0 > 180000) throw new Error('焼き込みが 3 分で終わらない');
    await new Promise((r) => setTimeout(r, 300));
  }
  const err = await ev('window.__error || null');
  if (err) throw new Error(err);
  const b64 = await ev('window.__out');
  const dir = join(ROOT, 'assets/3d/zombies');
  mkdirSync(dir, { recursive: true });
  const { glb, images } = splitImages(Buffer.from(b64, 'base64'), name);
  rmSync(join(dir, name), { recursive: true, force: true });
  if (images.length) mkdirSync(join(dir, name));
  for (const im of images) writeFileSync(join(dir, im.uri), im.bytes);
  writeFileSync(join(dir, `${name}.glb`), glb);
  console.log(`書いた: assets/3d/zombies/${name}.glb（${glb.length} バイト）と画像 ${images.length} 枚（${images.reduce((a, b) => a + b.bytes.length, 0)} バイト）`);
  quit(0);
} catch (e) {
  console.error('失敗:', e.message);
  quit(1);
}
