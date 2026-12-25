/* 폰 세 대가 아무 데나 서서 한 바퀴 돌면 서로 이름을 찾고 저절로 시작한다. 카메라 속 사람 네모만 계산으로 넣는다 */
const assert = require("assert");
const { start, until } = require("./harness");

(async () => {
  const env = await start();
  try {
    const names = ["민준", "서연", "지호"], at = { 민준: [0, 0], 서연: [1.5, 3], 지호: [-2.5, 1] }, sensor = [40, -110, 205], error = [6, -8, 4];
    const phones = [];
    for (let i = 0; i < 3; i++) phones.push(await env.phone(names[i], "&n=" + i));
    await phones[0].click('[data-action="create"][data-mode="solo"]');
    const code = await phones[0].evaluate(() => G.room.code);
    for (const p of phones.slice(1)) { await p.fill("#room-code", code); await p.click('[data-action="join"]'); }
    await until(phones[0], () => G.players.length === 3, "셋이 모임");
    await until(phones[1], () => G.room && G.players.length === 3, "모두에게 명단");
    await until(phones[2], () => G.room && G.players.length === 3, "모두에게 명단");
    await phones[0].click('[data-action="start"]');
    for (let i = 0; i < 3; i++) {
      await until(phones[i], () => G.room.status === "playing", "시작");
      await phones[i].evaluate(({ at, me, sensor, error }) => {
        const R = Math.PI / 180, TX = 0.625;
        let last = null, face = Math.random() * 360;
        window.viewGeom = () => ({ tx: TX, ty: 0.29, fx: 1, fy: 1, halfX: 32, sw: 844, sh: 390 });
        Vision.persons = () => last;
        Vision.info = () => ({ state: "on", pct: 100, enabled: true, depth: false, person: true, last });
        G.cameraOn = G.compassOn = true; G.arStage = "calibrate";
        /* 센서 값 = 실제 방향 + 나침반 오차 - 센서 기준 */
        const raw = () => face + error - sensor;
        calibRef = headingRef = raw(); G.north = sensor; G.offsetRight = 0;
        renderRoom();
        window.turnTo = null;
        setInterval(() => {
          face = window.turnTo === null ? face + 9 : window.turnTo;
          headingRef = raw(); G.offsetRight = normDeg(headingRef - calibRef);
          const persons = [];
          Object.keys(at).forEach((n) => {
            if (n === me) return;
            const dx = at[n][0] - at[me][0], dy = at[n][1] - at[me][1], a = normDeg(Math.atan2(dx, dy) / R - face), h = Math.min(0.95, 2 / Math.hypot(dx, dy));
            if (Math.abs(a) < 29) { const c = 0.5 + Math.tan(a * R) / TX / 2; persons.push([c - h / 8, 0.5 - h / 2, c + h / 8, 0.5 + h / 2, 0.9]); }
          });
          last = { at: Date.now(), head: calibRef + G.offsetRight, off: G.offsetRight, persons };
          learnSpots(last); updateStageHud();
        }, 200);
      }, { at, me: names[i], sensor: sensor[i], error: error[i] });
    }
    for (const p of phones) await until(p, () => G.arStage === "playing", "모두 찾고 저절로 시작", 25000);
    /* 이름과 방향이 맞는지: 지호 쪽을 보고 쏘면 지호만 깎인다 */
    await until(phones[0], () => G.players.every((p) => p.ready !== false), "모두 준비");
    await phones[1].evaluate((f) => { window.turnTo = f; }, Math.atan2(-4, -2) * 180 / Math.PI);
    await phones[1].waitForTimeout(600);
    await phones[1].evaluate(() => fire());
    await until(phones[0], () => G.players.find((p) => p.name === "지호").hp === 70, "겨눈 지호가 맞음");
    assert.strictEqual(await phones[0].evaluate(() => G.players.find((p) => p.name === "민준").hp), 100);
    assert.deepStrictEqual(phones.flatMap((p) => p.errors), []);
    console.log("통과: 세 폰이 서로 찾기");
  } finally { await env.stop(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
