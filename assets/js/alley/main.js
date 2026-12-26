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
// 難しさ
//   タイトル画面で選び、localStorage に覚える（LEVEL_KEY）。数値は plan.js の DIFFICULTY。既定は «ふつう»。
//   自己ベストは難しさと入力方式ごとに覚える（BEST_KEY）。違う条件の点を比べても意味がないから。
//
// 撃ったときの手応え
//   一打ごとに銃声・閃光・弾の筋・血・カメラの反動（stage.kick）。語を打ち切った止めの一発は、どれも一段強くする。
//   狙ったゾンビの胸には狙いの印を出す。ライフが残り一つになったら、心音と画面の縁の脈で知らせる。
//
// 画質とフレームレート
//   タイトル画面で選び、localStorage に覚える（VIEW_KEY）。フレームレートは上限で、画面の書き換えの速さ
//   （60Hz・120Hz など）より速くはならない。120Hz の画面で «上限なし» にすると、60 の倍の回数を描く。
//   遊んでいないとき（読み込み・タイトル・結果）は、後ろの路地をゆっくり描くだけでよいので IDLE_FPS に落とす。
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
import { WAVES, ADVANCE_MS, GAUGE_MAX, DIFFICULTY } from './plan.js';
import { createStage, STOP_STEP, QUALITY } from './stage.js';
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
  view: $('view'), labels: $('labels'), hurt: $('hurt'), reticle: $('reticle'), danger: $('danger'), hudStreak: $('hudStreak'),
  levelPick: $('levelPick'), levelNote: $('levelNote'), resBest: $('resBest'), hud: $('hud'), hudLife: $('hudLife'), hudGauge: $('hudGauge'),
  qualityPick: $('qualityPick'), fpsPick: $('fpsPick'), soundPick: $('soundPick'),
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

// 難しさと自己ベスト（上の «難しさ»）
const LEVEL_KEY = 'oyayubi-dojo:alley-level:v1';
const BEST_KEY = 'oyayubi-dojo:alley-best:v1';
function loadLevel() {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return v in DIFFICULTY ? v : 'normal';
  } catch {
    return 'normal';
  }
}
function saveLevel(v) {
  try {
    localStorage.setItem(LEVEL_KEY, v);
  } catch {
    /* 覚えられなくても、この回はその難しさで遊べる */
  }
}
function loadBest() {
  try {
    const got = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
    return got && typeof got === 'object' ? got : {};
  } catch {
    return {};
  }
}
/** 自己ベストを比べて、超えたら覚える。前の自己ベスト（無ければ null）を返す */
function recordBest(key, score) {
  const best = loadBest();
  const prev = Number.isFinite(best[key]) ? best[key] : null;
  if (prev == null || score > prev) {
    best[key] = score;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(best));
    } catch {
      /* 覚えられなくても、結果の画面には出す */
    }
  }
  return prev;
}
let level = DEMO ? (params.get('level') in DIFFICULTY ? params.get('level') : 'normal') : loadLevel();

// 画質とフレームレート（上の «画質とフレームレート»）
const VIEW_KEY = 'oyayubi-dojo:alley-view:v1';
const FPS_CAPS = { 30: '30', 60: '60', 0: '上限なし' };
const IDLE_FPS = 20;
function loadView() {
  const v = { quality: 'mid', fps: 60 };
  try {
    const got = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
    if (got && QUALITY[got.quality]) v.quality = got.quality;
    if (got && String(got.fps) in FPS_CAPS) v.fps = Number(got.fps);
  } catch {
    /* 壊れた値は捨てて既定で遊ぶ（覚えた好みが読めないだけで、遊ぶのに困らない） */
  }
  return v;
}
function saveView() {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    /* 覚えられなくても、この回はその設定で遊べる */
  }
}
const view = loadView();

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
  if (name !== 'play') {
    el.labels.replaceChildren();
    tags.clear();
    el.reticle.hidden = true;
    el.danger.classList.remove('is-beat');
  }
}

