/* 카메라 화면 위에 좀비를 그린다. 폰이 향한 쪽에 맞춰 바닥에 세운다. 좀비는 도형으로 직접 만든 것이다(받는 그림 없음).
   세계: +X 동쪽, +Y 위, -Z 북쪽. 단위 미터. 카메라가 늘 가운데에 있다 */
import * as THREE from "../assets/three/three.module.min.js";

const EYE = 1.4, R = Math.PI / 180;

function makeZombie(k) {
  const mat = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r || 0.85, transparent: true });
  const skin = mat(0x8fc46a), shirt = mat([0x3f6fb5, 0xb0563c, 0x7a4fa3, 0x3c8f86][k % 4]), pants = mat(0x4a4038), white = mat(0xfffbe8, 0.4), dark = mat(0x1c2417), hair = mat([0x3b2c22, 0x27303a, 0x5a3a1c, 0x2d2433][k % 4]);
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const add = (geo, m, x, y, z, to) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); (to || body).add(o); return o; };
  add(new THREE.CapsuleGeometry(0.21, 0.34, 6, 14), shirt, 0, 1.0, 0).scale.set(1.12, 1, 0.78);
  add(new THREE.BoxGeometry(0.16, 0.13, 0.03), skin, 0.1, 0.98, 0.158).rotation.z = 0.4; /* 찢어진 자리 */
  const head = new THREE.Group(); head.position.set(0, 1.4, 0.02); body.add(head);
  add(new THREE.SphereGeometry(0.225, 22, 16), skin, 0, 0.06, 0, head).scale.set(1, 1.08, 0.95);
  add(new THREE.SphereGeometry(0.232, 18, 10, 0, 6.3, 0, 1.15), hair, 0, 0.075, -0.02, head).scale.set(1, 1.08, 0.98);
  [-1, 1].forEach((s) => {
    const big = s < 0 ? 0.064 : 0.05; /* 짝짝이 눈 */
    add(new THREE.SphereGeometry(big, 12, 10), white, s * 0.085, 0.09, 0.185, head); add(new THREE.SphereGeometry(0.021, 8, 8), dark, s * 0.078, 0.082, 0.185 + big * 0.86, head);
    add(new THREE.SphereGeometry(0.05, 10, 8), skin, s * 0.225, 0.05, 0, head).scale.set(0.5, 1, 0.8);
  });
  add(new THREE.SphereGeometry(0.075, 14, 10), dark, 0, -0.065, 0.165, head).scale.set(1, 0.6, 0.6);
  [-0.028, 0.03].forEach((x) => add(new THREE.BoxGeometry(0.026, 0.028, 0.02), white, x, -0.038, 0.205, head));
  const limb = (x, y, m, len, r, tip) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); add(new THREE.CapsuleGeometry(r, len, 4, 10), m, 0, -len / 2 - 0.02, 0, p); if (tip) tip(p); return p; };
  const arms = [-1, 1].map((s) => limb(s * 0.27, 1.22, shirt, 0.22, 0.062, (p) => { add(new THREE.CapsuleGeometry(0.05, 0.2, 4, 10), skin, 0, -0.38, 0, p); add(new THREE.SphereGeometry(0.066, 10, 8), skin, 0, -0.54, 0, p); }));
  const legs = [-1, 1].map((s) => limb(s * 0.11, 0.72, pants, 0.46, 0.082, (p) => add(new THREE.BoxGeometry(0.14, 0.09, 0.25), dark, 0, -0.66, 0.05, p)));
  const shade = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = 0.01; g.add(shade);
  const mats = [skin, shirt, pants, white, dark, hair];
  return { g, body, head, arms, legs, shade, mats, x: null, z: 0, t: k * 1.7, fall: 0, flash: 0, show: 0 };
}

