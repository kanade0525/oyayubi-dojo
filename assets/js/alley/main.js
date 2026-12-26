// 路地裏（alley.html）の配線。
//
// このファイルは何か
//   キー入力 → nicola.js（同時打鍵の判定）または romaji.js → engine.js（ゲームの決まり）→ 3D の絵（stage.js・zombies.js）と音
//   をつなぎ、読み込み・タイトル・戦い・結果の画面を切り替える。ゲームの決まりは持たない。
//
// 入力の取り方は検品ライン（game/main.js）と同じ
//   同時打鍵の判定は押した時刻と離した時刻の両方が要るので、練習画面と同じ設定（storage.js の loadSettings）で
//   同じ判定機を作る。オートリピートは無視・IME がオンなら言う・blur で抱えたキーを捨てる。
//   入力方式（親指シフト／ローマ字）の選択も検品ラインと同じ鍵に覚える（ゲームの好みは一つ）。
//
// 語の札
//   3D の中に字を描かず、DOM の札をゾンビの頭の上に重ねる。本文と同じ筆字のまま、くっきり読めるようにするため。
//   位置は毎フレーム zombies.labelAt から受け取って transform で動かす。中身は打った字が変わったときだけ作り直す。
//
// デモ用の入口（?demo=play）
//   画面を目で確かめるためだけの入口。読み込んだらすぐ親指シフトで始め、window.__alley から疑似の打鍵を流せる。
//   URL に demo が無いときは一切走らない。

import { createNicola } from '../nicola.js';
import { createRomaji, romajiKeyOf, spellingsAt } from '../romaji.js';
import { loadLayout, thumbSideOf } from '../layout.js';
import { loadSettings } from '../storage.js';
import { WORDS } from '../game/words.js';
import { keyFor } from '../game/engine.js';
import { createAlley } from './engine.js';
import { WAVES, ADVANCE_MS, GAUGE_MAX } from './plan.js';
import { createStage, STOP_STEP } from './stage.js';
import { createZombies } from './zombies.js';
import { createAlleySfx } from './sfx.js';

const $ = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`alley.html に #${id} が無い`);
  return node;
};
const h = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo');

const el = {
  view: $('view'), labels: $('labels'), hurt: $('hurt'), hud: $('hud'), hudLife: $('hudLife'), hudGauge: $('hudGauge'),
  hudWave: $('hudWave'), hudScore: $('hudScore'), cue: $('cue'), imeWarn: $('imeWarn'),
  scLoading: $('scLoading'), loadText: $('loadText'), scTitle: $('scTitle'), inputPick: $('inputPick'), btnStart: $('btnStart'),
  credit: $('credit'), scResult: $('scResult'), resTitle: $('resTitle'), resScore: $('resScore'), resRows: $('resRows'),
  resGrades: $('resGrades'), resThumb: $('resThumb'), btnAgain: $('btnAgain'), btnBack: $('btnBack'),
};

const settings = loadSettings();
const layout = loadLayout('nicola');
const thumbKeys = {
  left: settings.thumbKeys?.left ?? layout.thumbKeys.left,
  right: settings.thumbKeys?.right ?? layout.thumbKeys.right,
};
const sfx = createAlleySfx();

// 入力方式は検品ラインと同じ鍵（game/main.js の INPUT_KEY）
const INPUT_KEY = 'oyayubi-dojo:gameinput:v1';
const INPUTS = ['nicola', 'romaji'];
function loadInput() {
  try {
    const v = localStorage.getItem(INPUT_KEY);
    return INPUTS.includes(v) ? v : 'nicola';
  } catch {
    return 'nicola';
  }
}
function saveInput(v) {
  try {
    localStorage.setItem(INPUT_KEY, v);
  } catch {
    /* 覚えられなくても、この回はその方式で遊べる */
  }
}
let inputMode = DEMO ? 'nicola' : loadInput();

const PLACE = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

// ---------------------------------------------------------------- 状態