function paintInputPick() {
  for (const b of el.inputPick.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.input === inputMode));
}

function paintLevelPick() {
  for (const b of el.levelPick.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.level === level));
  el.levelNote.textContent = DIFFICULTY[level].note;
}

function paintSoundPick() {
  for (const b of el.soundPick.querySelectorAll('button')) b.setAttribute('aria-checked', String((b.dataset.sound === 'on') === sfx.on));
}

function paintViewPick() {
  for (const b of el.qualityPick.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.quality === view.quality));
  for (const b of el.fpsPick.querySelectorAll('button')) b.setAttribute('aria-checked', String(Number(b.dataset.fps) === view.fps));
}

// 選ぶボタンは QUALITY と FPS_CAPS から作る（選べる値と覚える値を一か所にする）
el.qualityPick.replaceChildren(...Object.entries(QUALITY).map(([k, q]) => {
  const b = h('button', null, q.label);
  Object.assign(b, { type: 'button' });
  b.dataset.quality = k;
  b.setAttribute('role', 'radio');
  return b;
}));
el.levelPick.replaceChildren(...Object.entries(DIFFICULTY).map(([k, d]) => {
  const b = h('button', null, d.label);
  Object.assign(b, { type: 'button' });
  b.dataset.level = k;
  b.setAttribute('role', 'radio');
  return b;
}));
el.fpsPick.replaceChildren(...[30, 60, 0].map((n) => {
  const b = h('button', null, FPS_CAPS[n]);
  Object.assign(b, { type: 'button' });
  b.dataset.fps = String(n);
  b.setAttribute('role', 'radio');
  return b;
}));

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
  painAt.clear();
  moanAt.clear();
  clearTimeout(endTimer);
  playInput = inputMode;
  game = createAlley({ words: WORDS, rng: Math.random, level });
  zombies.reset();
  heartAt = 0;
  lockShown = null;
  nicola = playInput === 'nicola' ? buildNicola() : null;
  romaji = playInput === 'romaji' ? createRomaji() : null;
  romajiTarget = null;
  hudKey = '';
  streakShown = 0;
  el.hudStreak.textContent = '';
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
    const prev = DEMO ? null : recordBest(`${s.level}:${playInput}`, s.score);
    const isNew = !DEMO && (prev == null || s.score > prev);
    el.resBest.textContent = DEMO ? '' : prev == null ? '初めての記録' : isNew ? `自己ベスト更新（前は ${prev.toLocaleString('ja-JP')} pt）` : `自己ベスト ${prev.toLocaleString('ja-JP')} pt`;
    el.resBest.classList.toggle('is-new', isNew && prev != null);
    const rows = [
      ['難しさ', `${DIFFICULTY[s.level].label}・${playInput === 'nicola' ? '親指シフト' : 'ローマ字'}`],
      ['倒した数', `${s.kills} 体`],
      ['倒した点', `${s.killScore.toLocaleString('ja-JP')} pt`],
      ['評価ボーナス', `${s.gradeScore.toLocaleString('ja-JP')} pt`],
      ['正確さ', `${s.accuracy}%`],
      ['正確さボーナス', kind === 'clear' ? `${s.accuracyBonus.toLocaleString('ja-JP')} pt` : '路地を抜けたときだけ'],
      ['受けた攻撃', `${s.hurts} 回`],
    ];
    if (s.gaugeScore) rows.splice(4, 0, ['ゲージ', `${s.gaugeScore} pt`]);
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

// 撃たれたゾンビがうめく間隔の下限（ms）。毎発うめくと声が途切れなく続いてうるさい
const PAIN_GAP = 650;
const painAt = new Map();   // ゾンビ id → 最後にうめいた時刻
const moanAt = new Map();   // ゾンビ id → 次に迫りながらうめく時刻

