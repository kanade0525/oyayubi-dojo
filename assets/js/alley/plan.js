// 路地裏（alley.html）の数値。迫ってくるゾンビを、頭に出た語を打って倒すゲーム。
//
// 下敷きにしたジャンルの代表作（The Typing of the Dead、2000 年。日本語 PC 版 2004/2005）の説明書と攻略記事から
// 遊びの仕組みと数値を拾った（2026-12-21 調べ）。名前・キャラクター・見た目は写さない。仕組みと数値だけ。
// 出典で分かった数値は «出典» と書き、見つからずにこちらで決めた数値は «こちらで決めた» と書く。
//
// 出典
//   [US] ドリームキャスト版 米国向け説明書（SEGA, 2000）https://archive.org/details/Typing_of_the_Dead_The_2000_Sega_US
//   [JP] 日本語 PC 版 説明書（2005 年版）https://archive.org/details/the-typing-of-the-dead-2005-pc-manual-jp
//   [SDA] スピードランの情報ページ（観察値・未確認と明記）https://kb.speeddemosarchive.com/Talk:The_Typing_of_the_Dead
//
// 仕組み（出典）
//   - 打ちたい敵の語の先頭の一字を打つと、その敵に狙いが固定される。固定中はほかの語を打てない [US p.4][JP p.9-10]
//   - 固定は解除できる（本家は Esc。ここでは Esc を «やめてタイトルへ» に使っているので Backspace。続編の Overkill と同じ）。
//     解除すると、それまで打った字は消える [US][JP p.9]
//   - 打ち間違えても語は打ち直しにならず続けて打てる。«間違えずに倒した敵の連続数» が 0 に戻る [US][JP p.10]
//   - 敵が近づくと語の枠の色が変わり、点滅は攻撃の合図 [US p.8][JP p.10]
//   - 一回の攻撃でライフが 1 減る [US p.9]。初期ライフ 3、最大 5
//   - 間違えずに倒し続けるとボーナスゲージが溜まり、満タンでライフが 1 戻る。最大のときは代わりに 150 点 [US p.23][JP p.10]
//   - 語ごとに、打ち始めから打ち終わりまでの時間で評価が付く（日本語版は S〜E の 6 段階）[JP p.10]
//   - 章の終わりに、評価ごとのボーナスと正確さのボーナスが足される [US p.14, p.23][JP p.14]

/** ライフ（出典） */
export const LIFE_START = 3;
export const LIFE_MAX = 5;

/** ライフが最大のときにゲージが満タンになったら入る点（出典 [US p.23]） */
export const GAUGE_FULL_AT_MAX = 150;

/**
 * ボーナスゲージ（こちらで決めた）。満タンの量と、間違えずに倒したときに溜まる量。
 * 本家は «連続数が大きいほど多く溜まる» とだけあり、量は見つからなかった。
 * 連続 1 体目で 1、5 体目以降は 5 溜まり、満タン 20。間違えずに 6〜7 体続けて倒すと一つ戻る
 */
export const GAUGE_MAX = 20;
export const gaugeGain = (streak) => Math.min(5, Math.max(1, streak));

/**
 * 語ごとの評価（しきい値はこちらで決めた）。打ち始め（狙いを固定した一打）から打ち切った一打までの、
 * 一打あたりの秒数で決める。本家の S・A のしきい値は見つからなかった。
 * 本家のドリル（1 文字あたり 0.2 / 0.3 / 0.4 / 0.5 秒が A〜D の上限、[SDA]・未確認）に合わせ、S は 0.15 秒とした。
 * 一打あたりで測るので、親指シフト（一字一打）はローマ字（一字二打ほど）より同じ字数で打数が少ない
 */
export const GRADES = [
  { id: 'S', maxSec: 0.15 },
  { id: 'A', maxSec: 0.2 },
  { id: 'B', maxSec: 0.3 },
  { id: 'C', maxSec: 0.4 },
  { id: 'D', maxSec: 0.5 },
  { id: 'E', maxSec: Infinity },
];

/** 評価ボーナス（A〜E は出典 [US p.23]。S は日本語版にあるが点が見つからず、こちらで決めた） */
export const GRADE_BONUS = { S: 50, A: 35, B: 20, C: 15, D: 10, E: 5 };

/**
 * 正確さボーナス（出典 [US p.23][JP p.14]）。正確さ ≥ min のとき pt。
 * 説明書には 85〜81% が 300 点と刷ってあるが、前後の並び（90〜86% が 200）から 100 の誤植と見て 100 にした
 */
export const ACCURACY_BONUS = [
  { min: 100, pt: 1200 },
  { min: 98, pt: 800 },
  { min: 96, pt: 600 },
  { min: 94, pt: 400 },
  { min: 91, pt: 300 },
  { min: 86, pt: 200 },
  { min: 81, pt: 100 },
  { min: 0, pt: 0 },
];

/** 倒したときの点（こちらで決めた。本家は «語が長いほど高い» とだけあり、数値は見つからなかった） */
export const killPoints = (chars) => 10 * chars;

/**
 * 攻撃の段取り（こちらで決めた）。
 *   ATTACK_HIT_MS … 攻撃を始めてからライフが減るまで（振りかぶって当たるまで。動きの «引っかき» に合わせる）
 *   ATTACK_MS     … 攻撃の動きの長さ。終わったら少し下がって（RECOIL_P）また迫ってくる
 *   WARN_P        … 語の枠が点滅を始める近さ（0 = 出たところ、1 = 攻撃する所）
 *   NEAR_P        … 枠の色が «近い» に変わる近さ
 */
export const ATTACK_HIT_MS = 700;
export const ATTACK_MS = 1800;
export const RECOIL_P = 0.72;
export const WARN_P = 0.86;
export const NEAR_P = 0.55;

/** 波と波のあいだに次の場所へ歩く時間（こちらで決めた） */
export const ADVANCE_MS = 3200;

/**
 * 波（こちらで決めた）。本家の 1 章をまねて、路地を奥へ進みながら 7 回迎え撃つ。
 *   count    … その波で出る数
 *   alive    … 同時に出ている数の上限（本家の上限は見つからなかった。最後の波で 4）
 *   gapMs    … 次が出るまでの間（前が倒れたらすぐ出すのではなく、最低この間を空ける）
 *   approachMs … 出てから攻撃する所まで歩いてくる時間。本家の第 1 章の最初の敵は 5〜9 秒 [SDA・観察値]。
 *                8.5 秒から始めて 6 秒まで縮める
 *   len      … 語の字数（かな）の帯。本家も進むほど長くなる
 */
export const WAVES = [
  { count: 2, alive: 1, gapMs: 1200, approachMs: 8500, len: [2, 3] },
  { count: 3, alive: 2, gapMs: 1800, approachMs: 8000, len: [2, 4] },
  { count: 4, alive: 2, gapMs: 1600, approachMs: 7500, len: [3, 5] },
  { count: 5, alive: 3, gapMs: 1500, approachMs: 7000, len: [3, 6] },
  { count: 5, alive: 3, gapMs: 1400, approachMs: 6500, len: [4, 7] },
  { count: 6, alive: 3, gapMs: 1300, approachMs: 6000, len: [4, 8] },
  { count: 7, alive: 4, gapMs: 1200, approachMs: 6000, len: [5, 10] },
];