let screen = 'loading';
let stage = null;
let zombies = null;
let game = null;
let nicola = null;
let romaji = null;
let romajiTarget = null;   // ローマ字で狙っているゾンビ（romaji の打ちかけの綴りがどの語のものか）
let playInput = inputMode;
let curT = 0;
let imeUntil = 0;
let lastT = 0;
let endTimer = null;
const tags = new Map();    // ゾンビ id → { node, key }
let hudKey = '';

function show(name) {
  screen = name;
  el.scLoading.hidden = name !== 'loading';
  el.scTitle.hidden = name !== 'title';
  el.scResult.hidden = name !== 'result';
  el.hud.hidden = name !== 'play';
  if (name !== 'play') el.labels.replaceChildren(), tags.clear();
}

function paintInputPick() {
  for (const b of el.inputPick.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.input === inputMode));
}

function buildNicola() {
  return createNicola({
    layout,
    thumbKeys,
    tau: settings.tau ?? 80,
    charTimeout: settings.charTimeout ?? 150,
    thumbTimeout: settings.thumbTimeout ?? 250,
    lenientRelease: settings.lenientRelease !== false,
    continuousShift: settings.continuousShift === true,
    onOutput(result) {
      if (!game || screen !== 'play') return;
      handle(game.input(result, curT), curT);
    },
  });
}

// ---------------------------------------------------------------- 始める・終わる

function begin() {
  sfx.prime();
  clearTimeout(endTimer);
  playInput = inputMode;
  game = createAlley({ words: WORDS, rng: Math.random });
  nicola = playInput === 'nicola' ? buildNicola() : null;
  romaji = playInput === 'romaji' ? createRomaji() : null;
  romajiTarget = null;
  hudKey = '';
  stage.jumpTo(0);
  zombies.setBase(0);
  show('play');
  document.activeElement?.blur?.();
  const t = performance.now();
  handle(game.start(t), t);
}

function toTitle() {
  clearTimeout(endTimer);
  game = null;
  nicola = null;
  romaji = null;
  show('title');
  el.btnStart.focus();
}

function finish(kind) {
  const s = game.summary();
  endTimer = setTimeout(() => {
    el.resTitle.textContent = kind === 'clear' ? '路地を抜けた' : `${PLACE[s.wave - 1] ?? s.wave}つ目の場所で倒れた`;
    el.resScore.textContent = s.score.toLocaleString('ja-JP');
    const rows = [
      ['倒した数', `${s.kills} 体`],
      ['倒した点', `${s.killScore.toLocaleString('ja-JP')} pt`],
      ['評価ボーナス', `${s.gradeScore.toLocaleString('ja-JP')} pt`],
      ['正確さ', `${s.accuracy}%`],
      ['正確さボーナス', kind === 'clear' ? `${s.accuracyBonus.toLocaleString('ja-JP')} pt` : '路地を抜けたときだけ'],
      ['受けた攻撃', `${s.hurts} 回`],
    ];
    if (s.gaugeScore) rows.splice(3, 0, ['ゲージ', `${s.gaugeScore} pt`]);
    el.resRows.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    el.resGrades.textContent = `評価　${['S', 'A', 'B', 'C', 'D', 'E'].map((g) => `${g} ${s.grades[g]}`).join('　')}`;
    if (playInput === 'nicola' && s.shifted) {
      const mean = s.offsets.reduce((a, b) => a + b, 0) / s.offsets.length;
      const dir = Math.abs(mean) < 1 ? 'ほぼ同時' : mean < 0 ? `親指が平均 ${Math.round(-mean)}ms 先行` : `親指が平均 ${Math.round(mean)}ms 遅れ`;
      el.resThumb.textContent = `親指のズレ（参考・点には入れない）　ぴったり ${Math.round((s.perfect / s.shifted) * 100)}%　${dir}`;
    } else {
      el.resThumb.textContent = '';
    }
    show('result');
    el.btnAgain.focus();
  }, kind === 'clear' ? 1200 : 1800);
}

// ---------------------------------------------------------------- 出来事を絵と音へ

