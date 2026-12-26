// 路地裏（alley.html）の状態機械。迫ってくるゾンビ、狙い、ライフ、評価、点をすべてここに持つ。
//
// なぜ DOM も時計も乱数も持たないのか
//   検品ライン（game/engine.js）と同じ理由。時刻と乱数を外から受ければ、テストから時間を進めて
//   «攻撃が当たる» «波が終わる» を実時間待ちなしで確かめられる。3D の絵（stage.js・zombies.js）は
//   ここが返す state と events を見て動くだけで、ゲームの決まりを持たない。
//
// ゲームの決まり（数値と出典は plan.js）
//   - 路地を奥へ進みながら波（難しさごとの wavesFor）の回数だけ迎え撃つ。波のあいだは ADVANCE_MS かけて次の場所へ歩く
//   - ゾンビは出てから approachMs かけて攻撃する所まで来る（近さ p: 0 → 1）。p が 1 になったら攻撃し、
//     ATTACK_HIT_MS 後にライフが 1 減る。攻撃が終わると難しさの recoil まで下がって、また迫ってくる
//   - 正しく一打当てるたびに、難しさの knock だけ押し戻す（撃たれてよろめく。«むずかしい» は 0）
//   - 狙い：固定していなければ、打った字で始まる語のゾンビのうち一番近いものに固定する。どれにも合わなければミス。
//     固定中は、その語の次の字だけが正解。違う字・シフト不発はミスで、字は進まない
//   - 同時に出ているゾンビの語は、先頭の字が重ならないように選ぶ（先頭の一字で狙いが一つに決まるように）
//   - release（Backspace）で固定を外す。打った字は消える
//   - 語を打ち切ると倒れる。評価（S〜E）・倒した点・評価ボーナスが入る。間違えずに倒した連続数でゲージが溜まる
//   - ライフが 0 になったら終わり（over）。最後の波を倒し切ったら clear。正確さボーナスは clear のときだけ入る
//
// ローマ字のとき
//   先頭の一字で狙うには «このキーで始まる綴りを持つ語» を知る必要があり、それは romaji.js の仕事。
//   だから配線（main.js）が lock(id) で狙いを決め、かなを打ち切るたびに input を呼ぶ。
//   親指シフトのときは input が狙いの決定までやる。

import { tierOf } from '../meter.js';
import { keyFor } from '../game/engine.js';
import {
  LIFE_MAX, GAUGE_MAX, GAUGE_FULL_AT_MAX, gaugeGain, GRADES, GRADE_BONUS, ACCURACY_BONUS,
  killPoints, ATTACK_HIT_MS, ATTACK_MS, WARN_P, NEAR_P, ADVANCE_MS, DIFFICULTY, wavesFor,
} from './plan.js';

const charsOf = (s) => [...s];

/** 一打あたりの秒数から評価 */
export function gradeOf(secPerKey) {
  return GRADES.find((g) => secPerKey <= g.maxSec).id;
}

/** 正確さ（%）からボーナス */
export function accuracyBonus(pct) {
  return ACCURACY_BONUS.find((b) => pct >= b.min).pt;
}

/**
 * level は DIFFICULTY の鍵（ライフ・押し戻し・攻撃のあと下がる所と、波の数値を決める）。
 * waves を渡すと波だけ差し替える（テストで短い波を作るため）
 * @param {{ words: Array<{kana:string,label:string}>, rng: () => number, level: string, waves?: Array<object> }} p
 */
