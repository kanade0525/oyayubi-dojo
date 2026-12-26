#!/usr/bin/env node
/*
 * assets/js/alley/plan.js・engine.js（路地裏。迫ってくるゾンビを語を打って倒すゲーム）の単体テスト。
 *
 * 出典のある数値（ライフ・評価ボーナス・正確さボーナス・ゲージ満タン時の点）は、plan.js を読まずに
 * «調べた値そのもの» で確かめる。plan.js を読んで比べるだけだと、値を書き換えても通ってしまう。
 *
 * engine.js は時刻と乱数を引数で受ける約束なので、ここでは一切待たない。
 * 入力は nicola.js の onOutput の result を手で組んで渡す。どのキーで出るかは本物の配列表から引く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);

const plan = await imp('assets/js/alley/plan.js');
const { createAlley, gradeOf, accuracyBonus } = await imp('assets/js/alley/engine.js');
const { keyFor } = await imp('assets/js/game/engine.js');
const { WORDS } = await imp('assets/js/game/words.js');

const T0 = 10_000;

/** 種を決めた乱数（mulberry32） */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function result(kana, { offsetMs = -5 } = {}) {
  const how = keyFor(kana);
  if (!how) throw new Error(`テストの誤り: 「${kana}」は NICOLA 配列で打てない`);
  return { kana, charCode: how.code, thumb: how.thumb, offsetMs: how.thumb ? offsetMs : null };
}
const wrong = (code = 'KeyQ') => ({ kana: '＠', charCode: code, thumb: null, offsetMs: null });

/** 生きているゾンビ */
const live = (g) => g.state.zombies.filter((z) => z.state !== 'dead');

/** そのゾンビの語を、一打 gap ミリ秒で全部打つ。最後の時刻を返す */
function typeOut(g, z, t, gap = 100) {
  for (const ch of z.chars.slice(z.typed)) {
    g.input(result(ch), t);
    t += gap;
  }
  return t - gap;
}

describe('出典のある数値', () => {
  test('ライフは 3 から始まり最大 5', () => {
    assert.equal(plan.LIFE_START, 3);
    assert.equal(plan.LIFE_MAX, 5);
  });
  test('評価ボーナスは A35・B20・C15・D10・E5（S は出典なし）', () => {
    const { A, B, C, D, E } = plan.GRADE_BONUS;
    assert.deepEqual({ A, B, C, D, E }, { A: 35, B: 20, C: 15, D: 10, E: 5 });
  });
  test('正確さボーナスの表（85〜81% は誤植を直して 100）', () => {
    const pairs = [[100, 1200], [99, 800], [98, 800], [97, 600], [96, 600], [95, 400], [94, 400], [93, 300], [91, 300], [90, 200], [86, 200], [85, 100], [81, 100], [80, 0], [0, 0]];
    for (const [pct, pt] of pairs) assert.equal(accuracyBonus(pct), pt, `${pct}%`);
  });
  test('ライフ最大でゲージが満タンになったら 150 点', () => {
    assert.equal(plan.GAUGE_FULL_AT_MAX, 150);
  });
});

describe('評価', () => {
  test('一打あたりの秒数で S〜E', () => {
    assert.equal(gradeOf(0), 'S');
    assert.equal(gradeOf(0.15), 'S');
    assert.equal(gradeOf(0.16), 'A');
    assert.equal(gradeOf(0.3), 'B');
    assert.equal(gradeOf(0.45), 'D');
    assert.equal(gradeOf(3), 'E');
  });
});

describe('語の表', () => {
  test('どの波の字数の帯にも、出す数の 3 倍以上の語がある（createAlley が投げない）', () => {
    assert.doesNotThrow(() => createAlley({ words: WORDS, rng: seeded(1) }));
  });
  test('語が足りなければ黙って始めず投げる', () => {
    assert.throws(() => createAlley({ words: WORDS.slice(0, 5), rng: seeded(1) }), /少なすぎる/);
  });
});

describe('狙い', () => {
  test('先頭の字で、一番近いゾンビに固定する。合わない字はミス', () => {
    const g = createAlley({ words: WORDS, rng: seeded(7), waves: [{ count: 3, alive: 3, gapMs: 1000, approachMs: 8000, len: [3, 5] }] });
    g.start(T0);
    g.tick(T0 + 2000);
    g.tick(T0 + 4000);
    const zs = live(g);
    assert.equal(zs.length, 3);
    // 先頭の字は重ならない
    assert.equal(new Set(zs.map((z) => z.chars[0])).size, 3);
    const far = zs[zs.length - 1];
    let ev = g.input(result(far.chars[0]), T0 + 4100);
    assert.equal(g.state.lockId, far.id);
    assert.ok(ev.some((e) => e.type === 'lock' && e.id === far.id));
    // 固定中に別の語の先頭を打ってもミス（狙いは移らない）
    const other = zs.find((z) => z.id !== far.id && z.chars[0] !== far.chars[1]);
    ev = g.input(result(other.chars[0]), T0 + 4200);
    assert.ok(ev.some((e) => e.type === 'miss'));
    assert.equal(g.state.lockId, far.id);
  });

  test('Backspace（release）で固定が外れ、打った字は消える', () => {
    const g = createAlley({ words: WORDS, rng: seeded(3), waves: [{ count: 1, alive: 1, gapMs: 0, approachMs: 8000, len: [4, 5] }] });
    g.start(T0);
    const z = live(g)[0];
    g.input(result(z.chars[0]), T0 + 100);
    g.input(result(z.chars[1]), T0 + 200);
    assert.equal(live(g)[0].typed, 2);
    g.release(T0 + 300);
    assert.equal(g.state.lockId, null);
    assert.equal(live(g)[0].typed, 0);
  });

  test('どの語の先頭でもない字はミスになり、連続数が切れる', () => {
    const g = createAlley({ words: WORDS, rng: seeded(5), waves: [{ count: 1, alive: 1, gapMs: 0, approachMs: 8000, len: [3, 3] }] });
    g.start(T0);
    const ev = g.input(wrong(), T0 + 100);
    assert.ok(ev.some((e) => e.type === 'miss' && e.id === null));
  });
});