function cue(text, ms = 1400) {
  el.cue.textContent = text;
  el.cue.hidden = false;
  clearTimeout(cue.timer);
  cue.timer = setTimeout(() => { el.cue.hidden = true; }, ms);
}

function handle(events, t) {
  if (!events.length) return;
  zombies.handle(events, t);
  for (const e of events) {
    if (e.type === 'hit') sfx.shot();
    else if (e.type === 'miss') sfx.dry();
    else if (e.type === 'kill') {
      sfx.kill();
      if (e.healed) sfx.heal();
      pop(e);
      if (romajiTarget === e.id) { romajiTarget = null; romaji?.reset(); }
    } else if (e.type === 'hurt') {
      sfx.hurt();
      stage.shake(t);
      el.hurt.classList.remove('is-on');
      void el.hurt.offsetWidth;
      el.hurt.classList.add('is-on');
    } else if (e.type === 'wave') {
      zombies.setBase(-e.index * STOP_STEP);
      sfx.wave();
      cue(e.index === WAVES.length - 1 ? '最後の場所' : `${PLACE[e.index]}つ目の場所`);
    } else if (e.type === 'advance') {
      stage.walkTo(e.to, t, ADVANCE_MS);
    } else if (e.type === 'release') {
      romajiTarget = null;
      romaji?.reset();
    } else if (e.type === 'clear' || e.type === 'over') {
      finish(e.type);
    }
  }
}

function pop(e) {
  const tag = tags.get(e.id);
  if (!tag) return;
  const p = h('div', 'a-pop', e.grade);
  p.append(h('small', null, `+${e.points}`));
  p.style.transform = tag.node.style.transform;
  el.labels.append(p);
  setTimeout(() => p.remove(), 950);
}

// ---------------------------------------------------------------- ローマ字

function pressRomaji(ch, t) {
  let z = game.state.zombies.find((x) => x.id === game.state.lockId && x.state !== 'dead');
  if (!z) {
    // 最初のキーで狙う。このキーで始まる綴りを持つ語のうち、一番近いもの
    z = game.lockable().find((x) => spellingsAt(x.chars, 0).some((s) => s.s.startsWith(ch)));
    if (!z) {
      handle(game.input({ kana: null, charCode: 'Romaji', thumb: null, offsetMs: null }, t), t);
      return;
    }
    game.lock(z.id, t);
    romaji.reset();
    romajiTarget = z.id;
  }
  if (romajiTarget !== z.id) { romaji.reset(); romajiTarget = z.id; }
  const res = romaji.press(z.chars, z.typed, ch);
  if (!res.ok) {
    handle(game.input({ kana: null, charCode: 'Romaji', thumb: null, offsetMs: null }, t), t);
    return;
  }
  pressRomaji.keys = (pressRomaji.keys ?? 0) + 1;
  const from = z.typed;
  for (let i = 0; i < res.done; i++) {
    const keys = i === 0 ? pressRomaji.keys : 0;
    pressRomaji.keys = 0;
    handle(game.input({ kana: z.chars[from + i], charCode: 'Romaji', thumb: null, offsetMs: null, keys: keys || undefined }, t), t);
    if (screen !== 'play' || !game) return;
  }
}

/** ローマ字の札に出す、打ちかけと残りの綴り */
function romajiLine(z) {
  const r = createRomaji();
  let out = '';
  for (let pos = z.typed, first = true; pos < z.chars.length; first = false) {
    const hint = first && romajiTarget === z.id ? romaji.hint(z.chars, pos) : r.hint(z.chars, pos);
    if (!hint) break;
    out += hint.rest;
    pos += hint.n;
  }
  return out;
}

// ---------------------------------------------------------------- 毎フレーム

