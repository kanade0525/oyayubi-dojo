#!/usr/bin/env node
/*
 * ゾンビのモデルに動きを焼き込み、assets/3d/zombies/<名前>.glb に書く。
 * 中身は tools/bake/bake.js（画面なしの Chrome で開く）。ここはサーバーと Chrome を立てて結果を受け取るだけ。
 *
 * 使い方:
 *   node tools/bake-zombie.mjs <名前> <tools/bake/in/ からのモデルの場所> [preset=..] [scheme=..] [height=..]
 *   例) node tools/bake-zombie.mjs city tools/bake/in/mcz/InfectedCityMan.fbx preset=mcz
 *
 * 入力は tools/bake/in/ に置く（git には入れない）。
 *   - UAL2_Standard.glb … Quaternius «Universal Animation Library 2»（CC0）の Standard 版の Unreal-Godot/ にある glb
 *       https://opengameart.org/content/universal-animation-library-2
 *   - AnimationLibrary_Godot_Standard.glb … 同じく «Universal Animation Library»（CC0）の Godot/ にある glb
 *       https://opengameart.org/content/universal-animation-library
 *   - モデル本体。出所とライセンスは assets/3d/CREDITS.md に書く
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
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
  const out = join(ROOT, 'assets/3d/zombies', `${name}.glb`);
  mkdirSync(join(ROOT, 'assets/3d/zombies'), { recursive: true });
  writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(`書いた: ${relative(ROOT, out)}`);
  quit(0);
} catch (e) {
  console.error('失敗:', e.message);
  quit(1);
}
