/* 카메라 화면 위에 좀비를 그린다. 폰이 향한 쪽에 맞춰 바닥에 세운다. 모형은 assets/zombie.glb(만드는 법: tools/make_zombie.py).
   세계: +X 동쪽, +Y 위, -Z 북쪽. 단위 미터. 카메라가 늘 가운데에 있다 */
import * as THREE from "../assets/three/three.module.min.js";
import { GLTFLoader } from "../assets/three/GLTFLoader.js";
import { clone } from "../assets/three/SkeletonUtils.js";

const R = Math.PI / 180;
/* 동작마다 발이 미끄러지지 않는 빠르기(m/초). tools/make_zombie.py가 모형을 만들 때 재서 알려 준다 */
const PACE = { creep: 0.17, walk: 0.45, run: 2.35 };
/* 같은 모형을 옷 색·피부색·키만 바꿔 여러 명으로 */
const LOOKS = [{ shirt: 0xffffff, pants: 0xffffff, skin: 0xffffff, tall: 1 }, { shirt: 0xc98a78, pants: 0xb9a184, skin: 0xe8f0e0, tall: 1.05 }, { shirt: 0x8fb08a, pants: 0x9aa4c8, skin: 0xd8dccf, tall: 0.95 }, { shirt: 0xb8a24f, pants: 0x8a8a8a, skin: 0xf2e8dc, tall: 1.02 }];

