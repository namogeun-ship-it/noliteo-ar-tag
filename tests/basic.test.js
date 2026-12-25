/* 두 폰: 방 만들기·참가·시작·사격·탈락·탈락 뒤 발사 차단 */
const assert = require("assert");
const { start, until, duel, begin, camera } = require("./harness");

(async () => {
  const env = await start();
  try {
    const { host, guest } = await duel(env);
    await begin(host, guest);
    for (const hp of [70, 40, 10, 0]) {
      await guest.evaluate(() => fire());
      await until(host, "me() && G.players[1] && G.players[0].hp === " + hp, "방장 체력 " + hp);
      await guest.waitForTimeout(700);
    }
    await until(guest, () => G.room.status === "finished" && G.room.winner === "아이", "아이 승리");
    const before = await host.evaluate(() => G.ammo);
    await host.evaluate(() => fire());
    assert.strictEqual(await host.evaluate(() => G.ammo), before, "탈락한 사람은 발사되지 않는다");
    assert.deepStrictEqual(host.errors.concat(guest.errors), []);
    console.log("통과: 기본 1대1");
  } finally { await env.stop(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
