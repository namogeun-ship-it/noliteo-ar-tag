/* 총게임(noliteo-ar-tag)의 gun3d.js를 옮겨 온 것. 파일 경로와 세로 화면 화각만 다르다.
   화면 앞에 든 3D 총. 카메라 영상 위에 투명한 화면 한 장을 겹쳐 그린다.
   총마다 움직이는 부품(노리쇠·슬라이드·펌프·탄창·방아쇠·두 손)이 이름 붙은 노드로 나뉘어 있다.
   단위는 미터, 앞은 -Z, 위는 +Y */
import * as THREE from "../assets/three/three.module.min.js";
import { GLTFLoader } from "../assets/three/GLTFLoader.js";

const FOV = 50;
/* pos: 눈에서 총까지, rot: 총구가 조준점 쪽을 보게 살짝 돌린 각(라디안), kick: 뒤로 밀림(m), rise: 총구 들림, flash: 불꽃 크기(m) */
const SPEC = {
  rifle:   { pos: [0.128, -0.200, -0.315], rot: [0.030, 0.105, 0], kick: 0.030, rise: 0.055, twist: 0.02, flash: 0.17, toMag: [0.004, -0.05, 0.142] },
  pistol:  { pos: [0.105, -0.180, -0.390], rot: [0.03, 0.12, 0],   kick: 0.032, rise: 0.190, twist: 0.04, flash: 0.15, toMag: [0, -0.075, 0.01] },
  shotgun: { pos: [0.130, -0.208, -0.325], rot: [0.032, 0.105, 0],  kick: 0.075, rise: 0.170, twist: 0.05, flash: 0.27, toMag: [0.012, -0.035, 0.150] }
};

/* 정해진 시각마다의 값을 부드럽게 잇는다 */
function track(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i][0]) {
      const a = keys[i - 1], b = keys[i], u = (t - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * u * u * (3 - 2 * u);
    }
  }
  return keys[keys.length - 1][1];
}

function makeEnvironment(renderer) {
  /* 쇠와 플라스틱에 비칠 하늘과 바닥 */
  const s = new THREE.Scene(), geo = new THREE.SphereGeometry(5, 24, 16), pos = geo.attributes.position, col = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 5, c = new THREE.Color();
    if (y > 0) c.setRGB(0.72, 0.84, 1).lerp(new THREE.Color(0.30, 0.48, 0.85), Math.min(1, y * 1.3)); else c.setRGB(0.42, 0.38, 0.33).multiplyScalar(1 + y * 0.5);
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.4, 7.4) }));
  lamp.position.set(-2.2, 3.4, 1.4); s.add(lamp);
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, 0.03).texture;
  pm.dispose(); geo.dispose();
  return tex;
}