export async function create() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); renderer.setClearColor(0, 0);
  const canvas = renderer.domElement; canvas.className = "zombies"; canvas.setAttribute("aria-hidden", "true");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 2, 0.1, 80), all = {};
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a917c, 3.6)); const sun = new THREE.DirectionalLight(0xfff0d8, 3); sun.position.set(2, 5, 2); scene.add(sun);
  camera.position.y = 1.4; let eyeAt = 1.4;
  const model = await new GLTFLoader().loadAsync(new URL("../assets/zombie.glb?v=ab957163", import.meta.url).href), shadeGeo = new THREE.PlaneGeometry(1.15, 1.15);
  /* 발밑 그림자: 가운데가 짙고 가장자리가 흐리다. 바닥에 붙어 보이게 하는 데 가장 중요하다 */
  const sc = document.createElement("canvas"); sc.width = sc.height = 64; const sx = sc.getContext("2d"), gr = sx.createRadialGradient(32, 32, 3, 32, 32, 31); gr.addColorStop(0, "rgba(0,0,0,.8)"); gr.addColorStop(0.45, "rgba(0,0,0,.42)"); gr.addColorStop(1, "rgba(0,0,0,0)"); sx.fillStyle = gr; sx.fillRect(0, 0, 64, 64);
  const shadeTex = new THREE.CanvasTexture(sc);
  /* 바닥 맞추기에서 쓰는 고리와, 찍은 자리 표시 */
  const ringGeo = new THREE.RingGeometry(0.2, 0.27, 32), ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })), marks = [];
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
  const goal = new THREE.Quaternion(), e = new THREE.Euler(), up = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), roll = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3();
  let first = true;

  function make(k) {
    const look = LOOKS[k % LOOKS.length], g = new THREE.Group(), body = clone(model.scene), mats = []; g.add(body); body.scale.setScalar(look.tall);
    body.traverse((o) => { if (!o.isMesh) return; o.frustumCulled = false; o.material = o.material.clone(); if (look[o.material.name]) o.material.color.multiply(new THREE.Color(look[o.material.name])); mats.push(o.material); });
    const shade = new THREE.Mesh(shadeGeo, new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = 0.01; g.add(shade);
    const mixer = new THREE.AnimationMixer(body), act = {}; model.animations.forEach((c) => { act[c.name] = mixer.clipAction(c); });
    act.hit.setLoop(THREE.LoopOnce, 1); act.hit.clampWhenFinished = true;
    return { g, body, shade, mats, mixer, act, now: "", x: null, z: 0, show: 0, v: 0, tall: look.tall };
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
    /* 폰 높이(m). 지금 그리고 있는 높이는 height() */
    eye(h) { eyeAt = h; },
    height() { return camera.position.y; },
    /* 보는 곳의 바닥 고리. d가 없으면 숨긴다 */
    spot(a, d) { ring.visible = d != null; if (d != null) ring.position.set(Math.sin(a * R) * d, 0.012, -Math.cos(a * R) * d); },
    /* 찍은 바닥 끝들 */
    marks(list) { marks.splice(0).forEach((m) => scene.remove(m)); list.forEach((w) => { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x35d06a, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.set(Math.sin(w.a * R) * w.d, 0.01, -Math.cos(w.a * R) * w.d); scene.add(m); marks.push(m); }); },
    reset() { Object.keys(all).forEach((k) => { scene.remove(all[k].g); all[k].mats.forEach((m) => m.dispose()); delete all[k]; }); first = true; },
    /* list: [{id, stun, rush, a 방향, m 보이는 거리}]. 거리를 적을 화면 자리(0~1)를 돌려준다 */
    draw(dt, list) {
      camera.quaternion.slerp(goal, first ? 1 : Math.min(1, dt * 14));
      camera.position.y += (eyeAt - camera.position.y) * (first ? 1 : Math.min(1, dt * 5)); first = false; /* 앉거나 일어설 때 부드럽게 */ camera.updateMatrixWorld();
      const out = [], live = {};
      list.forEach((z) => {
        live[z.id] = 1;
        const a = all[z.id] || (all[z.id] = make(z.id)); if (!a.g.parent) scene.add(a.g);
        const tx = Math.sin(z.a * R) * z.m, tz = -Math.cos(z.a * R) * z.m, ox = a.x, oz = a.z;
        /* GPS가 흔들려도 좀비가 튀지 않게 부드럽게 옮긴다 */
        if (a.x === null) { a.x = tx; a.z = tz; } else { const k = Math.min(1, dt * 4); a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; if (dt > 0) a.v += (Math.hypot(a.x - ox, a.z - oz) / dt - a.v) * Math.min(1, dt * 3); }
        /* 새로 맞을 때마다 처음부터 움찔한다. 걷는 동작은 실제로 다가오는 빠르기에 맞춰 발이 미끄러지지 않게 한다 */
        if (z.stun > 0 && (a.stun === undefined || z.stun > a.stun + 0.3)) a.now = "";
        const fast = a.v / a.tall, gait = z.stun > 2.4 ? "hit" : z.stun > 0 ? "creep" : fast > (a.now === "run" ? 1.1 : 1.35) ? "run" : fast > (a.now === "walk" ? 0.26 : 0.34) || (z.rush > 0 && fast > 0.2) ? "walk" : "creep";
        play(a, gait); if (gait !== "hit") a.act[gait].timeScale = z.stun > 0 ? 0.4 : Math.max(0.45, Math.min(2.4, fast / PACE[gait]));
        a.stun = z.stun; a.mixer.update(dt);
        a.g.position.set(a.x, 0, a.z); a.g.rotation.y = Math.atan2(-a.x, -a.z);
        if (a.show < 1) { a.show = Math.min(1, a.show + dt * 1.5); a.mats.forEach((m) => { m.transparent = a.show < 1; m.opacity = a.show; m.needsUpdate = a.show === 1; }); a.shade.material.opacity = a.show; }
        v.set(a.x, 1.8 * a.tall, a.z).project(camera);
        if (v.z < 1) out.push({ id: z.id, x: v.x / 2 + 0.5, y: 0.5 - v.y / 2 });
      });
      Object.keys(all).forEach((k) => { if (!live[k]) { scene.remove(all[k].g); delete all[k]; } });
      renderer.render(scene, camera);
      return out;
    }
  };
}