function paintTags(state) {
  const W = innerWidth, H = innerHeight;
  const seen = new Set();
  const placed = [];   // この描画で置いた札の箱。重なったら上へずらす
  for (const z of [...state.zombies].sort((a, b) => b.p - a.p)) {
    if (z.state === 'dead') continue;
    seen.add(z.id);
    let tag = tags.get(z.id);
    if (!tag) {
      tag = { node: h('div', 'a-tag'), key: '' };
      tags.set(z.id, tag);
      el.labels.append(tag.node);
    }
    const locked = state.lockId === z.id;
    const roma = playInput === 'romaji' ? romajiLine(z) : '';
    const key = `${z.typed}|${roma}`;
    if (key !== tag.key) {
      tag.key = key;
      const kana = h('span', 'a-tag__kana');
      z.chars.forEach((c, i) => kana.append(h('span', i < z.typed ? 'is-done' : i === z.typed && locked ? 'is-next' : null, c)));
      const parts = [h('span', 'a-tag__label', z.word.label), kana];
      if (roma) parts.push(h('span', 'a-tag__roma', roma));
      tag.node.replaceChildren(...parts);
    }
    tag.node.classList.toggle('is-near', z.near && !z.warn);
    tag.node.classList.toggle('is-warn', z.warn || z.state === 'attack');
    tag.node.classList.toggle('is-locked', locked);
    const at = zombies.labelAt(z.id, W, H);
    if (!at) { tag.node.style.visibility = 'hidden'; continue; }
    tag.node.style.visibility = '';
    // 近いほど大きく、手前に
    const s = Math.min(1.15, Math.max(0.72, 1.3 - at.d * 0.06));
    // 札どうしが重なったら、遠い方を上へずらす（近い順に置く）
    const w = tag.node.offsetWidth * s, hh = tag.node.offsetHeight * s;
    let y = at.y;
    for (const b of placed.filter((p) => Math.abs(p.x - at.x) < (p.w + w) / 2 + 6)) {
      if (y > b.y - b.h - 6 && y - hh < b.y + 6) y = b.y - b.h - 6;
    }
    placed.push({ x: at.x, y, w, h: hh });
    tag.node.style.transform = `translate(${at.x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(3)})`;
    tag.node.style.zIndex = String(locked ? 1000 : 100 - Math.round(at.d * 5));
  }
  for (const [id, tag] of tags) {
    if (!seen.has(id)) { tag.node.remove(); tags.delete(id); }
  }
}

function paintHud(state) {
  const key = `${state.life}|${state.gauge}|${state.waveIndex}|${state.score}`;
  if (key === hudKey) return;
  hudKey = key;
  const life = [];
  for (let i = 0; i < state.lifeMax; i++) {
    if (i >= Math.max(state.life, 3)) break;
    life.push(h('i', i < state.life ? null : 'is-empty'));
  }
  el.hudLife.replaceChildren(...life);
  el.hudGauge.style.width = `${(state.gauge / GAUGE_MAX) * 100}%`;
  el.hudWave.textContent = `${Math.max(1, state.waveIndex + 1)} / ${state.waves}`;
  el.hudScore.textContent = state.score.toLocaleString('ja-JP');
}

function frame() {
  const t = performance.now();
  const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
  lastT = t;
  if (game && screen === 'play') {
    handle(game.tick(t), t);
    if (game) {
      const st = game.state;
      zombies.update(st, dt, t);
      paintTags(st);
      paintHud(st);
    }
  } else if (zombies) {
    zombies.update({ zombies: [] }, dt, t);
  }
  stage?.render(t);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- 打鍵の受け取り

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (screen === 'title') {
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); begin(); }
    return;
  }
  if (screen === 'result') {
    if (e.key === 'Escape') { e.preventDefault(); toTitle(); }
    return;
  }
  if (screen !== 'play') return;
  if (e.repeat) { e.preventDefault(); return; }
  if (e.isComposing || e.keyCode === 229 || e.key === 'Process') {
    e.preventDefault();
    imeUntil = e.timeStamp + 4000;
    el.imeWarn.hidden = false;
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); toTitle(); return; }
  e.preventDefault();
  curT = e.timeStamp;
  if (imeUntil && e.timeStamp > imeUntil) el.imeWarn.hidden = true;
  if (e.key === 'Backspace') {
    handle(game.release(curT), curT);
    return;
  }
  if (romaji) {
    const ch = romajiKeyOf(e.key);
    if (ch != null) pressRomaji(ch, curT);
    return;
  }
  if (!nicola) return;
  if (thumbSideOf(thumbKeys, e.code) == null && imeUntil && e.timeStamp > imeUntil) el.imeWarn.hidden = true;
  nicola.keyDown(e.code, e.timeStamp);
});

