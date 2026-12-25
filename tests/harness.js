/* 폰 여러 대를 한 컴퓨터에서 흉내 낸다. 공개 중계 서버 대신 시험 안의 작은 MQTT 중계를 쓰고 ntfy는 막는다.
   실행: node tests/<이름>.test.js (Playwright와 Chromium 필요) */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webp": "image/webp", ".mp3": "audio/mpeg", ".glb": "model/gltf-binary" };

function serve() {
  const server = http.createServer(function (req, res) {
    const file = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

/* CONNECT·SUBSCRIBE·PUBLISH·PING만 아는 중계. 브로커 주소마다 따로 둔다 */
function makeBroker() {
  const subs = new Set();
  return function (ws) {
    const me = { ws, topics: new Set() };
    subs.add(me);
    ws.onClose(() => subs.delete(me));
    ws.onMessage((data) => {
      const buf = Buffer.from(data);
      let i = 1, mul = 1, len = 0, b;
      do { b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
      const body = buf.subarray(i, i + len), kind = buf[0] >> 4;
      if (kind === 1) ws.send(Buffer.from([0x20, 2, 0, 0]));
      else if (kind === 8) { const n = body.readUInt16BE(2); me.topics.add(body.subarray(4, 4 + n).toString()); ws.send(Buffer.from([0x90, 3, body[0], body[1], 0])); }
      else if (kind === 3) { const topic = body.subarray(2, 2 + body.readUInt16BE(0)).toString(); subs.forEach((s) => { if (s.topics.has(topic)) s.ws.send(buf); }); }
      else if (kind === 12) ws.send(Buffer.from([0xd0, 0]));
    });
  };
}

async function start() {
  const server = await serve();
  const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const brokers = { emqx: makeBroker(), hivemq: makeBroker() };
  const url = "http://127.0.0.1:" + server.address().port + "/";
  async function phone(name, query) {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, permissions: ["camera"] });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    /* 센서 허용과 움직이지 않는 방향 센서를 흉내 낸다 */
    await page.addInitScript(() => {
      DeviceOrientationEvent.requestPermission = () => Promise.resolve("granted");
      setInterval(() => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 90, beta: 0, gamma: -90 })), 100);
    });
    await page.route(/fonts\.(googleapis|gstatic)\.com|ntfy\.sh|cdn\.jsdelivr\.net/, (r) => r.abort());
    await page.routeWebSocket(/broker\.emqx\.io/, brokers.emqx);
    await page.routeWebSocket(/broker\.hivemq\.com/, brokers.hivemq);
    await page.goto(url + "?gun=2d" + (query || ""));
    await page.fill("#player-name", name);
    page.errors = errors;
    return page;
  }
  return { phone, url, stop: async () => { await browser.close(); server.close(); } };
}

/* 조건이 참이 될 때까지 기다린다. 못 되면 무엇을 기다렸는지 알려 주고 실패 */
async function until(page, fn, what, ms) {
  try { await page.waitForFunction(fn, null, { timeout: ms || 8000, polling: 100 }); }
  catch (e) { throw new Error("기다렸지만 안 됨: " + what); }
}

async function duel(env) {
  const host = await env.phone("아빠", "&n=1"), guest = await env.phone("아이", "&n=2");
  await host.click('[data-action="create"][data-mode="duel"]');
  const code = await host.evaluate(() => G.room.code);
  await guest.fill("#room-code", code);
  await guest.click('[data-action="join"]');
  await until(host, () => G.players.length === 2, "방장 명단에 두 명");
  await until(guest, () => !G.joining && G.players.length === 2, "참가자가 방에 들어옴");
  return { host, guest, code };
}

/* 카메라를 켜고 바로 시작한다 */
async function camera(page) {
  await page.click('[data-action="start-ar"]');
  await page.click('[data-action="calibrate"]');
  await until(page, () => G.arStage === "playing" && !!viewGeom(), "카메라 켜고 시작");
}

async function begin(host, guest) {
  await host.click('[data-action="start"]');
  await until(guest, () => G.room.status === "playing", "참가자도 시작");
  for (const p of [host, guest]) await camera(p);
}

module.exports = { start, until, duel, begin, camera };
