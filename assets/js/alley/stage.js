// 路地裏（alley.html）の舞台。夜の路地、照明、カメラの歩き。
//
// なぜ実写の素材か
//   ゾンビを写実寄りにするなら、舞台も写実でないと敵だけが浮く。壁・床・小物は Poly Haven（CC0）の
//   実写の質感と模型を使う。形は箱と板の組み合わせで出せるもの（路地・壁・地面）に限り、
//   箱で出せない物（街灯・車・ごみ箱・配電盤）は模型を置く。出所は assets/3d/CREDITS.md。
//
// 照明
//   夜空の全周写真（HDRI）をごく弱く環境光に使い、月明かり（青い平行光）で輪郭を、
//   壁の灯（暖色のスポット）で足元を照らす。灯の模型は路地じゅうに置くが、影を落とす光は
//   SPOT_POOL 個だけで、カメラの近くの灯へ毎フレーム移す（光の数を変えるとシェーダーを作り直すので数は固定）。
//
// 画質（QUALITY）
//   重さの大半は «影を落とす光の数»・«描く解像度»・«光のにじみ（ブルーム）» で決まる。
//   M1 の GPU・1280×720・Retina で測ると、全部入り（high）は手元の Chrome でかくつくので、既定は mid にした。
//   影を落とす光の数を変えるとシェーダーを作り直すので、切り替えはタイトル画面でだけ行う（遊んでいる最中には変えない）。
//
// 灯のガラス
//   Poly Haven の壁の灯はガラスが «透過»（KHR_materials_transmission）で、three.js はこれを描くために
//   毎フレーム場面全体をもう一度別の画像へ描く（三角形の数が倍になっていた）。高さ 3.2m の小さなガラスなので、
//   読み込んだあと透過をやめ、ただの半透明にする。
//
// カメラ
//   路地を奥へ STOP_STEP m ずつ進み、止まった所で迎え撃つ。歩くあいだは上下に揺らす。
//   攻撃を受けたら揺さぶる（shake）。撃つたびに反動で少し跳ね上がる（kick。止めの一発は大きく）。

import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from '../../vendor/three/addons/loaders/HDRLoader.js';
import { EffectComposer } from '../../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../../vendor/three/addons/postprocessing/OutputPass.js';

const BASE = new URL('../../3d/', import.meta.url).href;

/** 路地の寸法（m） */
export const ALLEY = { width: 5.2, wallH: 7, eye: 1.62 };
/** 止まる場所の間隔。波ごとに一つ奥へ */
export const STOP_STEP = 7;
/** ゾンビが出る距離と、攻撃する距離（カメラから前へ） */
export const SPAWN_D = 11.5;
export const ATTACK_D = 1.25;
const SPOT_POOL = 3;

/**
 * 画質。pr = 描く解像度の上限（画面の画素に対する倍率）、spotShadows = 影を落とす壁の灯の数、
 * moonMap / spotMap = 影の画像の一辺、soft = 影の縁をぼかす、bloom = 光のにじみ
 */
export const QUALITY = {
  high: { label: '高い', pr: 1.5, shadows: true, soft: true, moonMap: 2048, spotShadows: 3, spotMap: 1024, bloom: true },
  mid: { label: '標準', pr: 1, shadows: true, soft: false, moonMap: 1024, spotShadows: 1, spotMap: 512, bloom: true },
  low: { label: '軽い', pr: 0.75, shadows: false, soft: false, moonMap: 512, spotShadows: 0, spotMap: 256, bloom: false },
};

const tl = new THREE.TextureLoader();

