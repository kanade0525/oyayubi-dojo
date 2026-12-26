// 路地裏（alley.html）の効果音を、元の録音から切り出して assets/audio/alley/ に書く。
//
// 使い方: node tools/alley-sounds.mjs
//   元の録音は tools/bake/in/snd/ に置く（git には入れない。出所と取ってくる場所は assets/audio/CREDITS.md）。
//   ffmpeg が要る。
//
// 形式
//   どれも WAV（16 ビット・一つの声部）。撃つ音は打鍵と同時に鳴らないと気持ち悪く、MP3 や AAC は頭に
//   無音の詰め物が入るので使わない。路地の背景の音は継ぎ目なく回すので、なおさら詰め物の無い WAV にする。
//   声と背景は高い音が要らないので、標本化の周波数を下げて軽くする。
//
// 音量
//   どれも山を -1dB に揃えて書く。鳴らすときの釣り合いは assets/js/alley/sfx.js の側で決める。

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'tools/bake/in/snd');
const OUT = join(ROOT, 'assets/audio/alley');

/**
 * 切り出す音。from = 元の録音、at / dur = 切り出す位置と長さ（秒）、rate = 標本化の周波数、
 * fade = 終わりを消していく長さ（秒）、af = ほかに掛けるフィルター
 */
/** 頭の無音を落とす（鳴らした瞬間に音が出るように） */
const LEAD = 'silenceremove=start_periods=1:start_threshold=-45dB';

const CUTS = {
  // 撃つ（Free Firearm Sound Library。近くで録った拳銃。一発ずつ、余韻の頭まで）
  shot1: { from: 'X_39P.wav', at: 1.404, dur: 0.7, rate: 44100, fade: 0.25 },
  shot2: { from: 'X_39P.wav', at: 6.441, dur: 0.7, rate: 44100, fade: 0.25 },
  shot3: { from: 'X_39P.wav', at: 10.657, dur: 0.7, rate: 44100, fade: 0.25 },
  shot4: { from: 'A_42P.wav', at: 0.938, dur: 0.7, rate: 44100, fade: 0.25 },
  shot5: { from: 'A_42P.wav', at: 4.998, dur: 0.7, rate: 44100, fade: 0.25 },
  // 外した（装填の音のうち、小さな «カチッ» の一つ）
  dry: { from: 'gunreload1.wav', at: 0.68, dur: 0.08, rate: 44100, fade: 0.03 },
  // 弾込め（同じ装填の録音を丸ごと。次の場所へ歩き出したときに鳴らす）
  reload: { from: 'gunreload1.wav', at: 0.05, rate: 44100, fade: 0.1 },
  // 当たった・倒れた・攻撃を受けた
  impact: { from: 'sfx100v2_hit_02.ogg', rate: 44100, fade: 0.1 },
  fall: { from: 'sfx100v2_hit_01.ogg', rate: 22050, fade: 0.15, af: 'lowpass=f=900' },
  swipe: { from: 'sfx100v2_air_03.ogg', rate: 22050, fade: 0.08 },
  // 歩く
  step1: { from: 'sfx100v2_footstep_01.ogg', rate: 22050, fade: 0.08, af: LEAD },
  step2: { from: 'sfx100v2_footstep_02.ogg', rate: 22050, fade: 0.08, af: LEAD },
  // ゾンビの声。moan = 迫りながらうめく、growl = 攻撃・倒れる、pain = 撃たれる
  moan1: { from: 'darsycho__zombie-moans_0.ogg', at: 0.15, dur: 3.0, rate: 22050, fade: 0.3 },
  moan2: { from: 'darsycho__zombie-moans_0.ogg', at: 3.59, dur: 2.75, rate: 22050, fade: 0.3 },
  moan3: { from: 'darsycho__zombie-moans_0.ogg', at: 6.54, dur: 2.62, rate: 22050, fade: 0.3 },
  moan4: { from: 'darsycho__zombie-moans_0.ogg', at: 10.36, dur: 4.23, rate: 22050, fade: 0.4 },
  // undead-*.ogg は最後の 0.1 秒ほどに «プツッ» が入っているので、その手前で切る
  moan5: { from: 'undead-1.ogg', at: 0, dur: 2.05, rate: 22050, fade: 0.25 },
  moan6: { from: 'undead-2.ogg', at: 0, dur: 1.65, rate: 22050, fade: 0.25 },
  moan7: { from: 'undead-3.ogg', at: 0, dur: 1.87, rate: 22050, fade: 0.25 },
  moan8: { from: 'undead-4.ogg', at: 0, dur: 1.3, rate: 22050, fade: 0.25 },
  growl1: { from: 'darsycho__zombie-moans_0.ogg', at: 9.25, dur: 0.99, rate: 22050, fade: 0.15 },
  growl2: { from: 'darsycho__zombie-moans_0.ogg', at: 14.78, dur: 0.95, rate: 22050, fade: 0.15 },
  growl3: { from: 'fastzombie1.ogg', rate: 22050, fade: 0.08 },
  pain1: { from: 'Monster-1.wav', rate: 22050, fade: 0.1, af: LEAD },
  pain2: { from: 'Monster-2.wav', rate: 22050, fade: 0.1, af: LEAD },
  pain3: { from: 'Monster-3.wav', rate: 22050, fade: 0.1, af: LEAD },
  // 路地の背景（遠くの道路。高い音を落として、壁の向こうから聞こえるように）。継ぎ目なく回すので切らない・消さない
  amb: { from: 'sfx100v2_loop_highway.ogg', rate: 16000, af: 'lowpass=f=1400' },
};

function run(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', ...args], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffmpeg を起動できない: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg が失敗した（${args.join(' ')}）\n${r.stderr.slice(-1500)}`);
  return r.stderr;
}

function duration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe が失敗した: ${file}\n${r.stderr}`);
  const d = Number(r.stdout.trim());
  if (!(d > 0)) throw new Error(`長さが読めない: ${file}`);
  return d;
}

function filters(c, len) {
  const f = ['aformat=channel_layouts=mono'];
  if (c.af) f.push(c.af);
  if (c.fade) f.push(`afade=t=out:st=${Math.max(0, len - c.fade).toFixed(3)}:d=${c.fade}`);
  return f;
}

for (const c of Object.values(CUTS)) {
  if (!existsSync(join(SRC, c.from))) throw new Error(`元の録音が無い: tools/bake/in/snd/${c.from}（assets/audio/CREDITS.md の場所から取ってくる）`);
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const [name, c] of Object.entries(CUTS)) {
  const src = join(SRC, c.from);
  const len = c.dur ?? duration(src) - (c.at ?? 0);
  const cut = [...(c.at != null ? ['-ss', String(c.at)] : []), '-i', src, ...(c.dur ? ['-t', String(c.dur)] : [])];
  // 一度目で山の高さを測り、二度目でそれを -1dB に持ち上げて書く
  const probe = run([...cut, '-af', [...filters(c, len), 'volumedetect'].join(','), '-f', 'null', '-']);
  const m = probe.match(/max_volume: (-?[\d.]+) dB/);
  if (!m) throw new Error(`${name}: 山の高さが測れない`);
  const gain = -1 - Number(m[1]);
  const out = join(OUT, `${name}.wav`);
  run(['-y', ...cut, '-af', [...filters(c, len), `volume=${gain.toFixed(2)}dB`].join(','), '-ar', String(c.rate), '-c:a', 'pcm_s16le', out]);
  console.log(`${name.padEnd(8)} ${duration(out).toFixed(2)}s  ${c.rate}Hz  +${gain.toFixed(1)}dB  ← ${c.from}`);
}