function handle(events, t) {
  if (!events.length) return;
  zombies.handle(events, t);
  for (const e of events) {
    const pos = e.id != null ? zombies.where(e.id) : null;
    if (e.type === 'hit') {
      sfx.shot(e.done);
      stage.kick(t, e.done ? 1.8 : 1);
      if (pos) {
        sfx.impact(pos);
        if (!e.done && t - (painAt.get(e.id) ?? -1e9) > PAIN_GAP && Math.random() < 0.45) {
          painAt.set(e.id, t);
          sfx.pain(pos);
        }
      }
    } else if (e.type === 'miss') sfx.dry();
    else if (e.type === 'lock') {
      sfx.lock();
      lockShown = null;   // 印を出し直して、絞り込む動きを見せる
    }
    else if (e.type === 'attack') {
      if (pos) sfx.attack(pos);
    } else if (e.type === 'warn') {
      // 攻撃の手前まで来た。すぐうめかせて、近いことを耳でも知らせる
      if (pos) { sfx.moan(pos); moanAt.set(e.id, t + 2500 + Math.random() * 2500); }
    } else if (e.type === 'kill') {
      if (pos) sfx.kill(pos);
      moanAt.delete(e.id);
      painAt.delete(e.id);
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
      sfx.steps(ADVANCE_MS);
      sfx.reload();
    } else if (e.type === 'release') {
      sfx.release();
      romajiTarget = null;
      romaji?.reset();
    } else if (e.type === 'clear' || e.type === 'over') {
      if (e.type === 'clear') sfx.clear(); else sfx.over();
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
    sfx.lock();   // ローマ字の狙いは engine の lock 出来事を通らないので、ここで鳴らす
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
  // 先に中身と見た目の印を全部書き、次に大きさを全部読み、最後に位置を書く。
  // 書いては読むを札ごとに繰り返すと、そのたびにブラウザが配置を計算し直す
  const live = [];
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
    live.push({ tag, at, locked });
  }
  for (const it of live) { it.w = it.tag.node.offsetWidth; it.h = it.tag.node.offsetHeight; }
  const placed = [];   // この描画で置いた札の箱。重なったら上へずらす
  for (const { tag, at, locked, w: w0, h: h0 } of live) {
    // 近いほど大きく、手前に
    const s = Math.min(1.15, Math.max(0.72, 1.3 - at.d * 0.06));
    // 札どうしが重なったら、遠い方を上へずらす（近い順に置く）
    const w = w0 * s, hh = h0 * s;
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

/** 狙いの印。狙ったゾンビの胸に重ねる */
let lockShown = null;
function paintReticle(state) {
  const at = state.lockId != null ? zombies.chestAt(state.lockId, innerWidth, innerHeight) : null;
  if (!at) { el.reticle.hidden = true; lockShown = null; return; }
  if (lockShown !== state.lockId) {
    lockShown = state.lockId;
    el.reticle.replaceChildren(h('span', 'a-reticle__in'));
  }
  el.reticle.hidden = false;
  const s = Math.min(1.2, Math.max(0.6, 1.4 - at.d * 0.07));
  el.reticle.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${s.toFixed(3)})`;
}

/** ライフが残り一つのあいだ、心音と縁の脈。0.9 秒に一拍 */
const HEART_MS = 900;
let heartAt = 0;
function heartbeat(state, t) {
  if (state.life !== 1 || state.phase === 'over') return;
  if (t < heartAt) return;
  heartAt = t + HEART_MS;
  sfx.heart();
  el.danger.classList.remove('is-beat');
  void el.danger.offsetWidth;
  el.danger.classList.add('is-beat');
}

let streakShown = 0;
function paintHud(state) {
  const key = `${state.life}|${state.gauge}|${state.waveIndex}|${state.score}|${state.streak}`;
  if (key === hudKey) return;
  hudKey = key;
  // 間違えずに倒した連続数。2 体から出し、増えたら弾ませる
  if (state.streak !== streakShown) {
    el.hudStreak.textContent = state.streak >= 2 ? `${state.streak} 連続` : '';
    if (state.streak > streakShown && state.streak >= 2) {
      el.hudStreak.classList.remove('is-up');
      void el.hudStreak.offsetWidth;
      el.hudStreak.classList.add('is-up');
    }
    streakShown = state.streak;
  }
  if (state.life !== 1) el.danger.classList.remove('is-beat');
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

/** 立っているゾンビが、数秒おきに迫りながらうめく。出てきてすぐにも一度 */
function moans(t) {
  const ids = zombies.standing();
  for (const id of ids) {
    const next = moanAt.get(id);
    if (next == null) { moanAt.set(id, t + 300 + Math.random() * 1500); continue; }
    if (t < next) continue;
    const pos = zombies.where(id);
    if (pos) sfx.moan(pos);
    moanAt.set(id, t + 4500 + Math.random() * 5500);
  }
  for (const id of moanAt.keys()) if (!ids.includes(id)) moanAt.delete(id);
}

let lastDraw = 0;
function frame() {
  requestAnimationFrame(frame);
  const t = performance.now();
  // 上限より早く来たフレームは飛ばす。1ms の余裕は、画面の書き換えの間隔の揺れで一つおきに落ちないため
  const cap = screen === 'play' ? view.fps : IDLE_FPS;
  if (cap && t - lastDraw < 1000 / cap - 1) return;
  lastDraw = t;
  const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
  lastT = t;
  if (game && screen === 'play') {
    handle(game.tick(t), t);
    if (game) {
      const st = game.state;
      zombies.update(st, dt, t);
      moans(t);
      paintTags(st);
      paintReticle(st);
      paintHud(st);
      heartbeat(st, t);
    }
  } else if (zombies) {
    zombies.update({ zombies: [] }, dt, t);
  }
  stage?.render(t);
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
el.levelPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-level]');
  if (!b) return;
  level = b.dataset.level;
  saveLevel(level);
  paintLevelPick();
});
el.qualityPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-quality]');
  if (!b) return;
  view.quality = b.dataset.quality;
  saveView();
  paintViewPick();
  stage?.setQuality(view.quality);
});
el.fpsPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-fps]');
  if (!b) return;
  view.fps = Number(b.dataset.fps);
  saveView();
  paintViewPick();
});
el.soundPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-sound]');
  if (!b) return;
  // 読み込みに失敗したら、その知らせを出す（黙って鳴らないままにしない）
  sfx.setOn(b.dataset.sound === 'on').then(paintSoundPick, (err) => {
    el.soundPick.title = `効果音を読み込めませんでした（${err.message}）`;
    paintSoundPick();
    throw err;
  });
  paintSoundPick();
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
    '　', link('効果音：OpenGameArt（CC0）', 'assets/audio/CREDITS.md'),
  );
}
if (!sfx.available) {
  el.soundPick.replaceChildren(h('span', 'a-view-set__k', 'この環境では鳴りません'));
}
paintInputPick();
paintLevelPick();
paintViewPick();
paintSoundPick();
requestAnimationFrame(frame);
try {
  // ?demo のときだけ、画質とフレームレートを ?quality=high&fps=0 のように URL で決められる（測り比べるため）
  if (DEMO && params.get('quality')) view.quality = params.get('quality');
  if (DEMO && params.has('fps')) view.fps = Number(params.get('fps'));
  const sfxLoading = sfx.load();
  stage = await createStage(el.view, { stops: WAVES.length, quality: view.quality });
  el.loadText.textContent = 'ゾンビを呼んでいます';
  // ?demo のときだけ、出す模型を ?zombie=ghoul,pale のように絞れる（一体ずつ目で確かめるため）
  const only = DEMO && params.get('zombie');
  zombies = await createZombies(stage, only ? { models: only.split(',') } : {});
  el.loadText.textContent = '音を用意しています';
  await sfxLoading;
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
    get stage() { return stage; },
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
