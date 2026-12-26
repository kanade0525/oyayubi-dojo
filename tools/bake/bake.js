// ゾンビのモデルに、CC0 の動きの集から動きを移して一つの glb に焼き込む。
// tools/bake-zombie.mjs が画面なしの Chrome でこのページを開き、出来た glb を受け取って assets/3d/zombies/ に書く。
//
// なぜ前もって焼くか
//   ゲームの画面で毎回移すと、動きの集（UAL1 6.6MB・UAL2 8MB）を読み込むことになる。
//   使う 7 本だけをモデルの骨に移して持てば、一体 1〜数 MB で済み、読み込んだらすぐ動く。
//
// 入力（tools/bake/in/。git には入れない。配布元と取り方は tools/bake-zombie.mjs の冒頭）
//   ?src=  モデル（glTF / glb / FBX）  ?scheme= mixamo（既定）
//   ?preset= モデルごとの下ごしらえ（PRESETS）  ?height= 身長 m（既定 1.75）
import * as THREE from '../../assets/vendor/three/three.module.js';
import { GLTFLoader } from '../../assets/vendor/three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from '../../assets/vendor/three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from '../../assets/vendor/three/addons/exporters/GLTFExporter.js';
import { boneMap, retarget, captureRest, toRest } from './retarget.js';

const q = new URLSearchParams(location.search);
const log = (...a) => console.log(...a);

// ゲームが使う名前 → 動きの集の中の名前。ゲーム側（assets/js/alley/zombies.js）はこの左の名前で引く
const CLIPS = [
  ['idle', 'ual2', 'Zombie_Idle_Loop'],
  ['walk', 'ual2', 'Zombie_Walk_Fwd_Loop'],
  ['attack', 'ual2', 'Zombie_Scratch'],
  ['rise', 'ual2', 'LayToIdle'],
  ['hitChest', 'ual1', 'Hit_Chest'],
  ['hitHead', 'ual1', 'Hit_Head'],
  ['death', 'ual1', 'Death01'],
];

// モデルごとの下ごしらえ。配布物の質感が使えないときに、ここで差し替える
const PRESETS = {
  // Male City Zombie（OpenGameArt・CC0）。同梱の質感の画像は焼き方が崩れていて使えない
  // （引き伸ばされた色の破片になっている）ので、服と肌を単色の質感に替える。仮置き用
  mcz(obj) {
    const cloth = new THREE.MeshStandardMaterial({ name: 'cloth', color: 0x2e2c29, roughness: 0.92 });
    const skin = new THREE.MeshStandardMaterial({ name: 'skin', color: 0x8b8a7a, roughness: 0.62 });
    const dark = new THREE.MeshStandardMaterial({ name: 'dark', color: 0x1a1414, roughness: 0.7 });
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const ms = [].concat(o.material).map((m) => (/Outfit/i.test(m.name) ? cloth : /Body/i.test(m.name) ? skin : dark));
      o.material = ms.length === 1 ? ms[0] : ms;
    });
  },
};

function skinnedOf(obj) {
  let s = null;
  obj.traverse((o) => { if (o.isSkinnedMesh && !s) s = o; });
  if (!s) throw new Error('骨の付いたメッシュが無い');
  return s;
}

async function loadAny(url) {
  if (/\.fbx$/i.test(url)) {
    const o = await new FBXLoader().loadAsync(url);
    return { root: o, animations: o.animations };
  }
  const g = await new GLTFLoader().loadAsync(url);
  return { root: g.scene, animations: g.animations };
}

async function main() {
  const src = q.get('src');
  if (!src) throw new Error('?src= が無い');
  const scheme = q.get('scheme') || 'mixamo';
  const height = Number(q.get('height') || 1.75);

  const libs = {};
  for (const [key, url, sch] of [['ual2', '/tools/bake/in/UAL2_Standard.glb', 'ue'], ['ual1', '/tools/bake/in/AnimationLibrary_Godot_Standard.glb', 'rig']]) {
    const g = await new GLTFLoader().loadAsync(url);
    const mesh = skinnedOf(g.scene);
    captureRest(mesh.skeleton);
    libs[key] = { root: g.scene, skeleton: mesh.skeleton, map: boneMap(mesh.skeleton, sch), clips: g.animations };
  }

  const model = await loadAny(src);
  const root = model.root;
  const preset = q.get('preset');
  if (preset) {
    if (!PRESETS[preset]) throw new Error(`下ごしらえ ${preset} が無い`);
    PRESETS[preset](root);
  }
  const mesh = skinnedOf(root);
  captureRest(mesh.skeleton);
  root.updateMatrixWorld(true);
  // 身長を揃え、足を床（y=0）に置く。休みの姿勢で測る
  const box = new THREE.Box3().setFromObject(root);
  root.scale.multiplyScalar(height / (box.max.y - box.min.y));
  root.updateMatrixWorld(true);
  root.position.y -= new THREE.Box3().setFromObject(root).min.y;
  root.updateMatrixWorld(true);

  const map = boneMap(mesh.skeleton, scheme);
  const need = Object.keys(libs.ual2.map);
  const missing = need.filter((c) => !map[c] && !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(c));
  if (missing.length) throw new Error(`モデルの骨に当たらない: ${missing.join(', ')}`);
  log('mapped', Object.keys(map).length, '/', need.length);

  const dst = { root, skeleton: mesh.skeleton, map };
  const clips = CLIPS.map(([name, lib, from]) => {
    const L = libs[lib];
    const clip = L.clips.find((c) => c.name === from);
    if (!clip) throw new Error(`${lib} に ${from} が無い`);
    return retarget(L, dst, clip, { name });
  });
  toRest(mesh.skeleton);
  log('clips', clips.map((c) => `${c.name}:${c.duration.toFixed(2)}`).join(' '));

  // 配布物に付いていた動き（あれば）は捨てる。出所の確かめられない動きを混ぜないため
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: true });
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  window.__out = btoa(s);
  log('glb bytes', bytes.length);
}

main().then(() => { window.__ready = true; }, (e) => { console.log('ERR', e.message); window.__error = e.message; window.__ready = true; });