describe('攻撃とライフ', () => {
  test('出てから approachMs で攻撃し、ATTACK_HIT_MS 後にライフが減る。3 回で終わる', () => {
    const g = createAlley({ words: WORDS, rng: seeded(11), waves: [{ count: 1, alive: 1, gapMs: 0, approachMs: 5000, len: [3, 3] }] });
    g.start(T0);
    let ev = g.tick(T0 + 4999);
    assert.ok(!ev.some((e) => e.type === 'attack'));
    ev = g.tick(T0 + 5000);
    assert.ok(ev.some((e) => e.type === 'attack'));
    ev = g.tick(T0 + 5000 + plan.ATTACK_HIT_MS);
    assert.ok(ev.some((e) => e.type === 'hurt' && e.life === 2));
    // 攻撃が終わると下がってまた来る。時間を細かく進めて、あと 2 回当たれば終わり
    let t = T0 + 5000 + plan.ATTACK_HIT_MS;
    let over = false;
    while (t < T0 + 60_000 && !over) {
      t += 50;
      over = g.tick(t).some((e) => e.type === 'over');
    }
    assert.ok(over, '3 回当たったら終わる');
    assert.equal(g.summary().hurts, 3);
    assert.equal(g.summary().cleared, false);
  });

  test('間違えずに倒し続けるとゲージが溜まり、満タンでライフが戻る', () => {
    const g = createAlley({ words: WORDS, rng: seeded(13), waves: [{ count: 12, alive: 1, gapMs: 0, approachMs: 5000, len: [2, 5] }] });
    g.start(T0);
    let t = T0;
    // まず一回攻撃を受けてライフを 2 にする
    t += 5000 + plan.ATTACK_HIT_MS;
    g.tick(t);
    assert.equal(g.state.life, 2);
    let healed = false;
    for (let i = 0; i < 12 && !healed; i++) {
      const z = live(g)[0];
      if (!z) { t += 10; g.tick(t); continue; }
      for (const ch of z.chars.slice(z.typed)) {
        t += 80;
        healed = g.input(result(ch), t).some((e) => e.type === 'kill' && e.healed) || healed;
      }
    }
    assert.ok(healed);
    assert.equal(g.state.life, 3);
  });
});

describe('一局を通す', () => {
  test('速く正確に打てば 7 波を倒し切って clear。正確さ 100% で 1200 点が入る', () => {
    const g = createAlley({ words: WORDS, rng: seeded(21) });
    g.start(T0);
    let t = T0;
    let done = false;
    while (!done && t < T0 + 600_000) {
      const zs = live(g).sort((a, b) => b.p - a.p);
      if (zs.length) {
        t = typeOut(g, zs[0], t + 120, 110);
      } else {
        t += 100;
      }
      done = g.tick(t).some((e) => e.type === 'clear') || g.state.phase === 'clear';
    }
    const s = g.summary();
    assert.equal(s.cleared, true);
    assert.equal(s.kills, plan.WAVES.reduce((a, w) => a + w.count, 0));
    assert.equal(s.accuracy, 100);
    assert.equal(s.accuracyBonus, 1200);
    assert.equal(s.score, s.killScore + s.gradeScore + s.gaugeScore + s.accuracyBonus);
  });

  test('同じ種なら同じ語が同じ順に出る（デモ表示と再現のため）', () => {
    const seq = (seed) => {
      const g = createAlley({ words: WORDS, rng: seeded(seed) });
      g.start(T0);
      return live(g).map((z) => z.word.kana).join();
    };
    assert.equal(seq(42), seq(42));
  });

  test('一局のあいだ Date.now・performance.now・Math.random を呼ばない', () => {
    const saved = [Date.now, performance.now, Math.random];
    const boom = () => { throw new Error('engine が自分で時計か乱数を読んだ'); };
    Date.now = boom; performance.now = boom; Math.random = boom;
    try {
      const g = createAlley({ words: WORDS, rng: seeded(9) });
      g.start(T0);
      let t = T0;
      for (let i = 0; i < 200; i++) {
        t += 300;
        const z = live(g)[0];
        if (z) g.input(result(z.chars[z.typed]), t);
        g.tick(t);
      }
    } finally {
      [Date.now, performance.now, Math.random] = saved;
    }
  });
});