export async function create() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = "gun3d";
  canvas.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 2, 0.02, 4);
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = 0.62;
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.5); sun.position.set(-0.7, 1.5, 0.7); scene.add(sun);
  const back = new THREE.DirectionalLight(0xbfd6ff, 0.9); back.position.set(1.2, 0.5, -0.9); scene.add(back);
  const blast = new THREE.PointLight(0xffc45a, 0, 1.6, 1.6); scene.add(blast);

  const loader = new GLTFLoader(), guns = {};
  await Promise.all(Object.keys(SPEC).map(async function (name) {
    const g = await loader.loadAsync(new URL("../assets/gun/" + name + ".glb", import.meta.url).href);
    const holder = new THREE.Group(), parts = {}, base = {};
    holder.add(g.scene); holder.visible = false; scene.add(holder);
    const root = g.scene.getObjectByName(name) || g.scene;
    root.children.forEach(function (n) {
      const key = n.name.replace(/[._]?\d+$/, "");
      parts[key] = n; base[key] = n.position.clone();
    });
    g.scene.traverse(function (o) { o.frustumCulled = false; if (o.isMesh && o.material) o.material.vertexColors = !!o.geometry.attributes.color; });
    guns[name] = { holder: holder, parts: parts, base: base };
  }));
  const flashTex = await new THREE.TextureLoader().loadAsync(new URL("../assets/muzzle_flash.webp", import.meta.url).href);
  flashTex.colorSpace = THREE.SRGBColorSpace;
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, transparent: true, depthWrite: false, toneMapped: false }));
  flash.visible = false; scene.add(flash);

  const puffCanvas = document.createElement("canvas"); puffCanvas.width = puffCanvas.height = 64;
  const pc = puffCanvas.getContext("2d"), gr = pc.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, "rgba(235,235,235,.55)"); gr.addColorStop(0.5, "rgba(220,220,220,.22)"); gr.addColorStop(1, "rgba(210,210,210,0)");
  pc.fillStyle = gr; pc.fillRect(0, 0, 64, 64);
  const puffTex = new THREE.CanvasTexture(puffCanvas), puffs = [], shells = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 }));
    s.visible = false; scene.add(s); puffs.push({ o: s, v: new THREE.Vector3(), t: 9 });
  }
  const shellGeo = new THREE.CylinderGeometry(1, 1, 2.6, 12), brass = new THREE.MeshStandardMaterial({ color: 0xd9983a, metalness: 0.9, roughness: 0.3 }), red = new THREE.MeshStandardMaterial({ color: 0xff5a1e, roughness: 0.45 });
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(shellGeo, brass); m.visible = false; m.frustumCulled = false; scene.add(m);
    shells.push({ o: m, v: new THREE.Vector3(), w: new THREE.Vector3(), t: 9 });
  }

  let name = "rifle", act = null, down = 0, wantDown = false, empty = false, raf = 0, last = 0, odd = false, frozen = null, clock = 0;
  const rec = { x: 0, v: 0 }, look = { h: null, p: 0, x: 0, y: 0 }, tmp = new THREE.Vector3();
  const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function show() { Object.keys(guns).forEach(function (k) { guns[k].holder.visible = k === name; }); }
  function shift(g, key, x, y, z) { const n = g.parts[key], b = g.base[key]; if (n) n.position.set(b.x + x, b.y + y, b.z + z); }
  function worldOf(g, key) { const n = g.parts[key]; if (!n) return tmp.set(0, 0, -0.5); g.holder.updateMatrixWorld(true); return n.getWorldPosition(tmp); }
  function eject(g) {
    const s = shells.find(function (k) { return k.t > 1; }) || shells[0], big = name === "shotgun";
    s.o.material = big ? red : brass; s.o.scale.setScalar(big ? 0.0085 : name === "rifle" ? 0.0042 : 0.0045);
    s.o.position.copy(worldOf(g, "eject")); s.o.rotation.set(Math.random() * 3, 0, 1.2);
    s.v.set(0.75 + Math.random() * 0.35, 0.85 + Math.random() * 0.35, 0.12 + Math.random() * 0.2); s.w.set(8 + Math.random() * 9, 4, 10 + Math.random() * 8); s.t = 0; s.o.visible = true;
  }
  function puff(at) {
    for (let i = 0; i < 2; i++) {
      const p = puffs.find(function (k) { return k.t > 0.7; }); if (!p) return;
      p.o.position.copy(at); p.v.set((Math.random() - 0.5) * 0.12, 0.10 + Math.random() * 0.08, -0.25 - Math.random() * 0.2); p.t = 0; p.o.visible = true;
    }
  }

  function pose(dt) {
    const g = guns[name], S = SPEC[name], t = act ? act.t : 99, kind = act ? act.kind : "";
    let bolt = 0, pump = 0, trig = 0, roll = 0, lift = 0, tilt = 0, hand = 0, magDown = 0, magPush = 0, raise = 0, shell = null, handDown = 0, side = 0, turn = 0;
    if (kind === "fire") {
      trig = track(t, [[0, 1], [0.09, 1], [0.16, 0]]);
      bolt = track(t, [[0, 0], [0.028, 1], [0.05, 1], [0.12, 0]]);
      if (name === "shotgun") { pump = track(t, [[0.26, 0], [0.42, 1], [0.48, 1], [0.64, 0]]); roll = -0.10 * track(t, [[0.22, 0], [0.42, 1], [0.66, 0]]); tilt = 0.05 * track(t, [[0.22, 0], [0.42, 1], [0.66, 0]]); }
    }
    if (kind === "reload") {
      const k = act.dur / 1.5, u = t / k;
      const on = track(u, [[0, 0], [0.22, 1], [1.05, 1], [1.38, 0]]);
      if (name === "shotgun") {
        roll = -0.95 * on; tilt = 0.30 * on; lift = 0.115 * on; side = -0.035 * on; turn = -0.16 * on;
        hand = track(u, [[0.05, 0], [0.2, 1], [0.94, 1], [1.04, 0]]);
        /* 탄 세 발을 하나씩 밀어 넣는다 */
        const c = u < 0.2 || u > 0.92 ? null : ((u - 0.2) % 0.24) / 0.24;
        if (c !== null) { handDown = track(c, [[0, 0.55], [0.45, 0], [0.75, 0], [1, 0.55]]); shell = track(c, [[0.45, 0], [0.75, 1]]); if (c > 0.76) shell = null; }
        pump = track(u, [[1.06, 0], [1.16, 1], [1.2, 1], [1.32, 0]]);
      } else {
        roll = (name === "rifle" ? -0.78 : -0.70) * on; tilt = (name === "rifle" ? 0.24 : 0.30) * on; lift = (name === "rifle" ? 0.120 : 0.105) * on; side = -0.03 * on; turn = -0.14 * on;
        hand = track(u, [[0.06, 0], [0.24, 1], [1.0, 1], [1.24, 0]]);
        magDown = track(u, [[0.28, 0], [0.5, 1], [0.6, 1], [0.86, 0.06], [0.92, 0.06], [0.97, 0]]);
        magPush = track(u, [[0.92, 0], [0.97, 1], [1.08, 0]]);
        bolt = track(u, name === "rifle" ? [[1.12, 0], [1.2, 1], [1.25, 1], [1.3, 0]] : [[0, act.empty ? 0.92 : 0], [1.12, act.empty ? 0.92 : 0], [1.17, 1], [1.22, 1], [1.27, 0]]);
      }
    } else if (empty && name === "pistol" && !(kind === "fire" && t < 0.05)) bolt = 0.92; /* 다 쏘면 슬라이드가 뒤에 걸린다 */
    if (kind === "swap") raise = 1 - track(t, [[0, 0], [0.38, 1]]);

    /* 반동은 용수철처럼 밀렸다 돌아온다 */
    const n = 4, h = dt / n;
    for (let i = 0; i < n; i++) { rec.v += (-420 * rec.x - 27 * rec.v) * h; rec.x += rec.v * h; }
    down += ((wantDown ? 1 : 0) - down) * Math.min(1, dt * 7);
    look.x += (0 - look.x) * Math.min(1, dt * 8); look.y += (0 - look.y) * Math.min(1, dt * 8);
    const q = calm ? 0 : 1, bx = Math.sin(clock * 1.05) * 0.0022 * q, by = Math.sin(clock * 2.1) * 0.0026 * q;
    const narrow = Math.max(0, 1.55 - camera.aspect) * 0.05; /* 좁은 화면에서는 총을 조금 안쪽으로 */
    g.holder.position.set(S.pos[0] + side - narrow + bx + look.x * 0.030 + 0.02 * raise, S.pos[1] + by + look.y * 0.022 + lift - 0.30 * raise - 0.34 * down, S.pos[2] + rec.x * S.kick);
    g.holder.rotation.set(S.rot[0] + tilt + rec.x * S.rise - look.y * 0.05 - 0.75 * raise - 0.7 * down, S.rot[1] + turn + look.x * 0.07 + rec.x * S.twist * 0.4, S.rot[2] + roll + rec.x * S.twist - look.x * 0.06 + 0.35 * raise);

    shift(g, "bolt", 0, 0, 0.052 * bolt); shift(g, "slide", 0, 0, 0.044 * bolt); shift(g, "pump", 0, 0, 0.082 * pump);
    if (g.parts.trigger) g.parts.trigger.rotation.x = 0.32 * trig;
    const mx = magDown * -0.05, my = magDown * -0.30 + magPush * 0.004, mz = magDown * 0.05;
    shift(g, "mag", mx, my, mz);
    shift(g, "handL", S.toMag[0] * hand + mx - 0.05 * handDown, S.toMag[1] * hand + my - 0.16 * handDown, S.toMag[2] * hand + mz + 0.082 * pump + (shell || 0) * -0.02);
    if (g.parts.handL && name === "shotgun") g.parts.handL.rotation.set(-0.25 * hand, 0, 0.85 * hand); /* 총을 기울인 만큼 팔은 아래로 되돌린다 */
    if (g.parts.shell) { g.parts.shell.visible = shell !== null; if (shell !== null) shift(g, "shell", -0.05 * handDown, -0.012 - 0.16 * handDown + 0.012 * shell, 0.035 * (1 - shell) - 0.03 * shell); }
  }

  function effects(dt) {
    const g = guns[name], S = SPEC[name];
    if (act && act.kind === "fire") {
      const lit = act.t < 0.055;
      flash.visible = lit; blast.intensity = lit ? (name === "shotgun" ? 3.2 : 1.8) : 0;
      if (lit) { worldOf(g, "muzzle"); flash.position.copy(tmp); blast.position.copy(tmp).add(new THREE.Vector3(0, 0.05, 0.1)); const s = S.flash * (0.8 + act.t * 7); flash.scale.set(s, s, 1); }
      if (!act.smoked && act.t >= 0.05) { act.smoked = true; puff(worldOf(g, "muzzle")); }
      if (!act.ejected && act.t >= (name === "shotgun" ? 0.42 : 0.03)) { act.ejected = true; eject(g); }
    } else { flash.visible = false; blast.intensity = 0; }
    shells.forEach(function (s) {
      if (!s.o.visible) return;
      s.t += dt; s.v.y -= 5.2 * dt; s.o.position.addScaledVector(s.v, dt); s.o.rotation.x += s.w.x * dt; s.o.rotation.z += s.w.z * dt; if (s.t > 0.9) s.o.visible = false;
    });
    puffs.forEach(function (p) {
      if (!p.o.visible) return;
      p.t += dt; p.o.position.addScaledVector(p.v, dt); const s = 0.03 + p.t * 0.16; p.o.scale.set(s, s, 1); p.o.material.opacity = Math.max(0, 0.55 * (1 - p.t / 0.7)); if (p.t > 0.7) p.o.visible = false;
    });
  }

  function draw(dt) { clock += dt; if (act) { act.t += dt; if (act.t > act.dur) act = null; } pose(dt); effects(dt); renderer.render(scene, camera); }
  function loop(now) {
    raf = 0;
    if (!canvas.isConnected) return;
    raf = requestAnimationFrame(loop);
    if (frozen) return;
    const quiet = !act && Math.abs(rec.x) < 0.002 && Math.abs(look.x) + Math.abs(look.y) < 0.02 && !shells.some(function (s) { return s.o.visible; });
    odd = !odd;
    if (quiet && odd) return; /* 가만히 들고 있을 때는 절반만 그려 폰이 덜 뜨거워지게 한다 */
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    draw(dt);
  }
  function wake() { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } }

  const api = {
    canvas: canvas,
    attach: function (stage, before) { if (canvas.parentNode !== stage) stage.insertBefore(canvas, before || null); api.resize(); wake(); },
    resize: function () {
      const p = canvas.parentNode, w = p && p.clientWidth, h = p && p.clientHeight;
      if (!w || !h) return;
      const s = renderer.getSize(new THREE.Vector2());
      if (s.x === w && s.y === h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 92 : FOV; /* 세로 화면은 넓게 봐야 총이 다 보인다 */ camera.updateProjectionMatrix();
    },
    weapon: function (n, quick) { if (!SPEC[n] || (n === name && !quick && guns[n].holder.visible)) return; name = n; empty = false; show(); act = quick ? null : { kind: "swap", t: 0, dur: 0.4 }; rec.x = rec.v = 0; },
    fire: function (lastRound) { act = { kind: "fire", t: 0, dur: name === "shotgun" ? 0.7 : 0.3 }; empty = !!lastRound; flash.material.rotation = Math.random() * 6.28; rec.v += 34; },
    reload: function (ms, passed) { act = { kind: "reload", t: (passed || 0) / 1000, dur: ms / 1000, empty: empty }; empty = false; },
    idle: function () { act = null; empty = false; },
    down: function (v) { wantDown = !!v; },
    look: function (h, p) { /* 몸을 돌리면 총이 살짝 늦게 따라온다 */
      if (look.h !== null) { const d = ((h - look.h + 540) % 360) - 180, e = p - look.p; look.x = Math.max(-1, Math.min(1, look.x - d * 0.06)); look.y = Math.max(-1, Math.min(1, look.y - e * 0.06)); }
      look.h = h; look.p = p;
    },
    /* 시험용: 어떤 동작의 t초 모습을 그려 멈춘다. kind가 없으면 다시 움직인다 */
    freeze: function (kind, t) {
      if (!kind) { frozen = null; act = null; rec.x = rec.v = 0; return; }
      frozen = true; rec.x = rec.v = 0; act = null;
      if (kind === "fire") api.fire(false); else if (kind === "reload") api.reload(1500); else if (kind === "swap") act = { kind: "swap", t: 0, dur: 0.4 };
      const n = Math.max(1, Math.round(t / 0.01)); for (let i = 0; i < n; i++) { clock += 0.01; if (act) act.t += 0.01; pose(0.01); effects(0.01); } renderer.render(scene, camera);
    },
    stats: function () { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, act: act && act.kind, name: name, parts: Object.keys(guns[name].parts) }; }
  };
  show();
  return api;
}
