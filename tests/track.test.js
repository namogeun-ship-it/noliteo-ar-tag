/* 아무 데나 서서 움직일 때 누가 누구인지 알아내는가. 사람 네모·나침반 오차·늦은 소식을 계산으로 만든다(실제 카메라 시험은 아니다) */
const assert = require("assert");
const Who = require("../who.js");
const R = Math.PI / 180, norm = (d) => ((d + 540) % 360 + 360) % 360 - 180;

/* 아이 옷에 흔한 색 */
const PALETTE = [[0.85, 0.15, 0.15], [0.95, 0.6, 0.7], [0.95, 0.85, 0.2], [0.2, 0.55, 0.3], [0.2, 0.35, 0.75], [0.12, 0.15, 0.3], [0.08, 0.08, 0.09], [0.5, 0.5, 0.52], [0.95, 0.95, 0.95], [0.7, 0.6, 0.45]];
/* 옷 색에 밝기 차이·색 번짐·뒤 배경이 섞인 작은 그림을 만들어 실제 요약 함수에 넣는다 */
function wearOf(q, p, g, rnd) {
  const w = 10, h = 20, px = new Uint8ClampedArray(w * h * 4), lit = p.light * (0.85 + rnd() * 0.3), tint = [1 + g() * 0.04, 1, 1 + g() * 0.04], shift = Math.round(g() * 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const body = Math.abs(x + shift - 4.5) < 2.6, c = body ? q.cloth[y < h * 0.52 ? 0 : 1] : [0.45, 0.55, 0.35];
    for (let k = 0; k < 3; k++) px[(y * w + x) * 4 + k] = 255 * (c[k] * lit * tint[k] + g() * 0.04);
  }
  return Who.clothes(px, w, h);
}
/* 실제 함수(Who.place·between)를 거친다. 서울 근처 좌표로 바꿔 넣고, 폰 나침반 오차만큼 돌려 센서 방향에 맞춘다 */
const LAT = 37.5, LON = 127;
const placeOf = (p) => Who.place(LAT + (p.y + p.gy) / 111320, LON + (p.x + p.gx) / (111320 * Math.cos(LAT * R)), p.acc);
const toMe = (p, there) => { const b = Who.between(placeOf(p), there, LAT), a = Math.atan2(b.x, b.y) + p.bias * R, d = Math.hypot(b.x, b.y); return { x: d * Math.sin(a), y: d * Math.cos(a), s: b.s }; };
function run(n, o, seed) {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  const ps = [];
  while (ps.length < n) { /* 반지름 3m 안에 아무렇게나, 서로 1.2m 넘게 */
    const a = rnd() * 6.283, r = (o.area || 3) * Math.sqrt(rnd()), p = { x: r * Math.cos(a), y: r * Math.sin(a) };
    if (ps.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1.2)) continue;
    ps.push(Object.assign(p, { hx: p.x, hy: p.y, vx: 0, vy: 0, tall: 0.75 + rnd() * 0.35, bias: g() * o.compass, gx: g() * (o.gps || 0), gy: g() * (o.gps || 0), face: rnd() * 360, spin: rnd() < 0.5 ? -1 : 1, acc: Math.round((o.gps || 0) * 1.5), who: new Who(), cloth: o.clothes === "same" ? [[0.9, 0.8, 0.1], [0.1, 0.15, 0.4]] : [0, 1].map(() => PALETTE[Math.floor(rnd() * PALETTE.length)]), light: 0.75 + rnd() * 0.4, looks: {}, id: "p" + ps.length }));
  }
  let good = 0, bad = 0, none = 0, found = null;
  const mail = [];
  for (let step = 0; step < 360; step++) { /* 0.25초씩 90초. 처음 10초는 제자리에서 한 바퀴 둘러본다 */
    const t = 1000 + step * 250, play = step >= 40;
    ps.forEach((p, i) => {
      if (!play) p.face += p.spin * 9.5;
      else { /* 게임 중에는 한 사람씩 골라 겨눈다 */
        if (!p.aim || rnd() < 0.06) p.aim = ps[(i + 1 + Math.floor(rnd() * (n - 1))) % n];
        p.face += Math.max(-30, Math.min(30, norm(Math.atan2(p.aim.x - p.x, p.aim.y - p.y) / R - p.face) * 0.5)) + g() * 2;
        if (rnd() < 0.15) { const a = rnd() * 6.283; p.vx = o.walk * Math.cos(a); p.vy = o.walk * Math.sin(a); }
        p.x += p.vx / 4; p.y += p.vy / 4;
        const d = Math.hypot(p.x - p.hx, p.y - p.hy);
        if (d > o.roam) { p.x = p.hx + (p.x - p.hx) * o.roam / d; p.y = p.hy + (p.y - p.hy) * o.roam / d; }
      }
    });
    /* GPS 오차: 폰마다 따로, 20초쯤에 걸쳐 천천히 흔들린다. o.gps는 한쪽 방향 오차(m) */
    if (o.gps) ps.forEach((p) => { p.gx = p.gx * 0.987 + g() * o.gps * 0.16; p.gy = p.gy * 0.987 + g() * o.gps * 0.16; });
    while (mail.length && mail[0].at <= t) { const m = mail.shift(); ps.forEach((p) => { if (p.id !== m.id) p.looks[m.id] = { t: m.t, at: t, g: m.g && toMe(p, m.g) }; }); }
    ps.forEach((p, i) => {
      let vis = ps.filter((q) => q !== p).map((q) => ({ q, b: Math.atan2(q.x - p.x, q.y - p.y) / R, d: Math.hypot(q.x - p.x, q.y - p.y) }));
      vis = vis.filter((v) => Math.abs(norm(v.b - p.face)) < 30 && !vis.some((z) => z.d < v.d && Math.abs(norm(z.b - v.b)) < 6) && rnd() > 0.06);
      const dets = vis.map((v) => ({ b: v.b + p.bias + g() * 1.2, h: Math.min(1, 2.2 * v.q.tall / v.d) * (1 + g() * 0.04), c: o.clothes === "none" ? null : wearOf(v.q, p, g, rnd) }));
      const tr = p.who.see(dets, t, p.face + p.bias, 31);
      if (p.who.fresh) p.who.solve(ps.filter((q) => q !== p).map((q) => q.id), p.looks, t);
      if (step % 4 === i % 4) { mail.push({ at: t + 250 + Math.floor(rnd() * 2) * 250, id: p.id, t: p.who.report(t), g: o.gps && placeOf(p) }); mail.sort((a, b) => a.at - b.at); p.who.solve(ps.filter((q) => q !== p).map((q) => q.id), p.looks, t); }
      if (play) vis.forEach((v, j) => { const w = tr[j].who; if (!w) none++; else if (w === v.q.id) good++; else bad++; });
    });
    if (found === null && ps.every((p) => ps.every((q) => q === p || p.who.find(q.id)))) found = step / 4;
  }
  return { good, bad, none, found };
}

