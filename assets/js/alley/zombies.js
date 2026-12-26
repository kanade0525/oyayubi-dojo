// 路地裏（alley.html）のゾンビの絵と動き。engine.js の state と events を見て動かすだけで、決まりは持たない。
//
// 動き（tools/bake-zombie.mjs で模型に焼き込んである。元は Quaternius の CC0 の動きの集）
//   walk … 迫ってくる。歩く速さ（approachMs から出る）に合わせて再生の速さを変え、足が滑って見えないようにする
//   attack … 攻撃（引っかき）。終わったら歩きに戻り、位置だけ押し戻す。
//            焼き込んである knock（Hit_Knockback）は尻もちをつく動きで、押し戻しに使うと座り込んでから急に歩き出すので使わない
//   hitChest / hitHead … 撃たれた（一打ごと）。歩きに «足し算» で重ねるので、撃たれながらも迫ってくる
//   death … 倒れる。倒れたまま残し、次の場所へ歩き出したら沈めて消す
//
// 位置
//   近さ p（0 = 出た所、1 = 攻撃する所）を、止まっている場所から SPAWN_D〜ATTACK_D の距離に写す。
//   engine は攻撃のあと p を一気に RECOIL_P へ戻すので、絵の距離はなめらかに追わせる（押し戻されて見える）。

import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../../vendor/three/addons/utils/SkeletonUtils.js';
import { ALLEY, SPAWN_D, ATTACK_D } from './stage.js';

const BASE = new URL('../../3d/zombies/', import.meta.url).href;
/** 歩きの動きを 1 倍で再生したときの進み（m/秒）。足が地面を滑らない速さを目で合わせた */
const NATURAL_SPEED = 0.72;
const NEED = ['walk', 'attack', 'hitChest', 'hitHead', 'death'];

