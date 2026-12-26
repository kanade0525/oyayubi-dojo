// 路地裏（alley.html）の効果音。録音（assets/audio/alley/、出所は assets/audio/CREDITS.md）を WebAudio で鳴らす。
//
// 一打が一発の銃声になる（このジャンルの決まり）。打鍵の音（sound.js）はこのゲームでは鳴らさない。
// 銃声と打鍵音が重なると、一打に二つの音が鳴ってうるさいから。親指のズレは音ではなく、結果の画面に参考として出す。
//
// 何がいつ鳴るか
//   shot   … 正しく打った一打。拳銃の録音 5 発から選び、高さを少し揺らす（同じ音の連打に聞こえないように）。
//            録音の下に、合成した低い «ドン» を重ねて胸に来る重さを足す。語を打ち切った止めの一発はさらに重く・大きく
//   casing … 撃ったあと、薬莢が地面で跳ねる音（合成。金属の高い響きを二、三度）。連射では間引く
//   lock・release … 狙いを決めた・外した。短い機械の音（合成）
//   reload … 次の場所へ歩き出したときの弾込め（録音）
//   heart  … ライフが残り一つのあいだの心音（合成。main.js が拍ごとに呼ぶ）
//   clear・over … 路地を抜けた・倒れた（合成と録音の組み合わせ）
//   impact … 弾が当たった。ゾンビまでの距離ぶん遅らせる（音の速さ）
//   pain   … 撃たれたゾンビのうめき。毎発ではなく、ときどき（main.js が間引く）
//   dry    … 外した（どの語の先頭でもない・字が違う）。引き金の «カチッ»
//   kill   … 倒した。断末魔と、少し後に倒れた体が地面を打つ音（倒れる動きに合わせて 0.55 秒後）
//   attack … 攻撃してきた。唸りと、腕を振る風の音
//   hurt   … 攻撃を受けた。重い衝撃と、耳鳴り（耳鳴りだけは合成）
//   moan   … 迫りながらうめく。main.js がゾンビごとに数秒おきに呼ぶ
//   steps  … 次の場所へ歩く足音
//   heal・wave … ライフが戻った・波が始まった。合図の音なので合成のまま
//   路地の背景 … 遠くの道路の音を低く回し続ける
//
// 釣り合い
//   一番前に出すのは銃声（打った手応え。撃つ気持ちよさはここで決まる）。ゾンビの声と路地の背景はその下に置く。
//   録音は山を -1dB に揃えてあるので、ここの gain がそのまま釣り合いになる。
//   銃声だけは圧縮器を通さず、山を抑えるだけの制限器へ直に送る。圧縮器を通すと、大きくするほど
//   圧縮器が銃声の頭を潰して、かえって小さく平たく聞こえる。
//   銃声の山はもともと天井（0dB）近くまであるので、そのまま大きくすると割れる。そこで銃声だけ、
//   山を丸めてそのあとの響きを持ち上げる飽和（tanh の曲線、GUN_DRIVE）に通し、山の高さを変えずに大きく聞かせる。
//   デモの遊びを録り、ページの中で圧縮前の山が天井を越えないこと、銃声の大きさが前の版より上がったことを測って値を決めた。
//
// ゾンビの声の置き方
//   左右はゾンビの横の位置で振り、距離が遠いほど小さく・こもらせる（高い音を削る）。
//   全部の音を路地の壁の響き（合成した残響）にも少し送る。続けて撃っても割れないよう、最後に圧縮器を通す。
//
// 鳴らす・鳴らさないは検品ライン（game/sfx.js）と同じ設定を使う（ゲームの音は一つの切り替え）。
// 鳴らさない設定のときは録音を読み込まない。鳴らす側に切り替えたときに読み込む。

import { loadSfxOn, saveSfxOn } from '../game/sfx.js';