addEventListener('keyup', (e) => {
  if (screen !== 'play' || !nicola) return;
  e.preventDefault();
  curT = e.timeStamp;
  nicola.keyUp(e.code, e.timeStamp);
});
addEventListener('blur', () => { nicola?.reset(); });

el.inputPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-input]');
  if (!b) return;
  inputMode = b.dataset.input;
  saveInput(inputMode);
  paintInputPick();
});
el.btnStart.addEventListener('click', begin);
el.btnAgain.addEventListener('click', begin);
el.btnBack.addEventListener('click', toTitle);

// ---------------------------------------------------------------- 読み込み

// CC BY 4.0 の模型は、題・作者・元の場所・ライセンス・手を加えたことを出す決まり（assets/3d/CREDITS.md に全部ある）
const ZOMBIE_CREDITS = [
  ['Zombie Hazmat', 'LxNazarov', 'https://sketchfab.com/3d-models/zombie-hazmat-49b3b4307f6a4d2386fdb02354158d04'],
  ['.fuse female zombie 1', 'Leonardo Carvalho', 'https://sketchfab.com/3d-models/fuse-female-zombie-1-98415df5d3124381a46ccef5c2e02b71'],
  ['Zombie', 'pxltiger', 'https://sketchfab.com/3d-models/zombie-73ef58af341e46afba1da53366ed79cf'],
  ['Possessed undead', 'giantSwing', 'https://sketchfab.com/3d-models/possessed-undead-7394bdf26d664810b42b83153411cf74'],
  ['Zombie Walk Test', 'OSCAR CREATIVO', 'https://sketchfab.com/3d-models/zombie-walk-test-165fd9342c364216bfdd8c2f1102223c'],
];
{
  const link = (text, href) => Object.assign(h('a', null, text), { href, rel: 'noopener' });
  const zs = ZOMBIE_CREDITS.flatMap(([title, by, href], i) => [i ? '・' : '', link(`«${title}» ${by}`, href)]);
  el.credit.replaceChildren(
    'ゾンビ：', ...zs,
    h('br'), 'ゾンビは Sketchfab の ', link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'), '（動きを付け替え、画像を縮めた）　舞台：Poly Haven（CC0）　動き：Quaternius（CC0）　', link('素材の一覧', 'assets/3d/CREDITS.md'),
  );
}
paintInputPick();
requestAnimationFrame(frame);
try {
  stage = await createStage(el.view, { stops: WAVES.length });
  el.loadText.textContent = 'ゾンビを呼んでいます';
  // ?demo のときだけ、出す模型を ?zombie=ghoul,pale のように絞れる（一体ずつ目で確かめるため）
  const only = DEMO && params.get('zombie');
  zombies = await createZombies(stage, only ? { models: only.split(',') } : {});
  stage.jumpTo(0);
} catch (e) {
  el.loadText.textContent = `読み込めませんでした（${e.message}）`;
  throw e;
}

if (DEMO) {
  // 疑似の打鍵。狙っているゾンビ（無ければ一番近いもの）の次の字を、その字のキーで打ったことにする
  window.__alley = {
    get game() { return game; },
    get zombies() { return zombies; },
    typeNext(offsetMs = -6) {
      const st = game.state;
      const z = st.zombies.find((x) => x.id === st.lockId) ?? st.zombies.filter((x) => x.state !== 'dead').sort((a, b) => b.p - a.p)[0];
      if (!z) return false;
      const kana = z.chars[z.typed];
      const how = keyFor(kana);
      const t = performance.now();
      handle(game.input({ kana, charCode: how.code, thumb: how.thumb, offsetMs: how.thumb ? offsetMs : null }, t), t);
      return true;
    },
  };
  begin();
  window.__ready = true;
} else {
  show('title');
  el.btnStart.focus();
}
