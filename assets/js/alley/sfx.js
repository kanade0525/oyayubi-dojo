// 路地裏（alley.html）の効果音。録音（assets/audio/alley/、出所は assets/audio/CREDITS.md）を WebAudio で鳴らす。
//
// 一打が一発の銃声になる（このジャンルの決まり）。打鍵の音（sound.js）はこのゲームでは鳴らさない。
// 銃声と打鍵音が重なると、一打に二つの音が鳴ってうるさいから。親指のズレは音ではなく、結果の画面に参考として出す。
//
// 何がいつ鳴るか
//   shot   … 正しく打った一打。拳銃の録音 5 発から選び、高さを少し揺らす（同じ音の連打に聞こえないように）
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
//   一番前に出すのは銃声（打った手応え）。ゾンビの声と路地の背景はその下に置く。録音は山を -1dB に揃えてあるので、
//   ここの gain がそのまま釣り合いになる。デモの遊びを録って波形で見比べ、銃声が声と背景の上に立つ値にした。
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
  'moan1', 'moan2', 'moan3', 'moan4', 'moan5', 'moan6', 'moan7', 'moan8', 'amb',
];
const SHOTS = ['shot1', 'shot2', 'shot3', 'shot4', 'shot5'];
const MOANS = ['moan1', 'moan2', 'moan3', 'moan4', 'moan5', 'moan6', 'moan7', 'moan8'];
const PAINS = ['pain1', 'pain2', 'pain3'];
/** 同時に鳴らす数の上限。超えたら古いものから止める（打つのが速い人の連射で音が団子にならないように） */
const MAX_SHOTS = 6;
const MAX_VOICES = 4;
/** 路地の半分の幅（m）。左右の振りの基準 */
const HALF_W = 2.6;
/** 音の速さ（m/秒） */
const SOUND_SPEED = 343;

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
    master = ctx.createGain();
    master.gain.value = on ? MASTER : 0;
    master.connect(comp).connect(ctx.destination);
    dryBus = ctx.createGain();
    dryBus.connect(master);
    const verb = ctx.createConvolver();
    verb.buffer = impulse();
    wetBus = ctx.createGain();
    wetBus.gain.value = 0.9;
    wetBus.connect(verb).connect(master);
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
  function play(name, { gain = 1, at = 0, rate = 1, pan = 0, far = 0, send = 0.25, list = null, max = 0, loop = false } = {}) {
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
    node.connect(dryBus);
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

  function tone(at, dur, { from, to, gain, type = 'sine' }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dryBus);
    o.start(t);
    o.stop(t + dur + 0.02);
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
    shot() {
      if (!live()) return;
      play(pick(SHOTS), { gain: 0.75, rate: jitter(0.05), pan: 0.08, send: 0.35, list: shots, max: MAX_SHOTS });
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
