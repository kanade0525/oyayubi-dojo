// 骨組みの違うモデルへ動きを移す（tools/bake-zombie.html だけが使う。ゲームの画面は読まない）。
//
// なぜ要るか
//   写実寄りのゾンビのモデルは、動きが 1 種類（歩きだけ等）しか付いていないことが多い。
//   歩く・攻撃・被弾・倒れるは、Quaternius の CC0 の動きの集（Universal Animation Library 1・2）から移す。
//   動きの集は骨の名前が二系統（UAL2 は Unreal 式、UAL1 は Blender の Rigify 式）で、
//   モデルの多くは Mixamo 式。正準名（Mixamo の名前から接頭辞を除いたもの）で三つを結ぶ。
//
// どう移すか
//   骨ごとに世界回転で移す。立ち姿（T 字・A 字）の差は、休みの姿勢での骨の向きを揃える回転 Ralign で吸収する。
//     目標の世界回転(t) = 元の世界回転(t) · 元の休み⁻¹ · Ralign · 目標の休み
//   休みの姿勢は skeleton.pose()（バインド時の姿勢）で、読み込んだ直後に一度だけ記録する（captureRest）。
//   同じ骨組みどうしで移すと元と一致すること、Mixamo 式の T 字のモデルへ歩き・被弾・倒れるが移ることを、
//   描画して確かめてある（2026-12-26）。
import * as THREE from '../../assets/vendor/three/three.module.js';

// 正準名 → 各方式の骨の名前
const SIDES = [['Left', 'l', 'L'], ['Right', 'r', 'R']];
export const CANON = (() => {
  const c = {
    Hips: { ue: 'pelvis', rig: 'DEF-hips' },
    Spine: { ue: 'spine_01', rig: 'DEF-spine.001' },
    Spine1: { ue: 'spine_02', rig: 'DEF-spine.002' },
    Spine2: { ue: 'spine_03', rig: 'DEF-spine.003' },
    Neck: { ue: 'neck_01', rig: 'DEF-neck' },
    Head: { ue: 'Head', rig: 'DEF-head' },
  };
  for (const [M, u, r] of SIDES) {
    Object.assign(c, {
      [`${M}Shoulder`]: { ue: `clavicle_${u}`, rig: `DEF-shoulder.${r}` },
      [`${M}Arm`]: { ue: `upperarm_${u}`, rig: `DEF-upper_arm.${r}` },
      [`${M}ForeArm`]: { ue: `lowerarm_${u}`, rig: `DEF-forearm.${r}` },
      [`${M}Hand`]: { ue: `hand_${u}`, rig: `DEF-hand.${r}` },
      [`${M}UpLeg`]: { ue: `thigh_${u}`, rig: `DEF-thigh.${r}` },
      [`${M}Leg`]: { ue: `calf_${u}`, rig: `DEF-shin.${r}` },
      [`${M}Foot`]: { ue: `foot_${u}`, rig: `DEF-foot.${r}` },
      [`${M}ToeBase`]: { ue: `ball_${u}`, rig: `DEF-toe.${r}` },
    });
    for (const [f, uf, rf] of [['Thumb', 'thumb', 'thumb'], ['Index', 'index', 'f_index'], ['Middle', 'middle', 'f_middle'], ['Ring', 'ring', 'f_ring'], ['Pinky', 'pinky', 'f_pinky']]) {
      for (const k of [1, 2, 3]) c[`${M}Hand${f}${k}`] = { ue: `${uf}_0${k}_${u}`, rig: `DEF-${rf}.0${k}.${r}` };
    }
  }
  // Sketchfab から落とした写実寄りのゾンビの骨組み（Mixamo 式でないもの）。名前は配布物の glTF のまま
  //   biped … 3ds Max の Biped（«Zombie»・pxltiger）。右脚だけ «Leg» が抜けた名前になっている
  //   undead … Blender で手で組んだ骨（«Possessed undead»・giantSwing）。背骨が 3 本で、腰の骨は Spine1。
  //            正準名の Spine1 に当たる骨は無い（null）。無い骨はとばして、その先の骨で向きを測る
  const biped = { Hips: 'Pelvis', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Ribcage', Neck: 'Neck', Head: 'Head',
    LeftShoulder: 'LArmCollarbone', LeftArm: 'LArmUpperarm', LeftForeArm: 'LArmForearm', LeftHand: 'LArmPalm',
    LeftUpLeg: 'LLegThigh', LeftLeg: 'LLegCalf', LeftFoot: 'LLegFoot', LeftToeBase: 'LLegDigit11',
    RightShoulder: 'RArmCollarbone', RightArm: 'RArmUpperarm', RightForeArm: 'RArmForearm', RightHand: 'RArmPalm',
    RightUpLeg: 'RThigh', RightLeg: 'RCalf', RightFoot: 'RFoot', RightToeBase: 'RDigit11' };
  for (const [k, v] of Object.entries(biped)) c[k].biped = `Base Human${v}`;
  const undead = { Hips: 'Spine1', Spine: 'Spine2', Spine1: null, Spine2: 'Spine3', Neck: 'Neck', Head: 'Head' };
  for (const [M, , r] of SIDES) Object.assign(undead, {
    [`${M}Shoulder`]: `Shoulder.${r}`, [`${M}Arm`]: `Arm1.${r}`, [`${M}ForeArm`]: `Arm2.${r}`, [`${M}Hand`]: `Wrist.${r}`,
    [`${M}UpLeg`]: `Leg1.${r}`, [`${M}Leg`]: `Leg2.${r}`, [`${M}Foot`]: `Foot1.${r}`, [`${M}ToeBase`]: `Foot2.${r}`,
    [`${M}HandIndex1`]: `Index1.${r}`, [`${M}HandMiddle1`]: `Middle1.${r}`, [`${M}HandThumb1`]: `Thumb1.${r}`,
  });
  for (const [k, v] of Object.entries(undead)) c[k].undead = v == null ? null : `${v}_Armature`;
  return c;
})();
// 骨の向きを測る子（正準名）
const CHILD = { Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head' };
for (const [M] of SIDES) {
  Object.assign(CHILD, { [`${M}Shoulder`]: `${M}Arm`, [`${M}Arm`]: `${M}ForeArm`, [`${M}ForeArm`]: `${M}Hand`, [`${M}Hand`]: `${M}HandMiddle1`, [`${M}UpLeg`]: `${M}Leg`, [`${M}Leg`]: `${M}Foot`, [`${M}Foot`]: `${M}ToeBase` });
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) { CHILD[`${M}Hand${f}1`] = `${M}Hand${f}2`; CHILD[`${M}Hand${f}2`] = `${M}Hand${f}3`; }
}