const BASE = new URL('../../audio/alley/', import.meta.url).href;
const MASTER = 0.9;
const NAMES = [
  'shot1', 'shot2', 'shot3', 'shot4', 'shot5', 'dry', 'impact', 'fall', 'swipe', 'step1', 'step2',
  'growl1', 'growl2', 'growl3', 'pain1', 'pain2', 'pain3',
  'moan1', 'moan2', 'moan3', 'moan4', 'moan5', 'moan6', 'moan7', 'moan8', 'amb', 'reload',
];
const SHOTS = ['shot1', 'shot2', 'shot3', 'shot4', 'shot5'];
const MOANS = ['moan1', 'moan2', 'moan3', 'moan4', 'moan5', 'moan6', 'moan7', 'moan8'];
const PAINS = ['pain1', 'pain2', 'pain3'];
/** 同時に鳴らす数の上限。超えたら古いものから止める（打つのが速い人の連射で音が団子にならないように） */
const MAX_SHOTS = 6;
const MAX_VOICES = 4;
/** 路地の半分の幅（m）。左右の振りの基準 */
const HALF_W = 2.6;
/** 銃声の飽和の強さ。小さい音は約 GUN_DRIVE / tanh(GUN_DRIVE) 倍になり、山は 1 を越えない */
const GUN_DRIVE = 1.6;
/** 音の速さ（m/秒） */
const SOUND_SPEED = 343;

