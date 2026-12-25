/* 판정 규칙: 준비 전 보호, 방향 보정, 알아본 사람만 맞힘, 팀전 봇, 옛 상태 버리기 */
const assert = require("assert");
const { start, until, duel, camera } = require("./harness");

(async () => {
  const env = await start();
  try {
    const { host, guest } = await duel(env);
    await host.click('[data-action="start"]');
    await until(guest, () => G.room.status === "playing", "참가자도 시작");
    assert.strictEqual(await host.locator('[data-action="sim"]').count(), 0, "친구와 할 때는 카메라 없이 하는 단추가 없다");
    await camera(host);
    await host.evaluate(() => fire());
    await host.waitForTimeout(800);
    assert.strictEqual(await host.evaluate(() => G.players[1].hp), 100, "정면을 맞추기 전인 상대는 맞지 않는다");
    await camera(guest);
    await until(host, () => G.players[1].ready === true, "상대 준비 알림");
    await host.evaluate(() => fire());
    await until(guest, () => me().hp === 70, "준비한 뒤에는 맞는다");

    /* 1대1에서 방향이 40도 어긋났을 때, 상대가 화면 가운데에 보이면 바로잡힌다 */
    const off = await host.evaluate(() => {
      window.viewGeom = () => ({ tx: 0.625, ty: 0.3, fx: 1, fy: 1, halfX: 32, sw: 800, sh: 400 });
      G.arStage = "playing"; G.offsetRight = 40; calibRef = 0;
      learnSpots({ at: Date.now(), head: 40, off: 40, persons: [[0.4, 0.2, 0.6, 0.9, 0.9]] });
      learnSpots({ at: Date.now(), head: 40, off: 40, persons: [[0.4, 0.2, 0.6, 0.9, 0.9]] });
      return [normDeg(aimDeg() - spotOf(me(), enemies()[0])), normDeg(shotAim() - bearingDeg(me(), enemies()[0]))];
    });
    assert(Math.abs(off[0]) < 1 && Math.abs(off[1]) < 1, "보정 뒤에는 상대가 정면: " + off);

    /* 늦게 온 옛 상태는 버린다 */
    const hp = await guest.evaluate(() => {
      const old = { type: "state", room: G.room, players: G.players.map((p) => ({ ...p, hp: 100 })), events: [], ts: G.stateTs - 5000 };
      guestHandleMessage(old);
      return me().hp;
    });
    assert.strictEqual(hp, 70, "옛 상태로 체력이 돌아가지 않는다");

    /* 폰이 알아본 사람만 깎는다. 여럿인데 누군지 모르면 아무도 안 깎는다 */
    const page = await env.phone("심판", "&n=4");
    await page.click('[data-action="create"][data-mode="team"]');
    const judged = await page.evaluate(() => {
      G.room.status = "playing";
      G.players = ["red", "red", "blue", "blue"].map((team, i) => ({ id: "p" + i, name: "사람" + i, team, slot: i, angleDeg: i * 90, hp: 100, isBot: false, connected: true, ready: true }));
      const shot = (who) => { G.lastShotAt = {}; return hostShoot("p0", 180, null, { ar: true, pitch: 0, see: true, who }, "rifle"); };
      const a = shot("p3"), b = shot("p1"), c = shot(null);
      return { hit: a.target && a.target.id, reasons: [b.reason, c.reason], hps: G.players.map((p) => p.hp) };
    });
    assert.deepStrictEqual(judged, { hit: "p3", reasons: ["friend", "who"], hps: [100, 100, 100, 70] });

    /* 카메라 없이 쏜 총은 친구를 못 맞힌다 */
    assert.strictEqual(await page.evaluate(() => { G.lastShotAt = {}; return hostShoot("p0", 180, null, null, "rifle").reason; }), "camera");
    await page.evaluate(() => { G.arStage = "gate"; roomAction("sim"); });
    assert.strictEqual(await page.evaluate(() => G.arStage), "gate");

    /* 팀전: 사람과 같은 편 봇은 상대 봇을 쏜다 */
    const solo = await env.phone("혼자", "&n=3");
    await solo.click('[data-action="create"][data-mode="team"]');
    await solo.click('[data-action="set-team"][data-team="red"]');
    await solo.click('[data-action="add-bot"][data-team="red"]');
    await solo.click('[data-action="add-bot"][data-team="blue"]');
    await solo.click('[data-action="start"]');
    await solo.click('[data-action="sim"]');
    await until(solo, () => G.events.some((e) => e.actorId === G.players.find((p) => p.name === "봇1").id && e.kind !== "info"), "내 편 봇이 쏜다", 9000);
    assert.deepStrictEqual(host.errors.concat(guest.errors, solo.errors), []);
    console.log("통과: 판정 규칙");
  } finally { await env.stop(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