const rows = [], WEAR = { 다름: "any", "모두 같음": "same", "안 봄": "none" };
for (const [name, walk, roam] of [["1m 움직임", 0.8, 1], ["2m 움직임", 1.2, 2]])
  for (const n of (process.env.N || "2,3,4,6").split(",").map(Number)) for (const wear of Object.keys(WEAR)) {
    if (n === 2 && wear !== "다름") continue;
    const rs = Array.from({ length: +process.env.RUNS || 5 }, (_, i) => run(n, { walk, roam, compass: 10, clothes: WEAR[wear] }, 7919 * (i + 1) + n)), sum = (k) => rs.reduce((a, r) => a + r[k], 0), all = sum("good") + sum("bad") + sum("none");
    rows.push({ name, n, 옷: wear, "맞음%": Math.round(100 * sum("good") / all), "틀림%": Math.round(100 * sum("bad") / all), "모름%": Math.round(100 * sum("none") / all) });
  }
if (require.main === module) {
  console.table(rows);
  const row = (name, n, wear) => rows.find((r) => r.name === name && r.n === n && r.옷 === wear);
  if (!process.env.N) {
    assert(row("2m 움직임", 2, "다름")["맞음%"] >= 95, "둘이면 늘 맞아야 한다");
    assert(row("1m 움직임", 3, "다름")["틀림%"] <= 5, "셋이 조금 움직이면 거의 틀리지 않아야 한다");
  }
  console.log("통과: 사람 알아보기");
}
