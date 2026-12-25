/* 여럿이 움직일 때 누가 누구인지 따라가는가. 카메라 대신 계산으로 만든 사람 네모를 넣는다(실제 카메라 시험은 아니다) */
const assert = require("assert");
const { start } = require("./harness");

(async () => {
  const env = await start();
  try {
    const page = await env.phone("나");
    await page.click('[data-action="create"][data-mode="solo"]');
    const out = await page.evaluate(() => {
      const G_TX = 0.625, R = Math.PI / 180;
      window.viewGeom = () => ({ tx: G_TX, ty: 0.29, fx: 1, fy: 1, halfX: 32, sw: 800, sh: 370 });
      const seeded = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;
      /* 반지름 2.5m 원. 방향은 게임과 같은 자리표를 쓴다 */
      function run(count, o) {
        const rnd = seeded(o.seed || 7), pos = [];
        G.players = Array.from({ length: count }, (_, i) => ({ id: "p" + i, name: "사람" + i, team: "none", slot: i, angleDeg: Math.round(i * 360 / count), hp: 100, isBot: false, connected: true, ready: true }));
        G.myId = "p0"; G.room.mode = "solo"; G.spots = {}; G.offsetRight = 0;
        G.players.forEach((p) => pos.push([2.5 * Math.cos(p.angleDeg * R), 2.5 * Math.sin(p.angleDeg * R)]));
        let good = 0, bad = 0, unknown = 0, t = 1000, vel = pos.map(() => [0, 0]);
        const frame = () => {
          const aim = aimDeg(), boxes = [];
          pos.forEach((q, i) => {
            if (!i) return;
            const dx = q[0] - pos[0][0], dy = q[1] - pos[0][1], dist = Math.hypot(dx, dy);
            const rel = normDeg(aim - Math.atan2(dy, dx) / R) + (rnd() - 0.5) * 2;
            if (Math.abs(rel) > 31) return;
            const c = 0.5 + Math.tan(rel * R) / G_TX / 2, h = Math.min(1, 1.3 / dist / 0.58), w = h * 0.2;
            boxes.push({ i, dist, rel, b: [c - w / 2, 0.5 - h / 2, c + w / 2, 0.5 + h / 2, 0.8] });
          });
          /* 뒤에 겹친 사람은 안 보인다 */
          const vis = boxes.filter((a) => !boxes.some((z) => z !== a && z.dist < a.dist && Math.abs(z.rel - a.rel) < 5));
          const r = { at: t, aim, off: G.offsetRight, persons: vis.map((v) => v.b) };
          learnSpots(r);
          return { r, vis };
        };
        G.arStage = "calibrate"; frame();
        const first = Object.keys(G.spots).length;
        G.arStage = "playing";
        for (let step = 0; step < 240; step++) { /* 0.25초씩 1분 */
          t += 250;
          if (o.sweep) G.offsetRight = 70 * Math.sin(step / 240 * Math.PI * 2 * 8);
          pos.forEach((q, i) => {
            if (o.walk && rnd() < 0.15) { const a = rnd() * 6.283; vel[i] = [Math.cos(a) * o.walk, Math.sin(a) * o.walk]; }
            q[0] += vel[i][0] * 0.25; q[1] += vel[i][1] * 0.25;
            /* 처음 자리에서 roam m 넘게는 벗어나지 않는다 */
            const h = [2.5 * Math.cos(G.players[i].angleDeg * R), 2.5 * Math.sin(G.players[i].angleDeg * R)], d = Math.hypot(q[0] - h[0], q[1] - h[1]);
            if (d > o.roam) { q[0] = h[0] + (q[0] - h[0]) * o.roam / d; q[1] = h[1] + (q[1] - h[1]) * o.roam / d; }
          });
          const f = frame();
          f.vis.forEach((v, j) => { const w = f.r.who[j]; if (!w) unknown++; else if (w === "p" + v.i) good++; else bad++; });
        }
        return { count, first, good, bad, unknown, right: Math.round(1000 * good / (good + bad + unknown)) / 10 };
      }
      const res = [];
      for (const [name, o] of [["제자리", { roam: 0 }], ["조금씩 움직임 1m", { walk: 0.8, roam: 1 }], ["많이 움직임 2m", { walk: 1.2, roam: 2 }]])
        for (const n of [3, 4, 6]) {
          const rs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => run(n, Object.assign({ sweep: true, seed: seed * 991 }, o)));
          res.push({ name, n, first: rs[0].first, avg: Math.round(rs.reduce((a, r) => a + r.right, 0) / 8), worst: Math.min(...rs.map((r) => r.right)), wrong: Math.round(100 * rs.reduce((a, r) => a + r.bad, 0) / rs.reduce((a, r) => a + r.good + r.bad + r.unknown, 0)) });
        }
      return res;
    });
    console.table(out);
    out.filter((r) => r.name === "제자리").forEach((r) => assert(r.avg >= 97, "제자리에서는 거의 다 맞아야 한다: " + JSON.stringify(r)));

    /* 방장은 쏜 폰이 알아본 사람만 깎는다 */
    const judged = await page.evaluate(() => {
      G.room.status = "playing"; G.room.mode = "team";
      G.players = ["red", "red", "blue", "blue"].map((team, i) => ({ id: "p" + i, name: "사람" + i, team, slot: i, angleDeg: i * 90, hp: 100, isBot: false, connected: true, ready: true }));
      const shot = (who) => { G.lastShotAt = {}; return hostShoot("p0", 180, null, { ar: true, pitch: 0, see: true, who }, "rifle"); };
      const a = shot("p3"), b = shot("p1");
      return { hit: a.target && a.target.id, friend: b.reason, hps: G.players.map((p) => p.hp) };
    });
    assert.deepStrictEqual(judged, { hit: "p3", friend: "friend", hps: [100, 100, 100, 70] });
    assert.deepStrictEqual(page.errors, []);
    console.log("통과: 사람 따라가기");
  } finally { await env.stop(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