export function create() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); renderer.setClearColor(0, 0);
  const canvas = renderer.domElement; canvas.className = "zombies"; canvas.setAttribute("aria-hidden", "true");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 0.5, 0.1, 80), all = {};
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a5c, 2.1)); const sun = new THREE.DirectionalLight(0xfff0d8, 1.8); sun.position.set(2, 5, 2); scene.add(sun);
  camera.position.y = EYE;
  const goal = new THREE.Quaternion(), e = new THREE.Euler(), up = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), roll = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3();
  let first = true;
  const api = {
    canvas,
    /* 폰 센서 값(alpha는 진짜 북쪽 기준으로 고친 것)과 화면이 돌아간 각도 */
    orient(alpha, beta, gamma, screenDeg) { e.set(beta * R, alpha * R, -gamma * R, "YXZ"); goal.setFromEuler(e).multiply(up).multiply(roll.setFromAxisAngle(zAxis, -(screenDeg || 0) * R)); },
    /* 센서 없이: 보는 쪽(북쪽 기준 도)과 위아래 */
    face(heading, pitch) { e.set(pitch * R, -heading * R, 0, "YXZ"); goal.setFromEuler(e); },
    dir() { camera.getWorldDirection(v); return { h: Math.atan2(v.x, -v.z) / R, p: Math.asin(Math.max(-1, Math.min(1, v.y))) / R }; },
    resize(w, h, fov) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = fov; camera.updateProjectionMatrix(); },
    hit(id) { if (all[id]) all[id].flash = 1; },
    reset() { Object.keys(all).forEach((k) => scene.remove(all[k].g)); Object.keys(all).forEach((k) => delete all[k]); first = true; },
    /* 좀비를 그리고, 이름표를 붙일 화면 자리(0~1)를 돌려준다 */
    draw(dt, me, list, tall) {
      camera.quaternion.slerp(goal, first ? 1 : Math.min(1, dt * 14)); first = false; camera.updateMatrixWorld();
      const out = [];
      list.forEach((z) => {
        const a = all[z.id] || (all[z.id] = makeZombie(z.id)); if (!a.g.parent) scene.add(a.g);
        const down = z.down > 0, tx = z.x - me.x, tz = -(z.y - me.y);
        /* GPS가 흔들려도 좀비가 튀지 않게 부드럽게 옮긴다. 다시 나타날 때는 바로 그 자리로 */
        if (a.x === null || (a.gone && !down)) { a.x = tx; a.z = tz; a.show = 0; a.fall = 0; a.gone = false; } else if (!down) { const k = Math.min(1, dt * 4); a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; }
        a.t += dt * (z.stun > 0 ? 1 : z.slow > 0 ? 2 : 5); a.show = Math.min(1, a.show + dt * 2); a.flash = Math.max(0, a.flash - dt * 5);
        a.fall = down ? Math.min(2.2, a.fall + dt * 2) : 0; if (a.fall >= 2.2) a.gone = true;
        a.g.visible = !a.gone; if (a.gone) return;
        a.g.position.set(a.x, 0, a.z); a.g.scale.setScalar(tall || 1); a.g.rotation.y = Math.atan2(-a.x, -a.z);
        const s = Math.sin(a.t), f = Math.min(1, a.fall);
        a.legs[0].rotation.x = s * 0.5; a.legs[1].rotation.x = -s * 0.5; a.arms[0].rotation.x = -1.45 + s * 0.12; a.arms[1].rotation.x = -1.3 - s * 0.12;
        a.body.rotation.set(-f * f * 1.5 - a.flash * 0.25, 0, Math.sin(a.t * 0.5) * 0.07); a.body.position.y = Math.abs(s) * 0.03 + f * 0.12; a.head.rotation.z = Math.sin(a.t * 0.5 + 1) * 0.16;
        const see = a.show * (a.fall > 1.2 ? Math.max(0, 2.2 - a.fall) : 1);
        a.mats.forEach((m) => { m.opacity = see; m.emissive.setScalar(0); m.emissive.r = a.flash * 0.8; }); a.shade.material.opacity = 0.35 * see;
        v.set(a.x, 1.78 * (tall || 1), a.z).project(camera);
        if (!down && v.z < 1) out.push({ id: z.id, x: v.x / 2 + 0.5, y: 0.5 - v.y / 2, hp: z.hp, m: Math.hypot(tx, tz) });
      });
      renderer.render(scene, camera);
      return out;
    }
  };
  return api;
}
