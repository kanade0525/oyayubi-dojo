// 路地裏（alley.html）の効果音（WebAudio で合成。音声ファイルは持たない）。
//
// 一打が一発の銃声になる（本家と同じ）。打鍵の音（sound.js）はこのゲームでは鳴らさない。
// 銃声と打鍵音が重なると、一打に二つの音が鳴ってうるさいから。
// 親指のズレは音ではなく、結果の画面に参考として出す。
//
//   shot  … 撃った。短い雑音の破裂と低い «ドン»。連打しても割れないよう短く
//   dry   … 外した（どの語の先頭でもない・字が違う）。乾いた «カチッ»
//   kill  … 倒した。重い «ドサッ»
//   hurt  … 攻撃を受けた。低い衝撃と、耳鳴りのような高い音
//   heal  … ライフが戻った。上がる二音
//   wave  … 波が始まる。低い唸り
// 鳴らす・鳴らさないは検品ライン（game/sfx.js）と同じ設定を使う（ゲームの音は一つの切り替え）。

import { loadSfxOn } from '../game/sfx.js';

const MASTER = 0.32;

export function createAlleySfx() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  const enabled = typeof AC === 'function' && loadSfxOn();
  let ctx = null;
  let master = null;
  let noiseBuf = null;

  function ready() {
    if (!enabled) return false;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }

  function noise(t, dur, { freq = 1800, q = 0.7, gain = 1, type = 'lowpass' } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.02);
  }

  function tone(t, dur, { from = 120, to = 40, gain = 0.8, type = 'sine' } = {}) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    /** 最初の操作（キー・クリック）の中で呼ぶ。ブラウザは操作の外で音を出させない */
    prime() { ready(); },
    shot() {
      if (!ready()) return;
      const t = ctx.currentTime;
      noise(t, 0.09, { freq: 3200, gain: 0.9 });
      noise(t, 0.22, { freq: 700, gain: 0.5 });
      tone(t, 0.14, { from: 150, to: 45, gain: 0.9 });
    },
    dry() {
      if (!ready()) return;
      const t = ctx.currentTime;
      noise(t, 0.03, { freq: 5200, q: 6, gain: 0.35, type: 'bandpass' });
      tone(t, 0.04, { from: 1800, to: 1400, gain: 0.08, type: 'square' });
    },
    kill() {
      if (!ready()) return;
      const t = ctx.currentTime + 0.25;
      tone(t, 0.3, { from: 90, to: 32, gain: 0.7 });
      noise(t, 0.25, { freq: 400, gain: 0.35 });
    },
    hurt() {
      if (!ready()) return;
      const t = ctx.currentTime;
      tone(t, 0.45, { from: 70, to: 28, gain: 1 });
      noise(t, 0.3, { freq: 500, gain: 0.6 });
      tone(t + 0.05, 1.2, { from: 4200, to: 3900, gain: 0.03 });
    },
    heal() {
      if (!ready()) return;
      const t = ctx.currentTime;
      tone(t, 0.18, { from: 523, to: 523, gain: 0.18, type: 'triangle' });
      tone(t + 0.12, 0.3, { from: 784, to: 784, gain: 0.18, type: 'triangle' });
    },
    wave() {
      if (!ready()) return;
      const t = ctx.currentTime;
      tone(t, 1.4, { from: 55, to: 48, gain: 0.25, type: 'sawtooth' });
    },
  };
}