export function createAlley({ words, rng, level, waves = level in DIFFICULTY ? wavesFor(level) : null }) {
  if (typeof rng !== 'function') throw new Error('createAlley: rng が関数でない');
  const rules = DIFFICULTY[level];
  if (!rules) throw new Error(`createAlley: 難しさ «${level}» は DIFFICULTY に無い`);
  if (!Array.isArray(waves) || !waves.length) throw new Error('createAlley: 波が無い');
  // 字数ごとに語を分けておく。波の字数の帯に語が足りないのはデータの誤りなので黙って続けない
  const byLen = new Map();
  for (const w of words ?? []) {
    const n = charsOf(w.kana).length;
    if (!byLen.has(n)) byLen.set(n, []);
    byLen.get(n).push(w);
  }
  waves.forEach((wv, i) => {
    let n = 0;
    for (let len = wv.len[0]; len <= wv.len[1]; len++) n += byLen.get(len)?.length ?? 0;
    if (n < wv.count * 3) throw new Error(`createAlley: 波 ${i + 1} の字数 ${wv.len.join('〜')} の語が少なすぎる（${n} 語）`);
  });

  let phase = 'ready';      // ready → advance → fight → advance → … → clear | over
  let phaseAt = 0;
  let waveIndex = -1;
  let spawned = 0;          // この波で出した数
  let lastSpawnAt = -Infinity;
  let nextId = 1;
  let lockId = null;
  let life = rules.lifeStart;
  let gauge = 0;
  let streak = 0;           // 間違えずに倒した連続数
  const used = new Set();   // この回で出した語（同じ語を二度出さない）
  /** @type {Array<object>} */
  const zombies = [];

  // 集計
  let score = 0;
  let killScore = 0;
  let gradeScore = 0;
  let gaugeScore = 0;
  let correctKeys = 0;
  let missKeys = 0;
  let kills = 0;
  let hurts = 0;
  let shifted = 0;
  let perfect = 0;
  let good = 0;
  let misfires = 0;
  const offsets = [];
  const grades = { S: 0, A: 0, B: 0, C: 0, D: 0, E: 0 };
  let endAt = null;

  const alive = () => zombies.filter((z) => z.state !== 'dead');

  function pickWord(wave) {
    const heads = new Set(alive().map((z) => z.chars[0]));
    const pool = [];
    for (let len = wave.len[0]; len <= wave.len[1]; len++) {
      for (const w of byLen.get(len) ?? []) if (!used.has(w.kana) && !heads.has(charsOf(w.kana)[0])) pool.push(w);
    }
    if (!pool.length) throw new Error(`波 ${waveIndex + 1} で出せる語が尽きた`);
    const w = pool[Math.floor(rng() * pool.length)];
    used.add(w.kana);
    return w;
  }

  function spawn(t, events) {
    const wave = waves[waveIndex];
    const word = pickWord(wave);
    const z = {
      id: nextId++,
      word,
      chars: charsOf(word.kana),
      typed: 0,
      p: 0,
      state: 'walk',       // walk | attack | dead
      stateAt: t,
      approachMs: wave.approachMs,
      lane: rng() * 2 - 1, // 路地の幅のどこを歩くか（-1 左の壁寄り 〜 1 右）
      firstAt: null,       // 狙いを固定した一打の時刻
      keys: 0,             // この語に打った正しいキーの数
      misses: 0,
      hurtDone: false,
      grade: null,
    };
    zombies.push(z);
    spawned++;
    lastSpawnAt = t;
    events.push({ type: 'spawn', id: z.id });
  }

  function startWave(t, events) {
    waveIndex++;
    spawned = 0;
    lastSpawnAt = -Infinity;
    phase = 'fight';
    phaseAt = t;
    events.push({ type: 'wave', index: waveIndex });
  }

  function finish(kind, t, events) {
    phase = kind;
    phaseAt = t;
    endAt = t;
    lockId = null;
    if (kind === 'clear') {
      const bonus = accuracyBonus(accuracy());
      score += bonus;
    }
    events.push({ type: kind });
  }

  function accuracy() {
    const total = correctKeys + missKeys;
    return total ? Math.floor((correctKeys / total) * 1000) / 10 : 100;
  }

  /** 時刻 t まで進める。歩く・攻撃・出現・波の切り替え */
  function advance(t, events) {
    if (phase === 'ready' || phase === 'over' || phase === 'clear') return;
    if (phase === 'advance') {
      if (t - phaseAt >= ADVANCE_MS) startWave(t, events);
      else return;
    }
    // fight
    const wave = waves[waveIndex];
    for (const z of zombies) {
      if (z.state === 'walk') {
        const from = z.stateAt;
        const dt = Math.max(0, t - from);
        z.stateAt = t;
        const was = z.p;
        z.p = Math.min(1, z.p + dt / z.approachMs);
        if (was < WARN_P && z.p >= WARN_P) events.push({ type: 'warn', id: z.id });
        if (z.p >= 1) {
          // tick の刻みに関係なく、近さが 1 になった時刻から攻撃を数える
          z.state = 'attack';
          z.stateAt = from + (1 - was) * z.approachMs;
          z.hurtDone = false;
          events.push({ type: 'attack', id: z.id });
        }
      }
      if (z.state === 'attack') {
        if (!z.hurtDone && t - z.stateAt >= ATTACK_HIT_MS) {
          z.hurtDone = true;
          life--;
          hurts++;
          events.push({ type: 'hurt', id: z.id, life });
          if (life <= 0) {
            finish('over', t, events);
            return;
          }
        }
        if (t - z.stateAt >= ATTACK_MS) {
          z.state = 'walk';
          z.stateAt += ATTACK_MS;
          z.p = rules.recoil;
          events.push({ type: 'recover', id: z.id });
        }
      }
    }
    const live = alive().length;
    if (spawned < wave.count && live < wave.alive && t - lastSpawnAt >= wave.gapMs) spawn(t, events);
    if (spawned >= wave.count && !alive().length) {
      if (waveIndex === waves.length - 1) finish('clear', t, events);
      else {
        phase = 'advance';
        phaseAt = t;
        events.push({ type: 'advance', to: waveIndex + 1 });
      }
    }
  }

  function miss(z, result, events, expected) {
    missKeys++;
    streak = 0;
    if (z) z.misses++;
    const how = expected ? keyFor(expected) : null;
    const misfire = !!(how && how.thumb && result && !result.thumb && result.charCode === how.code);
    if (misfire) misfires++;
    events.push({ type: 'miss', id: z?.id ?? null, expected: expected ?? null, got: result?.kana ?? null, misfire });
  }

  function kill(z, t, events) {
    z.state = 'dead';
    z.stateAt = t;
    if (lockId === z.id) lockId = null;
    const span = (t - z.firstAt) / 1000;
    const sec = z.keys > 1 ? span / (z.keys - 1) : 0;
    z.grade = gradeOf(sec);
    grades[z.grade]++;
    kills++;
    const pts = killPoints(z.chars.length);
    const bonus = GRADE_BONUS[z.grade];
    killScore += pts;
    gradeScore += bonus;
    score += pts + bonus;
    let healed = false;
    if (z.misses === 0) {
      streak++;
      gauge += gaugeGain(streak);
      if (gauge >= GAUGE_MAX) {
        gauge -= GAUGE_MAX;
        if (life < LIFE_MAX) { life++; healed = true; } else { score += GAUGE_FULL_AT_MAX; gaugeScore += GAUGE_FULL_AT_MAX; }
      }
    } else {
      streak = 0;
    }
    events.push({ type: 'kill', id: z.id, grade: z.grade, points: pts + bonus, healed, life });
  }

  return {
    get state() {
      return {
        level, phase, phaseAt, waveIndex, waves: waves.length, life, lifeMax: LIFE_MAX, gauge, gaugeMax: GAUGE_MAX, streak,
        score, lockId, zombies: zombies.map((z) => ({ ...z, near: z.p >= NEAR_P, warn: z.p >= WARN_P })),
      };
    },

    start(t) {
      if (phase !== 'ready') return [];
      phase = 'advance';
      phaseAt = t;
      // 最初の波は歩かずに始める（タイトルから入ってすぐ戦う）。advance の時間を 0 にするため過去へずらす
      phaseAt = t - ADVANCE_MS;
      const events = [];
      advance(t, events);
      return events;
    },

    tick(t) {
      const events = [];
      advance(t, events);
      return events;
    },

    /** 狙っていないとき、このかなで狙えるゾンビ（近い順）。ローマ字の配線が使う */
    lockable() {
      return alive().filter((z) => z.typed === 0).sort((a, b) => b.p - a.p);
    },

    /** 狙いを固定する（ローマ字の配線が、最初のキーで決めたゾンビを渡す） */
    lock(id, t) {
      const z = alive().find((x) => x.id === id);
      if (!z || phase !== 'fight') return false;
      lockId = id;
      if (z.firstAt == null) z.firstAt = t;
      return true;
    },

    /** 固定を外す。打った字は消える */
    release(t) {
      const events = [];
      advance(t, events);
      const z = alive().find((x) => x.id === lockId);
      if (!z) return events;
      z.typed = 0;
      z.keys = 0;
      z.firstAt = null;
      lockId = null;
      events.push({ type: 'release', id: z.id });
      return events;
    },

    /**
     * 一打。result は nicola.js の出力と同じ形（kana・charCode・thumb・offsetMs、ローマ字なら keys）。
     * kana が null の一打（ローマ字で綴りに合わない字）はミス
     */
    input(result, t) {
      const events = [];
      advance(t, events);
      if (phase !== 'fight' || !result || result.charCode == null) return events;
      let z = alive().find((x) => x.id === lockId) ?? null;
      if (!z) {
        // 打った字で始まる語のうち、一番近いもの
        z = alive().filter((x) => x.typed === 0 && x.chars[0] === result.kana).sort((a, b) => b.p - a.p)[0] ?? null;
        if (!z) {
          miss(null, result, events, null);
          return events;
        }
        lockId = z.id;
        z.firstAt = t;
        events.push({ type: 'lock', id: z.id });
      }
      const expected = z.chars[z.typed];
      if (result.kana !== expected) {
        miss(z, result, events, expected);
        return events;
      }
      const keys = Number.isInteger(result.keys) && result.keys > 0 ? result.keys : 1;
      z.typed++;
      z.keys += keys;
      // 撃たれてよろめく（難しさの knock）。攻撃の最中は押し戻さない
      if (z.state === 'walk' && rules.knock) z.p = Math.max(0, z.p - rules.knock);
      correctKeys += keys;
      let tier = null;
      if (result.thumb && result.offsetMs != null) {
        tier = tierOf(result.offsetMs);
        shifted++;
        offsets.push(result.offsetMs);
        if (tier === 'perfect') perfect++;
        if (tier === 'good') good++;
      }
      events.push({ type: 'hit', id: z.id, kana: expected, tier, keys, done: z.typed === z.chars.length });
      if (z.typed === z.chars.length) {
        kill(z, t, events);
        advance(t, events); // 倒したことで波が終わるかもしれない
      }
      return events;
    },

    summary() {
      return {
        level,
      cleared: phase === 'clear',
        wave: waveIndex + 1,
        waves: waves.length,
        score,
        killScore,
        gradeScore,
        gaugeScore,
        accuracy: accuracy(),
        accuracyBonus: phase === 'clear' ? accuracyBonus(accuracy()) : 0,
        correctKeys,
        missKeys,
        kills,
        hurts,
        grades: { ...grades },
        shifted,
        perfect,
        good,
        misfires,
        offsets: offsets.slice(),
        endAt,
      };
    },
  };
}
