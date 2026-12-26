# 効果音の出所

路地裏（alley.html）の効果音は、どれも OpenGameArt で CC0（権利の放棄）として配られている録音から切り出した。
CC0 なので表記の義務は無いが、出所を残す。切り出し方（位置・長さ・音量・フィルター）は `tools/alley-sounds.mjs` にあり、
元の録音を `tools/bake/in/snd/` に置いて `node tools/alley-sounds.mjs` を動かすと `assets/audio/alley/` を作り直せる。

## 使った録音

- **The Free Firearm Sound Library**（Ben Jaszczak・Brian Nelson・Kevin Heras・Matthew Nanney）CC0
  https://opengameart.org/content/the-free-firearm-sound-library
  → `shot1`〜`shot3`（Walther PPQ、`Walther PPQ/X_39P.wav`）、`shot4`・`shot5`（1911、`1911/A_42P.wav`）
- **gun reload sounds** CC0
  https://opengameart.org/content/gun-reload-sounds
  → `dry`（`gunreload1.wav` の小さな «カチッ» 一つ）、`reload`（`gunreload1.wav` を丸ごと）
- **zombie moans**（Darsycho）CC0
  https://opengameart.org/content/zombie-moans
  → `moan1`〜`moan4`・`growl1`・`growl2`（`darsycho__zombie-moans_0.ogg` を区切った）
- **Undead Moans**（AntumDeluge）CC0
  https://opengameart.org/content/undead-moans
  → `moan5`〜`moan8`（`undead-1.ogg`〜`undead-4.ogg`。最後の «プツッ» の手前で切った）
- **zombie noises and moans**（ianzazz）CC0
  https://opengameart.org/content/zombie-noises-and-moans
  → `growl3`（`fastzombie1.ogg`）
- **Monster Sound Pack, Volume 1**（Ogrebane）CC0
  https://opengameart.org/content/monster-sound-pack-volume-1
  → `pain1`〜`pain3`（`Monster-1.wav`〜`Monster-3.wav`）
- **100 CC0 SFX #2**（rubberduck）CC0
  https://opengameart.org/content/100-cc0-sfx-2
  → `impact`（`hit_02`）、`fall`（`hit_01` を低く）、`swipe`（`air_03`）、`step1`・`step2`（`footstep_01`・`02`）、`amb`（`loop_highway` を低く）

## 手を加えたこと

一つの声部にまとめ、山を -1dB に揃え、終わりを消していく形にした。声と背景は標本化の周波数を下げた。
路地の壁の響き（残響）と、次の音はページの中で合成している（録音ではない）：銃声に重ねる低い «ドン»、
薬莢が跳ねる音、狙いを決めた・外した音、ライフが残り一つのときの心音、ライフが戻る・場所が変わる・路地を抜けた・倒れたときの合図。
銃声は、山を丸めてそのあとの響きを持ち上げる飽和（tanh の曲線）を通して鳴らしている。
