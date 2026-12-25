/* 게임 도중 한쪽 화면이 새로 열려도 곧바로 다시 이어져야 한다 */
const assert = require("assert");
const { start, until, duel, beginSim } = require("./harness");

async function run(who) {
  const env = await start();
  try {
    const { host, guest } = await duel(env);
    await beginSim(host, guest);
    await host.waitForTimeout(12000); /* 그동안 서로 보낸 메시지가 쌓인다 */
    const page = who === "host" ? host : guest, other = who === "host" ? guest : host;
    await page.reload();
    await until(page, () => G.screen === "room" && G.room && G.room.status === "playing", who + " 이어 하기");
    await page.click('[data-action="sim"]');
    await other.waitForTimeout(2000);
    const otherHp = who === "host" ? "G.players[1].hp" : "G.players[0].hp";
    await page.evaluate(() => fire());
    await until(other, otherHp.replace("G.players", "(G.players)") + " === 70", who + "가 다시 연 뒤 쏜 것이 상대에게 반영", 5000);
    await other.evaluate(() => fire());
    await until(page, "me().hp === 70", who + "가 다시 연 뒤 상대가 쏜 것이 반영", 5000);
    console.log("통과: " + who + " 새로 열기");
  } finally { await env.stop(); }
}

(async () => {
  let failed = 0;
  for (const who of ["guest", "host"]) await run(who).catch((e) => { failed++; console.error("실패(" + who + "): " + e.message); });
  process.exit(failed ? 1 : 0);
})();
