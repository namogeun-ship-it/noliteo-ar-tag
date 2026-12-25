/* 카메라 화면 위에 좀비를 그린다. 폰이 향한 쪽에 맞춰 바닥에 세운다. 모형은 assets/zombie.glb(만드는 법: tools/make_zombie.py).
   세계: +X 동쪽, +Y 위, -Z 북쪽. 단위 미터. 카메라가 늘 가운데에 있다 */
import * as THREE from "../assets/three/three.module.min.js";
import { GLTFLoader } from "../assets/three/GLTFLoader.js";
import { clone } from "../assets/three/SkeletonUtils.js";

const EYE = 1.4, R = Math.PI / 180;
/* 같은 모형을 옷 색·피부색·키만 바꿔 여러 명으로 */
const LOOKS = [{ shirt: 0xffffff, pants: 0xffffff, skin: 0xffffff, tall: 1 }, { shirt: 0xc98a78, pants: 0xb9a184, skin: 0xe8f0e0, tall: 1.05 }, { shirt: 0x8fb08a, pants: 0x9aa4c8, skin: 0xd8dccf, tall: 0.95 }, { shirt: 0xb8a24f, pants: 0x8a8a8a, skin: 0xf2e8dc, tall: 1.02 }];

export async function create() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); renderer.setClearColor(0, 0);
  const canvas = renderer.domElement; canvas.className = "zombies"; canvas.setAttribute("aria-hidden", "true");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 2, 0.1, 80), all = {};
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a917c, 3.6)); const sun = new THREE.DirectionalLight(0xfff0d8, 3); sun.position.set(2, 5, 2); scene.add(sun);
  camera.position.y = EYE;
  const model = await new GLTFLoader().loadAsync(new URL("../assets/zombie.glb", import.meta.url).href), shadeGeo = new THREE.CircleGeometry(0.42, 24);
  const goal = new THREE.Quaternion(), e = new THREE.Euler(), up = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), roll = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3();
  let first = true;

  function make(k) {
    const look = LOOKS[k % LOOKS.length], g = new THREE.Group(), body = clone(model.scene), mats = []; g.add(body); body.scale.setScalar(look.tall);
    body.traverse((o) => { if (!o.isMesh) return; o.frustumCulled = false; o.material = o.material.clone(); if (look[o.material.name]) o.material.color.multiply(new THREE.Color(look[o.material.name])); mats.push(o.material); });
    const shade = new THREE.Mesh(shadeGeo, new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.4, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = 0.01; g.add(shade);
    const mixer = new THREE.AnimationMixer(body), act = {}; model.animations.forEach((c) => { act[c.name] = mixer.clipAction(c); });
    act.hit.setLoop(THREE.LoopOnce, 1); act.hit.clampWhenFinished = true;
    return { g, body, shade, mats, mixer, act, now: "", x: null, z: 0, show: 0, tall: look.tall };
  }
  function play(a, name) {
    if (a.now === name) return;
    const old = a.act[a.now], next = a.act[name]; next.reset().play(); if (name !== "hit") next.time = Math.random() * next.getClip().duration;
    if (old) next.crossFadeFrom(old, name === "hit" ? 0.08 : 0.25, false); a.now = name;
  }
  return {
    canvas,
    /* 폰 센서 값(alpha는 진짜 북쪽 기준으로 고친 것)과 화면이 돌아간 각도 */
    orient(alpha, beta, gamma, screenDeg) { e.set(beta * R, alpha * R, -gamma * R, "YXZ"); goal.setFromEuler(e).multiply(up).multiply(roll.setFromAxisAngle(zAxis, -(screenDeg || 0) * R)); },
    /* 센서 없이: 보는 쪽(북쪽 기준 도)과 위아래 */
    face(heading, pitch) { e.set(pitch * R, -heading * R, 0, "YXZ"); goal.setFromEuler(e); },
    dir() { camera.getWorldDirection(v); return { h: Math.atan2(v.x, -v.z) / R, p: Math.asin(Math.max(-1, Math.min(1, v.y))) / R }; },
    /* 화면의 위쪽이 하늘에서 얼마나 기울었나(도). 시험용 */
    tilt() { v.set(0, 1, 0).applyQuaternion(camera.quaternion); return Math.acos(Math.max(-1, Math.min(1, v.y))) / R; },
    resize(w, h, fov) { const s = renderer.getSize(new THREE.Vector2()); if (s.x !== w || s.y !== h) renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = fov; camera.updateProjectionMatrix(); },
    reset() { Object.keys(all).forEach((k) => { scene.remove(all[k].g); all[k].mats.forEach((m) => m.dispose()); delete all[k]; }); first = true; },
    /* 좀비를 그리고, 거리를 적을 화면 자리(0~1)를 돌려준다 */
    draw(dt, me, list) {
      camera.quaternion.slerp(goal, first ? 1 : Math.min(1, dt * 14)); first = false; camera.updateMatrixWorld();
      const out = [];
      list.forEach((z) => {
        const a = all[z.id] || (all[z.id] = make(z.id)); if (!a.g.parent) scene.add(a.g);
        const tx = z.x - me.x, tz = -(z.y - me.y), ox = a.x, oz = a.z;
        /* GPS가 흔들려도 좀비가 튀지 않게 부드럽게 옮긴다 */
        if (a.x === null) { a.x = tx; a.z = tz; } else { const k = Math.min(1, dt * 4); a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; }
        /* 새로 맞을 때마다 처음부터 움찔한다 */
        if (z.stun > 0) { if (a.stun === undefined || z.stun > a.stun + 0.3) a.now = ""; play(a, z.stun > 2.4 ? "hit" : "walk"); } else play(a, z.rush > 0 ? "run" : "walk");
        a.stun = z.stun; a.act.walk.timeScale = z.stun > 0 ? 0.35 : 1.15; a.mixer.update(dt);
        a.g.position.set(a.x, 0, a.z); a.g.rotation.y = Math.atan2(-a.x, -a.z);
        if (a.show < 1) { a.show = Math.min(1, a.show + dt * 1.5); a.mats.forEach((m) => { m.transparent = a.show < 1; m.opacity = a.show; m.needsUpdate = a.show === 1; }); a.shade.material.opacity = 0.4 * a.show; }
        v.set(a.x, 1.8 * a.tall, a.z).project(camera);
        if (v.z < 1) out.push({ id: z.id, x: v.x / 2 + 0.5, y: 0.5 - v.y / 2, m: Math.hypot(tx, tz) });
      });
      renderer.render(scene, camera);
      return out;
    }
  };
}