/** 実写の質感（Diffuse・nor_gl・arm = AO/粗さ/金属）。rx, ry は繰り返しの数 */
function pbr(id, rx, ry, extra = {}) {
  const t = (f, srgb) => {
    const x = tl.load(`${BASE}tex/${id}/${f}`);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.repeat.set(rx, ry);
    x.anisotropy = 8;
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  const arm = t('arm.jpg');
  return new THREE.MeshStandardMaterial({
    map: t('Diffuse.jpg', true), normalMap: t('nor_gl.jpg'), aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    metalness: 0, roughness: 1, ...extra,
  });
}

export async function createStage(canvas, { stops, quality }) {
  if (!QUALITY[quality]) throw new Error(`画質 «${quality}» は QUALITY に無い`);
  const W = () => canvas.clientWidth || innerWidth;
  const H = () => canvas.clientHeight || innerHeight;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(W(), H(), false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const fogCol = new THREE.Color(0x0c1018);
  scene.fog = new THREE.FogExp2(fogCol, 0.038);
  const camera = new THREE.PerspectiveCamera(58, W() / H(), 0.05, 150);

  const len = (stops - 1) * STOP_STEP + 30;   // 路地の長さ。最後の止まる場所の先に 30m
  const zEnd = -len;
  const zStart = 6;
  const span = zStart - zEnd;
  const midZ = (zStart + zEnd) / 2;
  const { width: Wd, wallH: Hw } = ALLEY;

  // 地面・壁。繰り返しの数は質感の実寸（Poly Haven の表記で 2〜3m 角）に合わせる
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(Wd + 0.4, span), pbr('asphalt_02', 2.2, span / 2.4, { roughness: 0.72 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = midZ;
  ground.receiveShadow = true;
  const wallL = new THREE.Mesh(new THREE.PlaneGeometry(span, Hw), pbr('factory_brick', span / 2.5, Hw / 2.5));
  wallL.rotation.y = Math.PI / 2;
  wallL.position.set(-Wd / 2, Hw / 2, midZ);
  wallL.receiveShadow = true;
  const wallR = new THREE.Mesh(new THREE.PlaneGeometry(span, Hw), pbr('concrete_wall_007', span / 3, Hw / 3));
  wallR.rotation.y = -Math.PI / 2;
  wallR.position.set(Wd / 2, Hw / 2, midZ);
  wallR.receiveShadow = true;
  const wallEnd = new THREE.Mesh(new THREE.PlaneGeometry(Wd, Hw), pbr('brick_wall_006', Wd / 2.5, Hw / 2.5));
  wallEnd.position.set(0, Hw / 2, zEnd);
  wallEnd.receiveShadow = true;
  scene.add(ground, wallL, wallR, wallEnd);

  // 夜空の全周写真。環境光と、壁のあいだに見える空
  const pm = new THREE.PMREMGenerator(renderer);
  const hdr = await new HDRLoader().loadAsync(`${BASE}env/dikhololo_night_1k.hdr`);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const env = pm.fromEquirectangular(hdr).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.32;
  scene.background = hdr;
  scene.backgroundIntensity = 0.06;
  pm.dispose();

  // 月明かり。影は路地全体ではなくカメラの周りだけ（毎フレーム追う）
  const moon = new THREE.DirectionalLight(0x8ea4d6, 0.55);
  Object.assign(moon.shadow.camera, { left: -6, right: 6, top: 16, bottom: -16, near: 1, far: 60 });
  moon.shadow.bias = -0.0005;
  scene.add(moon, moon.target);

  // 小物。位置は路地の z に沿って並べる。止まる場所（0, -7, -14, …）の手前と奥に何かが見えるように
  const gl = new GLTFLoader();
  const cache = new Map();
  async function prop(id, pos, rotY = 0) {
    if (!cache.has(id)) cache.set(id, gl.loadAsync(`${BASE}props/${id}/${id}_1k.gltf`));
    const g = await cache.get(id);
    const o = g.scene.clone(true);
    o.position.set(...pos);
    o.rotation.y = rotY;
    o.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      for (const mat of [].concat(m.material)) {
        if (!(mat.transmission > 0)) continue;
        mat.transmission = 0;
        mat.transparent = true;
        mat.opacity = 0.35;
        mat.depthWrite = false;
      }
    });
    scene.add(o);
    return o;
  }
  const L = -Wd / 2, R = Wd / 2;
  const lampZ = [];
  for (let z = -3, i = 0; z > zEnd + 3; z -= 6.5, i++) lampZ.push({ z, side: i % 2 ? R : L });
  const placing = [
    prop('rollershutter_door', [R - 0.02, 0, -6], -Math.PI / 2),
    prop('rollershutter_door', [L + 0.02, 0, -27], Math.PI / 2),
    prop('power_box_01', [L + 0.15, 1.15, -4], Math.PI / 2),
    prop('power_box_01', [R - 0.15, 1.15, -33], -Math.PI / 2),
    prop('metal_trash_can', [L + 0.55, 0, -9.5], 0.35),
    prop('metal_trash_can', [R - 0.6, 0, -23], -2.6),
    prop('cardboard_box_01', [L + 0.5, 0, -10.8], 0.9),
    prop('cardboard_box_01', [L + 0.45, 0.34, -10.7], 0.3),
    prop('cardboard_box_01', [R - 0.55, 0, -13], -0.3),
    prop('cardboard_box_01', [R - 0.5, 0, -36], 1.2),
    prop('covered_car', [R - 1.15, 0, -18.5], 0.04),
    prop('concrete_road_barrier', [L + 1.0, 0, -30], 0.15),
    prop('concrete_road_barrier', [R - 1.1, 0, -44], -0.1),
    prop('street_lamp_01', [L + 0.3, 0, zEnd + 6], Math.PI / 2),
    ...lampZ.map(({ z, side }) => prop('industrial_wall_lamp', [side + (side < 0 ? 0.05 : -0.05), 3.2, z], side < 0 ? Math.PI / 2 : -Math.PI / 2)),
  ];
  await Promise.all(placing);

  // 壁の灯の光。SPOT_POOL 個をカメラの近くの灯へ移して使う
  const spots = [];
  for (let i = 0; i < SPOT_POOL; i++) {
    const s = new THREE.SpotLight(0xffb066, 42, 15, 0.95, 0.55, 2);
    s.shadow.bias = -0.0008;
    s.shadow.camera.near = 0.2;
    scene.add(s, s.target);
    spots.push(s);
  }
  // 遠くの灯は影なしの点光源で、奥行きの目印にする
  const farLights = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PointLight(0xffa860, 9, 9, 2);
    scene.add(p);
    farLights.push(p);
  }
  const street = new THREE.PointLight(0xffd7a0, 28, 18, 2);
  street.position.set(L + 1.4, 5.6, zEnd + 6);
  scene.add(street);

  function placeLights(camZ) {
    const ahead = lampZ.filter((l) => l.z < camZ + 4).sort((a, b) => b.z - a.z);
    ahead.slice(0, SPOT_POOL).forEach((l, i) => {
      const s = spots[i];
      const x = l.side + (l.side < 0 ? 0.4 : -0.4);
      s.position.set(x, 3.1, l.z);
      s.target.position.set(x * 0.15, 0, l.z - 1.2);
    });
    ahead.slice(SPOT_POOL, SPOT_POOL + farLights.length).forEach((l, i) => {
      farLights[i].position.set(l.side + (l.side < 0 ? 0.5 : -0.5), 3.0, l.z);
    });
    moon.position.set(-6, 14, camZ - 2);
    moon.target.position.set(0, 0, camZ - 12);
  }

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.32, 0.6, 0.88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let q = null;
  /** 画質を当てる。影の数が変わるとシェーダーを作り直すので、全部の素材に作り直しの印を付ける */
  function setQuality(name) {
    const next = QUALITY[name];
    if (!next) throw new Error(`画質 «${name}» は QUALITY に無い`);
    q = next;
    const setMap = (light, size, on) => {
      light.castShadow = on;
      if (light.shadow.mapSize.x !== size) {
        light.shadow.mapSize.set(size, size);
        light.shadow.map?.dispose();
        light.shadow.map = null;
      }
    };
    renderer.shadowMap.enabled = q.shadows;
    renderer.shadowMap.type = q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    setMap(moon, q.moonMap, q.shadows);
    spots.forEach((s, i) => setMap(s, q.spotMap, q.shadows && i < q.spotShadows));
    bloom.enabled = q.bloom;
    renderer.setPixelRatio(Math.min(devicePixelRatio, q.pr));
    composer.setPixelRatio(renderer.getPixelRatio());
    resize();
    scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }

  // カメラの歩き
  let fromZ = 0, toZ = 0, walkStart = 0, walkMs = 1;
  let shakeUntil = 0, shakeAt = 0;
  let kickAt = -1e9, kickK = 0;
  const stopZ = (k) => -k * STOP_STEP;

  function resize() {
    camera.aspect = W() / H();
    camera.updateProjectionMatrix();
    renderer.setSize(W(), H(), false);
    composer.setSize(W(), H());
  }
  addEventListener('resize', resize);
  setQuality(quality);

  /** いまのカメラの z（路地の奥がマイナス） */
  function camZAt(t) {
    const k = Math.min(1, Math.max(0, (t - walkStart) / walkMs));
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    return fromZ + (toZ - fromZ) * e;
  }

  return {
    scene,
    camera,
    renderer,
    setQuality,
    /** k 番目の止まる場所へ今すぐ置く */
    jumpTo(k) { fromZ = toZ = stopZ(k); walkStart = 0; walkMs = 1; },
    /** k 番目の止まる場所へ ms かけて歩く */
    walkTo(k, t, ms) { fromZ = camZAt(t); toZ = stopZ(k); walkStart = t; walkMs = ms; },
    /** カメラの z（ゾンビの位置の基準） */
    camZ: (t) => camZAt(t),
    shake(t) { shakeAt = t; shakeUntil = t + 450; },
    /** 撃った反動。k = 1 が普通の一発 */
    kick(t, k = 1) { kickAt = t; kickK = k; },
    render(t) {
      const z = camZAt(t);
      const walking = t < walkStart + walkMs && toZ !== fromZ;
      const bob = walking ? Math.sin((t - walkStart) / 155) * 0.035 : Math.sin(t / 1400) * 0.006;
      const sway = walking ? Math.sin((t - walkStart) / 310) * 0.02 : Math.sin(t / 2300) * 0.008;
      let sx = 0, sy = 0;
      if (t < shakeUntil) {
        const k = 1 - (t - shakeAt) / (shakeUntil - shakeAt);
        sx = (Math.sin(t * 0.09) + Math.sin(t * 0.23)) * 0.03 * k;
        sy = Math.cos(t * 0.11) * 0.03 * k;
      }
      // 反動：一瞬で跳ね上がり、0.1 秒ほどで戻る
      const ka = t - kickAt;
      const kick = ka < 0 ? 0 : kickK * (ka < 18 ? ka / 18 : Math.exp(-(ka - 18) / 70));
      camera.position.set(sway + sx, ALLEY.eye + bob + sy, z + kick * 0.025);
      camera.lookAt(sway * 0.5 + sx * 2, ALLEY.eye - 0.12 + sy * 2 + kick * 0.09, z - 10);
      placeLights(z);
      // にじみが無いときは後処理を通さず直接描く（後処理の画像を一枚ぶん描かずに済む）
      if (q.bloom) composer.render();
      else renderer.render(scene, camera);
    },
  };
}
