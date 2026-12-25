/* 카메라 화면을 폰 안에서만 분석하는 작업자. 영상은 어디에도 보내지 않는다.
   - depth: 화면 각 점이 얼마나 가까운지(Depth Anything V2 Small, Apache-2.0)
   - person: 사람이 보이는 자리(MediaPipe EfficientDet-Lite0, Apache-2.0)
   받는 말: {type:"init", depth, person} / {type:"frame", id, bitmap}
   보내는 말: {type:"progress", pct} / {type:"ready", depth, person} / {type:"result", id, depth, persons, ms} */
import "./who.js"; /* 옷 색 요약(Who.clothes) */
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/";
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
let cpuOnly = false, ort = null, depth = null, depthBackend = "", person = null, canvas = null, ctx = null, crop = null, cropCtx = null;

async function getFile(name, onPct) {
  const url = new URL("assets/vision/" + name, self.location.href).href;
  let cache = null;
  try { cache = await caches.open("noliteo-vision-1"); const hit = await cache.match(url); if (hit) return await hit.arrayBuffer(); } catch (e) {}
  const res = await fetch(url);
  if (!res.ok) throw new Error(name + " " + res.status);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (total && onPct) onPct(Math.min(1, got / total));
  }
  const buf = await new Blob(parts).arrayBuffer();
  try { if (cache) await cache.put(url, new Response(buf.slice(0))); } catch (e) {}
  return buf;
}
function size(w, h) {
  if (!canvas) { canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext("2d", { willReadFrequently: true }); }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
/* 폰 화면이 세로로 잠긴 채 가로로 들면 영상이 옆으로 누워 온다. 분석하기 전에 바로 세운다 */
let up = null, upCtx = null;
function upright(bitmap, turn) {
  if (!turn) return bitmap;
  const w = bitmap.height, h = bitmap.width;
  if (!up) { up = new OffscreenCanvas(w, h); upCtx = up.getContext("2d"); }
  if (up.width !== w || up.height !== h) { up.width = w; up.height = h; }
  upCtx.setTransform(1, 0, 0, 1, 0, 0);
  upCtx.translate(w / 2, h / 2); upCtx.rotate(turn * Math.PI / 180);
  upCtx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  return up;
}
async function runDepth(bitmap) {
  const tall = bitmap.height >= bitmap.width, w = tall ? 196 : 252, h = tall ? 252 : 196, n = w * h;
  size(w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (px[i * 4 + k] / 255 - MEAN[k]) / STD[k];
  const out = await depth.run({ [depth.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, h, w]) });
  const t = out[depth.outputNames[0]];
  const d = Float32Array.from(t.data instanceof Float32Array ? t.data : await t.getData());
  const H = t.dims[t.dims.length - 2], W = t.dims[t.dims.length - 1];
  if (t.dispose) t.dispose();
  for (let i = 0; i < d.length; i += 97) if (!Number.isFinite(d[i])) throw new Error("depth NaN");
  return { data: d, w: W, h: H };
}
async function initDepth(onPct) {
  const tries = self.navigator.gpu && !cpuOnly ? ["webgpu", "wasm"] : ["wasm"];
  for (const kind of tries) {
    try {
      if (kind === "webgpu") {
        const ad = await self.navigator.gpu.requestAdapter();
        if (!ad || !ad.features.has("shader-f16")) continue;
      }
      ort = await import(ORT + (kind === "webgpu" ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs"));
      ort.env.wasm.wasmPaths = ORT;
      ort.env.wasm.numThreads = 1;
      const buf = await getFile(kind === "webgpu" ? "depth_q4f16.onnx" : "depth_int8.onnx", onPct);
      depth = await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: [kind], graphOptimizationLevel: "all" });
      const probe = new OffscreenCanvas(196, 252);
      probe.getContext("2d").fillRect(0, 0, 196, 252);
      await runDepth(probe); /* 첫 실행은 느리므로 미리 한 번 돌린다. 못 돌리면 다음 방식으로 */
      depthBackend = kind;
      return true;
    } catch (e) { depth = null; self.postMessage({ type: "note", text: "depth " + kind + ": " + (e && e.message || e) }); }
  }
  return false;
}
async function initPerson(onPct) {
  try {
    const mp = await import(MP + "vision_bundle.mjs");
    const files = await mp.FilesetResolver.forVisionTasks(MP + "wasm", true);
    const model = new Uint8Array(await getFile("person.tflite", onPct));
    for (const delegate of ["GPU", "CPU"]) {
      try {
        const det = await mp.ObjectDetector.createFromOptions(files, {
          baseOptions: { modelAssetBuffer: model.slice(), delegate: delegate }, runningMode: "IMAGE",
          scoreThreshold: 0.3, maxResults: 6, categoryAllowlist: ["person"] });
        det.detect(probeCanvas());
        person = det;
        return true;
      } catch (e) { self.postMessage({ type: "note", text: "person " + delegate + ": " + (e && e.message || e) }); }
    }
  } catch (e) { self.postMessage({ type: "note", text: "person: " + (e && e.message || e) }); }
  return false;
}
function probeCanvas() {
  const c = new OffscreenCanvas(320, 320);
  c.getContext("2d").fillRect(0, 0, 320, 320);
  return c;
}
/* 전체 화면과 가운데를 두 배로 키운 화면을 함께 본다. 멀리 있는 사람은 전체 화면에서 너무 작기 때문이다 */
function runPerson(bitmap) {
  const W = bitmap.width, H = bitmap.height, all = [];
  if (!crop) { crop = new OffscreenCanvas(384, 384); cropCtx = crop.getContext("2d"); }
  [[0, 0, 1, 1], [0.25, 0.25, 0.5, 0.5]].forEach(function (r) {
    const sw = r[2] * W, sh = r[3] * H, k = 384 / Math.max(sw, sh), dw = Math.round(sw * k), dh = Math.round(sh * k);
    crop.width = dw; crop.height = dh;
    cropCtx.drawImage(bitmap, r[0] * W, r[1] * H, sw, sh, 0, 0, dw, dh);
    person.detect(crop).detections.forEach(function (d) {
      const b = d.boundingBox, c = d.categories[0];
      all.push([r[0] + b.originX / dw * r[2], r[1] + b.originY / dh * r[3], r[0] + (b.originX + b.width) / dw * r[2], r[1] + (b.originY + b.height) / dh * r[3], c ? c.score : 0]);
    });
  });
  all.sort(function (a, b) { return b[4] - a[4]; });
  const keep = [];
  all.forEach(function (a) {
    const same = keep.some(function (b) {
      const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (iw <= 0 || ih <= 0) return false;
      const small = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
      return iw * ih > small * 0.5;
    });
    if (!same) keep.push(a);
  });
  return keep.map(function (b) { return b.concat([clothesOf(bitmap, b)]); });
}
let wear = null, wearCtx = null;
function clothesOf(pic, b) {
  if (!wear) { wear = new OffscreenCanvas(20, 40); wearCtx = wear.getContext("2d", { willReadFrequently: true }); }
  const x = Math.max(0, b[0]) * pic.width, y = Math.max(0, b[1]) * pic.height, w = Math.min(1, b[2]) * pic.width - x, h = Math.min(1, b[3]) * pic.height - y;
  if (w < 4 || h < 8) return null;
  wearCtx.drawImage(pic, x, y, w, h, 0, 0, 20, 40);
  return self.Who.clothes(wearCtx.getImageData(0, 0, 20, 40).data, 20, 40);
}
self.onmessage = async function (ev) {
  const m = ev.data;
  if (m.type === "init") {
    cpuOnly = !!m.cpu;
    const pct = { d: m.depth ? 0 : 1, p: m.person ? 0 : 1 };
    const tell = function () { self.postMessage({ type: "progress", pct: Math.round((pct.d * 0.85 + pct.p * 0.15) * 100) }); };
    const okP = m.person ? (person ? true : await initPerson(function (v) { pct.p = v; tell(); })) : false;
    const okD = m.depth ? (depth ? true : await initDepth(function (v) { pct.d = v; tell(); })) : false;
    self.postMessage({ type: "ready", depth: okD, person: okP, backend: depthBackend });
    return;
  }
  if (m.type === "frame") {
    const t = performance.now(), pic = upright(m.bitmap, m.turn), out = { type: "result", id: m.id, depth: null, persons: null };
    try { if (depth && m.depth) out.depth = await runDepth(pic); } catch (e) { out.error = String(e && e.message || e); }
    try { if (person && m.person) out.persons = runPerson(pic); } catch (e) { out.error = String(e && e.message || e); }
    if (m.bitmap.close) m.bitmap.close();
    out.ms = Math.round(performance.now() - t);
    self.postMessage(out, out.depth ? [out.depth.data.buffer] : []);
  }
};
