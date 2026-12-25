/* 판정 규칙: 준비 전 보호, 방향 보정, 자리 배치 좌우, 팀전 봇, 옛 상태 버리기 */
const assert = require("assert");
const { start, until, duel } = require("./harness");

(async () => {
  const env = await start();
  try {
    const { host, guest } = await duel(env);
    await host.click('[data-action="start"]');
    await until(guest, () => G.room.status === "playing", "참가자도 시작");
    await host.click('[data-action="sim"]');
    await host.evaluate(() => fire());
    await host.waitForTimeout(800);
    assert.strictEqual(await host.evaluate(() => G.players[1].hp), 100, "정면을 맞추기 전인 상대는 맞지 않는다");
    await guest.click('[data-action="sim"]');
    await until(host, () => G.players[1].ready === true, "상대 준비 알림");
    await host.evaluate(() => fire());
    await until(guest, () => me().hp === 70, "준비한 뒤에는 맞는다");

    /* 1대1에서 방향이 40도 어긋났을 때, 상대가 화면 가운데에 보이면 바로잡힌다 */
    const drift = await host.evaluate(() => {
      window.viewGeom = () => ({ tx: 0.625, ty: 0.3, fx: 1, fy: 1, halfX: 32, sw: 800, sh: 400 });
      G.offsetRight = 40;
      for (let i = 0; i < 6; i++) learnDrift({ aim: aimDeg(), persons: [[0.4, 0.2, 0.6, 0.9, 0.9]] });
      return { drift: G.drift, off: normDeg(aimDeg() - bearingDeg(me(), enemies()[0])) };
    });
    assert(Math.abs(drift.off) < 1, "보정 뒤에는 상대가 정면: " + JSON.stringify(drift));

    /* 3명: 배치도에서 내 왼쪽에 그린 사람은 조준 화면에서도 왼쪽이어야 한다 */
    const sides = await host.evaluate(() => {
      const ps = [0, 120, 240].map((a, i) => ({ angleDeg: a, i }));
      return ps.slice(1).map((p) => {
        const screenX = -Math.cos((p.i * 120 - 90) * Math.PI / 180); /* circleHtml의 x */
        const rel = normDeg(ps[0].angleDeg + 180 - bearingDeg(ps[0], p)); /* +면 화면 오른쪽 */
        /* 배치도 위쪽에 앉아 아래(가운데)를 보는 사람에게는 그림의 왼쪽이 오른손 쪽이다 */
        return Math.sign(rel) === -Math.sign(screenX);
      });
    });
    assert.deepStrictEqual(sides, [true, true], "배치도 좌우");

    /* 늦게 온 옛 상태는 버린다 */
    const hp = await guest.evaluate(() => {
      const old = { type: "state", room: G.room, players: G.players.map((p) => ({ ...p, hp: 100 })), events: [], ts: G.stateTs - 5000 };
      guestHandleMessage(old);
      return me().hp;
    });
    assert.strictEqual(hp, 70, "옛 상태로 체력이 돌아가지 않는다");

    /* 팀전: 사람과 같은 편 봇은 상대 봇을 쏜다 */
    const solo = await env.phone("혼자", "&n=3");
    await solo.click('[data-action="mode"][data-mode="team"]');
    await solo.click('[data-action="create-mode"]');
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