export async function createZombies(stage, { model = 'city' } = {}) {
  const g = await new GLTFLoader().loadAsync(`${BASE}${model}.glb`);
  const clips = new Map(g.animations.map((c) => [c.name, c]));
  for (const n of NEED) if (!clips.has(n)) throw new Error(`ゾンビの模型 ${model}.glb に動き «${n}» が無い（tools/bake-zombie.mjs で焼き直す）`);
  // 撃たれた動きは «足し算» にして、歩きや攻撃の上に重ねる
  const additive = new Map(['hitChest', 'hitHead'].map((n) => {
    const c = THREE.AnimationUtils.makeClipAdditive(clips.get(n).clone(), 0);
    c.name = `${n}+`;
    return [n, c];
  }));
  g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });

  const { scene, camera } = stage;
  const views = new Map();
  let baseZ = 0;          // いま戦っている場所の z

  // 撃ったときの閃光。カメラのすぐ前に置いた点光源を一瞬だけ灯す（路地が銃火で照らされる）
  const flash = new THREE.PointLight(0xffd9a8, 0, 9, 2);
  scene.add(flash);
  let flashAt = -1e9;

  // 血しぶき。点の集まりを一つ持ち、使い回す
  const MAXP = 240;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(MAXP * 3);
  const pVel = new Float32Array(MAXP * 3);
  const pLife = new Float32Array(MAXP);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0x4a0606, size: 0.035, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false }));
  points.frustumCulled = false;
  scene.add(points);
  let pNext = 0;
  function splash(at, n = 10) {
    for (let i = 0; i < n; i++) {
      const k = pNext++ % MAXP;
      pPos.set([at.x, at.y, at.z], k * 3);
      pVel.set([(Math.random() - 0.5) * 1.6, Math.random() * 1.4 + 0.2, Math.random() * 1.2 + 0.2], k * 3);
      pLife[k] = 0.55 + Math.random() * 0.3;
    }
  }

  function make(z) {
    const obj = cloneSkinned(g.scene);
    obj.rotation.y = (Math.random() - 0.5) * 0.3;
    scene.add(obj);
    const mixer = new THREE.AnimationMixer(obj);
    const act = (name, { once = false, add = false } = {}) => {
      const a = mixer.clipAction(add ? additive.get(name) : clips.get(name));
      if (add) a.blendMode = THREE.AdditiveAnimationBlendMode;
      if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      return a;
    };
    const actions = {
      walk: act('walk'),
      attack: act('attack', { once: true }),
      death: act('death', { once: true }),
      hitChest: act('hitChest', { once: true, add: true }),
      hitHead: act('hitHead', { once: true, add: true }),
    };
    actions.walk.time = Math.random() * clips.get('walk').duration;
    actions.walk.play();
    let head = null, chest = null;
    obj.traverse((o) => {
      if (!o.isBone) return;
      if (!head && /Head$/.test(o.name)) head = o;
      if (!chest && /Spine2$/.test(o.name)) chest = o;
    });
    const v = { id: z.id, obj, mixer, actions, head, chest, shownD: SPAWN_D, state: 'walk', lane: z.lane, sinkAt: null, current: actions.walk };
    views.set(z.id, v);
    return v;
  }

  function to(v, name, fade = 0.2) {
    const next = v.actions[name];
    if (v.current === next) return;
    next.reset().play();
    v.current.crossFadeTo(next, fade, false);
    v.current = next;
  }

  const distOf = (p) => SPAWN_D - (SPAWN_D - ATTACK_D) * p;
  const _v = new THREE.Vector3();

  return {
    /** 波が始まった場所の z を覚える。ゾンビはここを基準に立つ */
    setBase(z) { baseZ = z; },

    /** engine の events を絵に流す */
    handle(events, now) {
      for (const e of events) {
        const v = views.get(e.id);
        if (e.type === 'hit' && v) {
          const a = Math.random() < 0.35 ? v.actions.hitHead : v.actions.hitChest;
          a.reset().setEffectiveWeight(0.9).play();
          v.chest?.getWorldPosition(_v);
          splash(_v, 8);
          flashAt = now;
        } else if (e.type === 'kill' && v) {
          to(v, 'death', 0.12);
          v.state = 'dead';
          v.head?.getWorldPosition(_v);
          splash(_v, 22);
        } else if (e.type === 'attack' && v) {
          to(v, 'attack', 0.15);
          v.state = 'attack';
        } else if (e.type === 'recover' && v) {
          to(v, 'walk', 0.35);
          v.state = 'walk';
        } else if (e.type === 'miss') {
          flashAt = now;
        } else if (e.type === 'advance') {
          // 次の場所へ歩き出したら、倒れているものを沈めて消す。歩き出してすぐ消すと、倒れたところが見えないので少し待つ
          for (const w of views.values()) if (w.state === 'dead' && w.sinkAt == null) w.sinkAt = now + 1800;
        }
      }
    },

    /** 毎フレーム。state から位置を合わせ、動きを進める */
    update(state, dt, now) {
      for (const z of state.zombies) {
        let v = views.get(z.id);
        if (!v) {
          if (z.state === 'dead') continue;
          v = make(z);
        }
        if (v.state !== 'dead') {
          const want = distOf(z.p);
          // 前へは engine どおり、後ろへ（攻撃のあと）は 0.5 秒ほどかけて下がる
          v.shownD = want < v.shownD ? want : v.shownD + (want - v.shownD) * Math.min(1, dt * 5);
          const speed = (SPAWN_D - ATTACK_D) / (z.approachMs / 1000);
          v.actions.walk.timeScale = Math.min(1.8, Math.max(0.85, speed / NATURAL_SPEED));
          // 遠いうちは路地の幅に散らばり、近づくほど正面へ寄る
          const spread = (ALLEY.width / 2 - 0.8) * (0.35 + 0.65 * (1 - z.p));
          v.obj.position.set(z.lane * spread, 0, baseZ - v.shownD);
        }
      }
      for (const [id, v] of views) {
        v.mixer.update(dt);
        if (v.sinkAt != null && now > v.sinkAt) {
          const k = (now - v.sinkAt) / 1200;
          v.obj.position.y = -k * 0.6;
          if (k >= 1) {
            scene.remove(v.obj);
            v.mixer.stopAllAction();
            views.delete(id);
          }
        }
      }
      // 閃光と血しぶき
      const f = Math.max(0, 1 - (now - flashAt) / 70);
      flash.intensity = f * 7;
      flash.position.copy(camera.position).add(_v.set(0.25, -0.2, -0.6));
      for (let k = 0; k < MAXP; k++) {
        if (pLife[k] <= 0) { pPos[k * 3 + 1] = -100; continue; }
        pLife[k] -= dt;
        pVel[k * 3 + 1] -= 9.8 * dt;
        for (let a = 0; a < 3; a++) pPos[k * 3 + a] += pVel[k * 3 + a] * dt;
        if (pPos[k * 3 + 1] < 0.005) { pPos[k * 3 + 1] = 0.005; pVel.fill(0, k * 3, k * 3 + 3); }
      }
      pGeo.attributes.position.needsUpdate = true;
    },

    /** 語の札を出す画面上の位置（CSS ピクセル）。頭の少し上。カメラの後ろなら null */
    labelAt(id, w, h) {
      const v = views.get(id);
      if (!v || !v.head) return null;
      v.head.getWorldPosition(_v);
      _v.y += 0.32;
      _v.project(camera);
      if (_v.z > 1) return null;
      return { x: (_v.x * 0.5 + 0.5) * w, y: (-_v.y * 0.5 + 0.5) * h, d: v.shownD };
    },
  };
}
