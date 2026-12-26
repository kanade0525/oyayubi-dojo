# 路地裏（alley.html）の 3D の素材

どれも配布元のライセンスのまま使っている。足すときはここに出所とライセンスを書く。
CC-BY のものを足したら、alley.html のタイトル画面のクレジット（assets/js/alley/main.js の `el.credit`）にも作者名を出す。

## ゾンビ

| ファイル | 元 | 作者 | ライセンス |
| --- | --- | --- | --- |
| zombies/city.glb（形だけ） | [Male City Zombie](https://opengameart.org/content/male-city-zombie-ready-for-use-in-game-engines) | OpenGameArt の投稿者（ABJAD BIRTH の開発者） | CC0 |

- **仮置き。** 写実寄りのモデル（Sketchfab から選んだもの）に差し替える予定。
- 同梱の質感の画像は焼き方が崩れていて使えないので、服と肌を単色の質感に替えている（tools/bake/bake.js の `PRESETS.mcz`）。
- 同梱の動きは Mixamo のもの（骨の名前 `mixamorig:` と動きの名前で分かる）。Mixamo の動きは CC0 として配り直せないので**使わず捨てた**。

## 動き（ゾンビに焼き込んだもの）

| 動き | 元 | 作者 | ライセンス |
| --- | --- | --- | --- |
| idle・walk・attack・rise | [Universal Animation Library 2](https://opengameart.org/content/universal-animation-library-2)（Zombie_Idle_Loop・Zombie_Walk_Fwd_Loop・Zombie_Scratch・LayToIdle） | Quaternius | CC0 |
| hitChest・hitHead・death | [Universal Animation Library](https://opengameart.org/content/universal-animation-library)（Hit_Chest・Hit_Head・Death01） | Quaternius | CC0 |

焼き込みの手順は tools/bake-zombie.mjs の冒頭。

## 舞台（Poly Haven。すべて CC0）

| ファイル | 元 |
| --- | --- |
| tex/asphalt_02 | https://polyhaven.com/a/asphalt_02 |
| tex/factory_brick | https://polyhaven.com/a/factory_brick |
| tex/concrete_wall_007 | https://polyhaven.com/a/concrete_wall_007 |
| tex/brick_wall_006 | https://polyhaven.com/a/brick_wall_006 |
| env/dikhololo_night_1k.hdr | https://polyhaven.com/a/dikhololo_night |
| props/street_lamp_01 | https://polyhaven.com/a/street_lamp_01 |
| props/covered_car | https://polyhaven.com/a/covered_car |
| props/cardboard_box_01 | https://polyhaven.com/a/cardboard_box_01 |
| props/metal_trash_can | https://polyhaven.com/a/metal_trash_can |
| props/concrete_road_barrier | https://polyhaven.com/a/concrete_road_barrier |
| props/rollershutter_door | https://polyhaven.com/a/rollershutter_door |
| props/power_box_01 | https://polyhaven.com/a/power_box_01 |
| props/industrial_wall_lamp | https://polyhaven.com/a/industrial_wall_lamp |

質感と模型は 1k の解像度。取り方は Poly Haven の API（`https://api.polyhaven.com/files/<id>`）。

## three.js

assets/vendor/three/ は three.js（MIT。assets/vendor/three/LICENSE）。版は assets/vendor/three/VERSION。
写し方は tools/vendor-three.mjs の冒頭。
