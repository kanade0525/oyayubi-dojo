# 路地裏（alley.html）の 3D の素材

どれも配布元のライセンスのまま使っている。足すときはここに出所とライセンスを書く。
CC-BY のものを足したら、alley.html のタイトル画面のクレジット（assets/js/alley/main.js の `el.credit`）にも作者名を出す。

## ゾンビ（Sketchfab。すべて CC BY 4.0）

CC BY 4.0（https://creativecommons.org/licenses/by/4.0/）。作者名・元の場所・ライセンスを出せば、商用でも使える。
alley.html のタイトル画面の下にも同じものを出している（assets/js/alley/main.js の `ZOMBIE_CREDITS`）。

| ファイル | 題 | 作者 | 元の場所 |
| --- | --- | --- | --- |
| zombies/hazmat.glb | Zombie Hazmat | LxNazarov | https://sketchfab.com/3d-models/zombie-hazmat-49b3b4307f6a4d2386fdb02354158d04 |
| zombies/woman.glb | .fuse female zombie 1 | Leonardo Carvalho | https://sketchfab.com/3d-models/fuse-female-zombie-1-98415df5d3124381a46ccef5c2e02b71 |
| zombies/ghoul.glb | Zombie | pxltiger | https://sketchfab.com/3d-models/zombie-73ef58af341e46afba1da53366ed79cf |
| zombies/undead.glb | Possessed undead | giantSwing | https://sketchfab.com/3d-models/possessed-undead-7394bdf26d664810b42b83153411cf74 |
| zombies/pale.glb | Zombie Walk Test | OSCAR CREATIVO | https://sketchfab.com/3d-models/zombie-walk-test-165fd9342c364216bfdd8c2f1102223c |

手を加えたところ（どれも tools/bake-zombie.mjs で行う）:

- 配布物に付いていた動きは捨て、下の CC0 の動きを付け替えた
- 画像を 1024 px の JPEG に縮めた（透ける色の画像は PNG）。glb の隣の `zombies/<名前>/` に置く
- 身長を揃えた
- «Zombie Walk Test» は質感が three.js の読まない形式（KHR_materials_pbrSpecularGlossiness）なので、色の画像を付け直し、粗さを一律にした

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