// Sketchfab の glTF は骨の名前の末尾に通し番号を付ける（mixamorig:Hips_01 など）。当てる前に外す
const bare = (name) => name.replace(/_\d+$/, '');

// 骨組みの中の骨を正準名で引く表を作る。scheme: 'ue' | 'rig' | 'biped' | 'undead' | 'mixamo'（接頭辞つきでも末尾で当てる）
export function boneMap(skeleton, scheme) {
  const m = {};
  const byName = new Map(skeleton.bones.map((b) => [bare(b.name), b]));
  for (const [canon, names] of Object.entries(CANON)) {
    if (scheme === 'mixamo') {
      // 末尾が正準名と一致する骨（mixamorig: などの接頭辞は問わない）。Spine と Spine1 のような重なりは末尾一致なら起きない
      const hit = skeleton.bones.filter((b) => bare(b.name).endsWith(canon)).sort((a, b) => a.name.length - b.name.length)[0];
      if (hit) m[canon] = hit;
    } else {
      if (!(scheme in names)) continue;
      if (names[scheme] == null) continue;   // その骨組みには無いと表に書いてある骨
      // GLTFLoader は名前の . : / [ ] を取り除き、空白を _ にする（PropertyBinding.sanitizeNodeName）ので、表の名前も同じ規則で整える
      const b = byName.get(THREE.PropertyBinding.sanitizeNodeName(names[scheme]));
      if (b) m[canon] = b;
    }
  }
  return m;
}
// 表で «無い» と書いた骨（当たらなくても誤りでないもの）
export function absentBones(scheme) {
  return Object.entries(CANON).filter(([, n]) => scheme in n && n[scheme] == null).map(([c]) => c);
}

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
function worldQ(b) { return b.getWorldQuaternion(new THREE.Quaternion()); }
function worldP(b) { return b.getWorldPosition(new THREE.Vector3()); }