/** 飽和の曲線。tanh(k·x) を、入力 1 で出力 1 になるよう割る */
function saturation(k) {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return c;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const jitter = (k) => 1 + (Math.random() * 2 - 1) * k;

export function createAlleySfx() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  const available = typeof AC === 'function';
  let on = available && loadSfxOn();
  let ctx = null;
  let master = null;
  let dryBus = null;
  let wetBus = null;
  let gunBus = null;
  let noise = null;
  let lastCasing = -1;
  let buffers = null;
  let loading = null;
  let amb = null;
  const shots = [];
  const voices = [];

  /** 路地の壁の響き。両側の壁で跳ね返る早い反射を数本と、指数で消える残響を合成する */
  function impulse() {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 1.3);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        // 高い音ほど早く消えるよう、軽く均した雑音を使う
        lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45;
        d[i] = lp * Math.exp(-t / 0.32) * (t > 0.012 ? 1 : 0);
      }
      // 壁で跳ね返った音。路地の幅 5.2m で往復 15ms ずつ。左右で少しずらす
      for (let k = 1; k <= 5; k++) {
        const i = Math.floor(rate * (0.015 * k + (ch ? 0.003 : 0)));
        if (i < len) d[i] += 0.8 * 0.62 ** k * (k % 2 ? 1 : -1);
      }
    }
    return buf;
  }

  function graph() {
    if (ctx) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.18;
    // 最後の制限器。山が 0dB を越えて割れないためだけのもので、普段は掛からない
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -2;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.12;
    const out = ctx.createGain();
    out.gain.value = on ? MASTER : 0;
    out.connect(limit).connect(ctx.destination);
    master = out;
    const mix = ctx.createGain();
    mix.connect(comp).connect(out);
    dryBus = ctx.createGain();
    dryBus.connect(mix);
    // 銃声は圧縮器を通さず、山を丸める飽和（tanh）を通す（上の «釣り合い»）
    gunBus = ctx.createGain();
    const sat = ctx.createWaveShaper();
    sat.curve = saturation(GUN_DRIVE);
    sat.oversample = '4x';
    gunBus.connect(sat).connect(out);
    // 合成の音に使う白い雑音（1 秒ぶん）
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const verb = ctx.createConvolver();
    verb.buffer = impulse();
    wetBus = ctx.createGain();
    wetBus.gain.value = 0.9;
    wetBus.connect(verb).connect(mix);
  }

  async function fetchAll() {
    graph();
    const got = await Promise.all(NAMES.map(async (name) => {
      const res = await fetch(`${BASE}${name}.wav`);
      if (!res.ok) throw new Error(`効果音 ${name}.wav が読めない（${res.status}）`);
      return [name, await ctx.decodeAudioData(await res.arrayBuffer())];
    }));
    buffers = new Map(got);
  }

  /** 読み込み。鳴らさない設定なら何もしない（鳴らす側に切り替えたときに読む） */
  function load() {
    if (!on) return Promise.resolve();
    loading ??= fetchAll();
    return loading;
  }

  function live() {
    return on && buffers != null && ctx.state !== 'closed';
  }

  /**
   * 一つ鳴らす。at = 何秒後か、rate = 再生の速さ（高さも変わる）、pan = 左右（-1〜1）、
   * far = 0（目の前）〜1（遠い）。遠いほど高い音を削る。send = 残響へ送る量
   */
  function play(name, { gain = 1, at = 0, rate = 1, pan = 0, far = 0, send = 0.25, list = null, max = 0, loop = false, bus = null } = {}) {
    const buf = buffers.get(name);
    if (!buf) throw new Error(`効果音 «${name}» は読み込んでいない`);
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.loop = loop;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node = src;
    if (far > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 16000 * (1 - far) + 1800 * far;
      node = node.connect(lp);
    }
    node = node.connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(bus ?? dryBus);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      node.connect(s).connect(wetBus);
    }
    src.start(t);
    if (list) {
      list.push(src);
      src.onended = () => { const i = list.indexOf(src); if (i >= 0) list.splice(i, 1); };
      while (max && list.length > max) list.shift().stop();
    }
    return { src, g };
  }

  /** ゾンビの位置（x = 横 m、d = 前への距離 m）から、左右・遠さ・大きさを出す */
  function place(pos) {
    const far = Math.min(1, Math.max(0, (pos.d - 1.5) / 10));
    return { pan: (pos.x / HALF_W) * 0.75, far: far * 0.85, level: 1 - far * 0.7 };
  }

  function tone(at, dur, { from, to, gain, type = 'sine', bus = null, pan = 0, attack = 0 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    if (attack) {
      g.gain.setValueAtTime(0.0008, t);
      g.gain.exponentialRampToValueAtTime(gain, t + attack);
    } else {
      g.gain.setValueAtTime(gain, t);
    }
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    let node = o.connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(bus ?? dryBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** 帯域を絞った雑音の短い音（機械の «カチッ»・金属の «チン» の芯） */
  function burst(at, dur, { freq, q = 4, gain, pan = 0 }) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    let node = src.connect(bp).connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(dryBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** 薬莢が一度地面を打つ音。真鍮の筒は高い音が数本、少しずれて鳴る */
  function clink(at, gain, pan) {
    const base = 2900 + Math.random() * 900;
    for (const [k, g] of [[1, 1], [1.49, 0.7], [2.17, 0.45], [2.9, 0.3]]) {
      tone(at, 0.09 + Math.random() * 0.08, { from: base * k, to: base * k * 0.995, gain: gain * g * 0.5, pan });
    }
    burst(at, 0.02, { freq: 5000, q: 1.5, gain: gain * 0.6, pan });
  }

  function startAmb() {
    if (amb || !live()) return;
    amb = play('amb', { gain: 0, loop: true, send: 0 });
    amb.g.gain.setValueAtTime(0, ctx.currentTime);
    amb.g.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 2.5);
  }

  return {
    available,
    get on() { return on; },
    load,
    /** 鳴らす・鳴らさないを切り替えて覚える。鳴らす側にしたら、まだなら読み込む */
    async setOn(next) {
      on = available && next;
      saveSfxOn(on);
      if (ctx) master.gain.value = on ? MASTER : 0;
      if (on) {
        await load();
        if (ctx.state === 'suspended') await ctx.resume();
        startAmb();
      }
    },
    /** 最初の操作（キー・クリック）の中で呼ぶ。ブラウザは操作の外で音を出させない */
    prime() {
      if (!live()) return;
      if (ctx.state === 'suspended') ctx.resume();
      startAmb();
    },
    /** final = 語を打ち切った止めの一発 */
    shot(final = false) {
      if (!live()) return;
      play(pick(SHOTS), { gain: final ? 1.1 : 0.95, rate: final ? jitter(0.03) * 0.9 : jitter(0.05), pan: 0.08, send: final ? 0.5 : 0.35, list: shots, max: MAX_SHOTS, bus: gunBus });
      // 胸に来る低い «ドン»。録音の拳銃は近くで録ってあるが低い音が薄いので足す
      tone(0, final ? 0.22 : 0.14, { from: final ? 120 : 140, to: 42, gain: final ? 0.7 : 0.5, bus: gunBus });
      // 薬莢。連射では 0.12 秒より詰めて鳴らさない
      const now = ctx.currentTime;
      if (now - lastCasing > 0.12) {
        lastCasing = now;
        const pan = 0.35 + Math.random() * 0.3;
        const g = 0.09 + Math.random() * 0.04;
        const t0 = 0.38 + Math.random() * 0.12;
        clink(t0, g, pan);
        clink(t0 + 0.11 + Math.random() * 0.05, g * 0.5, pan);
        if (Math.random() < 0.5) clink(t0 + 0.2 + Math.random() * 0.05, g * 0.25, pan);
      }
    },
    impact(pos) {
      if (!live()) return;
      const p = place(pos);
      play('impact', { gain: 0.32 * p.level, at: pos.d / SOUND_SPEED + 0.01, rate: jitter(0.12), pan: p.pan, far: p.far * 0.5, send: 0.15 });
    },
    pain(pos) {
      if (!live()) return;
      const p = place(pos);
      play(pick(PAINS), { gain: 0.32 * p.level, at: 0.04, rate: jitter(0.1), pan: p.pan, far: p.far, send: 0.3, list: voices, max: MAX_VOICES });
    },
    dry() {
      if (!live()) return;
      play('dry', { gain: 0.55, rate: jitter(0.04), pan: 0.08, send: 0.1 });
    },
    kill(pos) {
      if (!live()) return;
      const p = place(pos);
      play(pick(['growl1', 'growl2']), { gain: 0.45 * p.level, at: 0.05, rate: jitter(0.08), pan: p.pan, far: p.far, send: 0.35, list: voices, max: MAX_VOICES });
      play('fall', { gain: 0.6 * p.level, at: 0.55, rate: jitter(0.08), pan: p.pan, far: p.far * 0.6, send: 0.3 });
    },
    attack(pos) {
      if (!live()) return;
      const p = place(pos);
      play('growl3', { gain: 0.55, rate: jitter(0.06), pan: p.pan, send: 0.25, list: voices, max: MAX_VOICES });
      play('swipe', { gain: 0.55, at: 0.22, rate: jitter(0.08), pan: p.pan, send: 0.15 });
    },
    hurt() {
      if (!live()) return;
      play('impact', { gain: 0.9, rate: 0.7, send: 0.3 });
      tone(0, 0.45, { from: 70, to: 28, gain: 0.8 });
      tone(0.05, 1.2, { from: 4200, to: 3900, gain: 0.025 });
    },
    moan(pos) {
      if (!live()) return;
      const p = place(pos);
      play(pick(MOANS), { gain: 0.28 * p.level, rate: jitter(0.08), pan: p.pan, far: p.far, send: 0.4, list: voices, max: MAX_VOICES });
    },
    /**
     * ms のあいだ歩く足音。カメラの上下の揺れ（stage.js の bob = sin(経過ms / 155)）が一番下に来たときが一歩。
     * 一往復は 2 × 3.1416 × 155 ≒ 974ms、最初の一番下は 1.5 × 3.1416 × 155 ≒ 730ms
     */
    steps(ms) {
      if (!live()) return;
      for (let k = 0, at = 0.73; at < ms / 1000; k++, at += 0.974) {
        play(k % 2 ? 'step2' : 'step1', { gain: 0.32, at, rate: jitter(0.06), pan: k % 2 ? 0.12 : -0.12, send: 0.2 });
      }
    },
    lock() {
      if (!live()) return;
      burst(0, 0.025, { freq: 2600, q: 6, gain: 0.35, pan: 0.05 });
      tone(0, 0.05, { from: 1500, to: 1400, gain: 0.04, type: 'triangle' });
    },
    release() {
      if (!live()) return;
      burst(0, 0.04, { freq: 900, q: 3, gain: 0.3 });
    },
    reload() {
      if (!live()) return;
      play('reload', { gain: 0.5, at: 0.35, pan: 0.15, send: 0.2 });
    },
    /** 心音を一拍（どくん）。ライフが残り一つのあいだ main.js が呼ぶ */
    heart() {
      if (!live()) return;
      tone(0, 0.16, { from: 62, to: 40, gain: 0.55 });
      tone(0.17, 0.2, { from: 55, to: 36, gain: 0.4 });
    },
    clear() {
      if (!live()) return;
      play('impact', { gain: 0.5, rate: 0.5, send: 0.6 });
      [196, 247, 294, 392].forEach((f, i) => tone(0.15 + i * 0.12, 2.2 - i * 0.2, { from: f, to: f, gain: 0.07, type: 'triangle', attack: 0.03 }));
    },
    over() {
      if (!live()) return;
      play('impact', { gain: 1, rate: 0.45, send: 0.6 });
      tone(0, 2.4, { from: 70, to: 30, gain: 0.7 });
      play(pick(['growl1', 'growl2']), { gain: 0.6, at: 0.4, rate: 0.85, send: 0.6, list: voices, max: MAX_VOICES });
    },
    heal() {
      if (!live()) return;
      tone(0, 0.18, { from: 523, to: 523, gain: 0.14, type: 'triangle' });
      tone(0.12, 0.3, { from: 784, to: 784, gain: 0.14, type: 'triangle' });
    },
    wave() {
      if (!live()) return;
      tone(0, 1.4, { from: 55, to: 48, gain: 0.08, type: 'sawtooth' });
    },
  };
}
