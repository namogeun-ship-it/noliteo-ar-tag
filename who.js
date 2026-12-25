/* 카메라 속 사람이 누구인지 알아낸다. 둥글게 서거나 순서를 정할 필요가 없다.
   원리: 내가 어떤 사람을 북동쪽에서 봤으면, 그 사람 폰은 나를 남서쪽에서 본다. 폰마다 본 방향만 서로 알리고(영상·사진은 보내지 않는다)
   서로 앞뒤가 맞는 짝을 고른다. 게임 내내 계속하므로 자리가 섞여도 다시 맞는다.
   방향은 모두 북쪽 기준 시계 방향(도). h는 화면 속 키(클수록 가깝다) */
(function (root) {
  "use strict";
  var R = Math.PI / 180;
  function norm(d) { d = d % 360; return d > 180 ? d - 360 : d < -180 ? d + 360 : d; }

  function Who() { this.reset(); }
  Who.prototype.reset = function () { this.tracks = []; this.nextId = 1; this.wear = {}; }; /* wear: 이름을 찾은 사람의 옷 색. 이 폰 안에만 있고 새 게임이면 지운다 */

  /* 사람 네모에서 옷 색 요약(윗옷 11칸 + 아래옷 11칸: 색깔 8, 검정·회색·흰색 3)을 만든다. px는 RGBA. 얼굴이나 모양은 남지 않는다 */
  Who.clothes = function (px, w, h) {
    var out = [];
    [[0.2, 0.48], [0.56, 0.85]].forEach(function (part) {
      var bin = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], sum = 0;
      for (var y = Math.floor(h * part[0]); y < h * part[1]; y++) for (var x = Math.floor(w * 0.3); x < w * 0.7; x++) {
        var i = (y * w + x) * 4, r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo;
        var sat = hi > 0 ? c / hi : 0, color = Math.max(0, Math.min(1, (sat - 0.15) / 0.25)) * Math.max(0, Math.min(1, (hi - 0.08) / 0.12));
        if (color > 0) { /* 이웃한 두 칸에 나눠 담아 빛이 조금 달라도 크게 바뀌지 않게 */
          var hue = (hi === r ? (g - b) / c + 6 : hi === g ? (b - r) / c + 2 : (r - g) / c + 4) % 6 / 6 * 8, k = Math.floor(hue), f = hue - k;
          bin[k % 8] += color * (1 - f); bin[(k + 1) % 8] += color * f;
        }
        var v = Math.min(1.999, hi * 2), n = Math.floor(v);
        bin[8 + n] += (1 - color) * (1 - (v - n)); bin[9 + n] += (1 - color) * (v - n);
        sum += 1;
      }
      bin.forEach(function (q) { out.push(sum ? Math.round(q / sum * 1000) / 1000 : 0); });
    });
    return out;
  };
  /* 두 옷 색이 얼마나 다른가. 0 같음 ~ 1 전혀 다름 */
  function unlike(a, b) {
    var s = 0;
    for (var i = 0; i < 22; i++) s += Math.sqrt(a[i] * b[i]);
    return Math.sqrt(Math.max(0, 1 - s / 2));
  }
  function colorCost(a, b, most) { if (!a || !b) return 0; var d = unlike(a, b) / 0.28; return Math.min(most, d * d / 2); }
  function blend(a, b, k) { return a ? a.map(function (v, i) { return v + (b[i] - v) * k; }) : b; }

  /* 한 화면에 보인 사람들(dets: [{b, h}])을 앞서 본 사람과 잇는다. facing 내가 보는 쪽, half 화각의 반. 돌려주는 값: 네모마다 이어진 사람 */
  Who.prototype.see = function (dets, at, facing, half) {
    var ts = this.tracks = this.tracks.filter(function (t) { return at - t.at < (t.n < 3 ? 1500 : 20000); });
    if (ts.length > 8) { ts.sort(function (a, b) { return b.at - a.at; }); ts.length = 8; }
    var cost = ts.map(function (t) {
      var dt = Math.max(0, (at - t.at) / 1000), p = t.b + t.v * Math.min(dt, 0.6), wide = Math.min(22, 3 + 9 * dt);
      return { miss: Math.abs(norm(facing - p)) < half - wide ? 2.5 : 0, to: dets.map(function (d) {
        var off = Math.abs(norm(d.b - p)) / wide, size = Math.log(d.h / t.h) / (0.12 + 0.25 * Math.min(dt, 2));
        return off > 3 ? Infinity : (off * off + Math.min(6, size * size)) / 2 + Math.log(wide) + colorCost(t.c, d.c, 4);
      }) };
    });
    var best = Infinity, pick = [], now = [];
    (function go(i, sum, used, left) {
      if (sum >= best) return;
      if (i === ts.length) { if (sum + left * 8 < best) { best = sum + left * 8; pick = now.slice(); } return; }
      cost[i].to.forEach(function (c, j) { if (c < Infinity && !(used & (1 << j))) { now[i] = j; go(i + 1, sum + c, used | (1 << j), left - 1); } });
      now[i] = -1; go(i + 1, sum + cost[i].miss, used, left);
    })(0, 0, 0, dets.length);
    var out = [], self = this;
    ts.forEach(function (t, i) {
      var d = dets[pick[i]];
      if (!d) return;
      var dt = (at - t.at) / 1000;
      t.v = dt > 0.05 && dt < 1.5 ? Math.max(-40, Math.min(40, t.v * 0.5 + norm(d.b - t.b) / dt * 0.5)) : 0;
      t.b = norm(d.b); t.h = d.h; t.at = at; t.n += 1; if (d.c) t.c = blend(t.c, d.c, 0.3);
      out[pick[i]] = t;
    });
    this.fresh = out.some(function (t) { return t && t.n === 2; }); /* 새로 나타난 사람이 있으면 바로 이름을 찾아 본다 */
    dets.forEach(function (d, j) {
      if (out[j]) return;
      out[j] = { id: self.nextId++, b: norm(d.b), h: d.h, c: d.c || null, v: 0, at: at, n: 1, who: null, e: {} };
      self.tracks.push(out[j]);
    });
    return out;
  };

  /* 다른 폰에 알릴 내용: [방향, 키, 본 지 몇 초]. 잠깐 스친 것은 뺀다 */
  Who.prototype.report = function (at) {
    return this.tracks.filter(function (t) { return t.n >= 2; }).map(function (t) { return [Math.round(t.b), Math.round(t.h * 100) / 100, Math.round((at - t.at) / 100) / 10]; });
  };

  /* 위치(GPS)를 남에게 알릴 모양으로 바꾼다: [동쪽, 북쪽, 오차] (미터).
     실제 좌표는 보내지 않는다. 512로 나눈 나머지만 남겨, 가까이 있는 친구끼리는 서로 어느 쪽인지 알지만 어느 동네인지는 알 수 없다 */
  var WRAP = 512, EARTH = 6378137;
  Who.place = function (lat, lon, acc) {
    var x = EARTH * lon * R, y = EARTH * Math.log(Math.tan(Math.PI / 4 + lat * R / 2));
    return [Math.round((x % WRAP + WRAP) % WRAP * 10) / 10, Math.round((y % WRAP + WRAP) % WRAP * 10) / 10, Math.round(acc)];
  };
  /* 내 자리(a)에서 본 친구 자리(b): {x 동쪽, y 북쪽, s 오차} (미터). lat은 내 위도(지도 배율을 되돌릴 때만 쓰고 보내지 않는다) */
  Who.between = function (a, b, lat) {
    var k = Math.cos(lat * R), near = function (d) { return ((d + WRAP * 1.5) % WRAP - WRAP / 2) * k; };
    return { x: near(b[0] - a[0]), y: near(b[1] - a[1]), s: Math.max(3, Math.sqrt(a[2] * a[2] + b[2] * b[2]) * 0.7) };
  };
  /* 카메라로 본 사람이 GPS가 알려 준 자리와 얼마나 어긋나나. GPS 오차가 둘 사이보다 크면 누구에게나 비슷한 값이라 영향이 없다 */
  function farOff(t, g) {
    var d = 2 / t.h, sn = Math.sin(t.b * R), cs = Math.cos(t.b * R), along = g.x * sn + g.y * cs - d, side = g.x * cs - g.y * sn;
    return Math.min(4, along * along / (2 * (g.s * g.s + d * d * 0.12)) + side * side / (2 * (g.s * g.s + d * d * 0.07)));
  }

  /* 이름 붙이기. ids: 나 말고 사람들의 id. looks: {id: {t: report(), at: 받은 때, g: 내 센서 방향 기준 between()}} */
  Who.prototype.solve = function (ids, looks, at) {
    var ts = this.tracks.filter(function (t) { return t.n >= 2 && at - t.at < 12000; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 5);
    if (!ts.length || !ids.length) return;
    if (ids.length === 1) { /* 상대가 한 명뿐이면 가장 크게 보이는 사람 */
      var big = ts.filter(function (t) { return t.at === ts[0].at; }).sort(function (a, b) { return b.h - a.h; })[0];
      this.tracks.forEach(function (t) { t.who = t === big ? ids[0] : null; });
      return;
    }
    var pos = ts.map(function (t) { return [Math.sin(t.b * R) / t.h, Math.cos(t.b * R) / t.h]; });
    var seen = ids.map(function (id) {
      var l = looks[id];
      if (!l || at - l.at > 6000) return null;
      return l.t.map(function (x) { return { b: x[0], h: x[1], w: 12 + 4 * (x[2] + (at - l.at) / 1000) }; }).filter(function (x) { return x.w < 75; });
    });
    var NONE = 4.5, table = ts.map(function () { return ids.map(function () { return Infinity; }).concat(Infinity); }), chosen = [], self = this;
    /* GPS: 사람마다의 차이만 쓴다. GPS 오차의 1.5배보다 가까이 보이는 사람에게는 도움이 안 돼 쓰지 않는다 */
    var gps = ts.map(function (t) {
      var row = ids.map(function (id) { var l = looks[id]; return l && l.g && at - l.at < 6000 && 2 / t.h > l.g.s * 1.5 ? farOff(t, l.g) : null; });
      var on = row.filter(function (v) { return v !== null; }), low = on.length ? Math.min.apply(null, on) : 0;
      return row.map(function (v) { return v === null ? 0 : v - low; });
    });
    /* p번 사람이 k번 자리에 있다고 치면, 그 폰이 본 방향들과 얼마나 어긋나나 */
    function misfit(p, k) {
      var mine = seen[p];
      if (!mine || !mine.length) return 2.6; /* 알려 온 것이 없으면 남은 자리로만 짐작한다 */
      var back = Math.atan2(-pos[k][0], -pos[k][1]) / R, own = 2 * (at - ts[k].at) / 1000, best = 3.6;
      var others = [];
      for (var i = 0; i < ts.length; i++) if (i !== k && chosen[i] >= 0) others.push(Math.atan2(pos[i][0] - pos[k][0], pos[i][1] - pos[k][1]) / R);
      for (var j = 0; j < mine.length; j++) {
        var m = mine[j], off = norm(m.b - back), s = Math.log(m.h / ts[k].h) / 0.35, w = m.w + own;
        var c = Math.min(5, off * off / (2 * (w * w + 100))) + Math.min(2.5, s * s / 2) + Math.log(w / 12) * 0.5;
        var drift = Math.max(-25, Math.min(25, off * 0.7)); /* 그 폰 나침반이 어긋난 만큼은 봐준다 */
        for (var q = 0; q < others.length && c < best; q++) {
          var near = 1.2;
          for (var z = 0; z < mine.length; z++) if (z !== j) { var r = norm(mine[z].b - drift - others[q]), ww = mine[z].w + 12; near = Math.min(near, r * r / (2 * ww * ww)); }
          c += near;
        }
        if (c < best) best = c;
      }
      return best;
    }
    (function go(i, used) {
      if (i < ts.length) {
        for (var p = 0; p < ids.length; p++) if (!(used & (1 << p))) { chosen[i] = p; go(i + 1, used | (1 << p)); }
        chosen[i] = -1; go(i + 1, used); return;
      }
      var sum = 0;
      for (var k = 0; k < ts.length; k++) sum += chosen[k] < 0 ? NONE : misfit(chosen[k], k) + colorCost(ts[k].c, self.wear[ids[chosen[k]]], 5) + gps[k][chosen[k]];
      for (k = 0; k < ts.length; k++) { var col = chosen[k] < 0 ? ids.length : chosen[k]; if (sum < table[k][col]) table[k][col] = sum; }
    })(0, 0);
    /* 한 번의 계산에 휘둘리지 않게 조금씩 섞고, 둘째와 차이가 날 때만 이름을 정한다 */
    var claims = [];
    ts.forEach(function (t, k) {
      var low = Math.min.apply(null, table[k]), e = {};
      ids.concat("?").forEach(function (id, c) { var v = Math.min(8, table[k][c] - low); e[id] = t.e[id] == null ? v : (t.e[id] + v) / 2; });
      t.e = e;
      var order = Object.keys(e).sort(function (a, b) { return e[a] - e[b]; });
      if (order[0] !== "?") claims.push({ t: t, id: order[0], gap: e[order[1]] - e[order[0]] });
      if (t.who && (order[0] !== t.who && e[t.who] - e[order[0]] > 1)) t.who = null; /* 앞뒤가 계속 안 맞으면 이름을 뗀다 */
    });
    claims.sort(function (a, b) { return b.gap - a.gap; }).forEach(function (c) {
      if (c.gap < 0.5) return;
      self.tracks.forEach(function (t) { if (t !== c.t && t.who === c.id) t.who = null; });
      c.t.who = c.id;
      /* 이름이 확실할 때만 옷 색을 외운다 */
      if (c.gap > 2.5 && c.t.c && at - c.t.at < 1000) self.wear[c.id] = blend(self.wear[c.id], c.t.c, 0.15);
    });
  };
  Who.prototype.find = function (id) { return this.tracks.filter(function (t) { return t.who === id; })[0] || null; };
  if (typeof module === "object" && module.exports) module.exports = Who; else root.Who = Who;
})(typeof globalThis === "object" ? globalThis : self);