// 休みの姿勢を、読み込んだ直後に一度だけ骨のローカル値として記録する。
// skeleton.pose() はバインド時の世界座標で骨を置き直すので、モデルを縮めたり動かしたりした後に呼ぶと骨だけがずれる
export function captureRest(skel) {
  skel.pose();
  skel.userData = skel.userData || {};
  skel.userData.rest = skel.bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
}
export function toRest(skel) {
  skel.userData.rest.forEach(([p, q, s], i) => { const b = skel.bones[i]; b.position.copy(p); b.quaternion.copy(q); b.scale.copy(s); });
}
function restInfo(root, skel, map) {
  toRest(skel); root.updateMatrixWorld(true);
  const info = {};
  for (const [c, b] of Object.entries(map)) {
    let k = CHILD[c];
    while (k && !map[k]) k = CHILD[k];   // 間の骨が無い骨組みでは、その先の骨で向きを測る
    const ch = k ? map[k] : null;
    info[c] = { q: worldQ(b), p: worldP(b), dir: ch ? worldP(ch).sub(worldP(b)).normalize() : null };
  }
  return info;
}

// src: {root, skeleton, map}, dst: 同じ。clip は src 上の AnimationClip。fps でサンプルし、dst の骨名の QuaternionKeyframeTrack を返す
export function retarget(src, dst, clip, { fps = 30, name = clip.name, hipsScale } = {}) {
  const sRest = restInfo(src.root, src.skeleton, src.map);
  const dRest = restInfo(dst.root, dst.skeleton, dst.map);
  const canons = Object.keys(dst.map).filter((c) => src.map[c]);
  const align = {};
  for (const c of canons) {
    const sd = sRest[c].dir, dd = dRest[c].dir;
    align[c] = sd && dd ? new THREE.Quaternion().setFromUnitVectors(dd, sd) : new THREE.Quaternion();
  }
  // 腰の高さの比で腰の移動を縮める。高さは足首の骨から測る（模型の原点が足元にあるとは限らない。
  // «Possessed undead» は原点が腰の近くにあり、原点から測ると比がほぼ 0 になって、倒れても腰が下りなかった）
  const hipH = (r) => r.Hips.p.y - (r.LeftFoot.p.y + r.RightFoot.p.y) / 2;
  const hs = hipsScale ?? hipH(dRest) / Math.max(1e-6, hipH(sRest));
  const mixer = new THREE.AnimationMixer(src.root);
  const act = mixer.clipAction(clip); act.play();
  const n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(n);
  const qv = {}; for (const c of canons) qv[c] = new Float32Array(n * 4);
  const hp = new Float32Array(n * 3);
  // dst は休みの姿勢から始め、親から順に回転を書き込む
  // 親から順に置く。skeleton.bones の並びは親から順とは限らない（FBX では背骨の上が腰より先に来ることがある）
  const depth = (b) => { let d = 0; for (let o = b.parent; o; o = o.parent) d++; return d; };
  const order = canons.slice().sort((a, b) => depth(dst.map[a]) - depth(dst.map[b]));
  const dHipsParent = dst.map.Hips.parent;
  for (let i = 0; i < n; i++) {
    const t = Math.min(clip.duration, i / fps); times[i] = t;
    mixer.setTime(t); src.root.updateMatrixWorld(true);
    toRest(dst.skeleton); dst.root.updateMatrixWorld(true);
    for (const c of order) {
      const sb = src.map[c], db = dst.map[c];
      const D = worldQ(sb).multiply(sRest[c].q.clone().invert());
      const want = D.multiply(align[c]).multiply(dRest[c].q);
      const pq = worldQ(db.parent);
      db.quaternion.copy(pq.invert().multiply(want));
      db.updateMatrixWorld(true);
      db.quaternion.toArray(qv[c], i * 4);
    }
    // 腰の位置：元の腰の移動（世界）を縮めて、目標の休みの腰へ足す → 親の座標へ
    const sp = worldP(src.map.Hips).sub(sRest.Hips.p).multiplyScalar(hs);
    const wp = dRest.Hips.p.clone().add(sp);
    dHipsParent.worldToLocal(wp); wp.toArray(hp, i * 3);
  }
  act.stop(); mixer.uncacheRoot(src.root);
  toRest(src.skeleton); toRest(dst.skeleton);
  const tracks = canons.map((c) => new THREE.QuaternionKeyframeTrack(`${dst.map[c].name}.quaternion`, times, qv[c]));
  tracks.push(new THREE.VectorKeyframeTrack(`${dst.map.Hips.name}.position`, times, hp));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}
