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
import { boneMap, absentBones, retarget, captureRest, toRest } from './retarget.js';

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
  // «Zombie Walk Test»（Sketchfab・OSCAR CREATIVO）。質感が KHR_materials_pbrSpecularGlossiness で書かれていて、
  // three.js はこの拡張を読まない（r147 で外した）ので白くなる。色の画像を付け直し、粗さは画像の光沢から決めず一律にする
  async specgloss(obj, base) {
    const tex = await new THREE.TextureLoader().loadAsync(`${base}textures/Scene_-_Root_diffuse.png`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;   // glTF の画像の向き
    obj.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) { m.map = tex; m.color.set(0xffffff); m.roughness = 0.78; m.metalness = 0; m.needsUpdate = true; }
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
    await PRESETS[preset](root, src.replace(/[^/]*$/, ''));
  }
  const mesh = skinnedOf(root);
  captureRest(mesh.skeleton);
  root.updateMatrixWorld(true);

  const map = boneMap(mesh.skeleton, scheme);
  const need = Object.keys(libs.ual2.map);
  const absent = new Set(absentBones(scheme));
  const missing = need.filter((c) => !map[c] && !absent.has(c) && !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(c));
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

  // 身長を揃え、足を床（y=0）に置く。モデルの休みの姿勢はかがんでいることがある（«Zombie Hazmat»）ので、
  // 動きの集の休みの姿勢（まっすぐ立った姿）をそのまま移した姿で測る。動きは骨の回転と腰の親の座標なので、
  // 焼いた後に根元を縮めても崩れない
  const stand = retarget(libs.ual2, dst, new THREE.AnimationClip('stand', 0.1, []), { name: 'stand' });
  const mx = new THREE.AnimationMixer(root);
  mx.clipAction(stand).play();
  mx.setTime(0.05);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  log('stand height (raw)', (box.max.y - box.min.y).toFixed(3), 'rest-pose height', new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).y.toFixed(3));
  root.scale.multiplyScalar(height / (box.max.y - box.min.y));
  root.updateMatrixWorld(true);
  root.position.y -= new THREE.Box3().setFromObject(root, true).min.y;
  mx.stopAllAction(); mx.uncacheRoot(root);
  toRest(mesh.skeleton);
  root.updateMatrixWorld(true);

  // 画像は 1024 px まで縮めて JPEG にする（配布物は 2048〜4096 の PNG で、一体 50MB を越えるものがある）。
  // 透ける質感（髪など）の色の画像だけは透明が要るので PNG のまま
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const clear = m.transparent || m.alphaTest > 0;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
        if (m[k]) m[k].userData.mimeType = k === 'map' && clear ? 'image/png' : 'image/jpeg';
      }
    }
  });

  // ゲームが札を出す頭と、血が出る胸の骨の名前を書いておく（glTF の extras に入る）。
  // 骨の名前は模型ごとに違い（mixamorigHead_06・Base_HumanHead_09・Head_Armature）、ゲームの側では当てられないため
  root.userData.alley = { head: map.Head.name, chest: (map.Spine2 ?? map.Spine).name };

  // 配布物に付いていた動き（あれば）は捨てる。出所の確かめられない動きを混ぜないため
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: true, maxTextureSize: 1024 });
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  window.__out = btoa(s);
  log('glb bytes', bytes.length);
}

main().then(() => { window.__ready = true; }, (e) => { console.log('ERR', e.message); window.__error = e.message; window.__ready = true; });
