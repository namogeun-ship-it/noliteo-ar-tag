/* 카메라 속 사람이 누구인지 알아낸다. 둥글게 서거나 순서를 정할 필요가 없다.
   원리: 내가 어떤 사람을 북동쪽에서 봤으면, 그 사람 폰은 나를 남서쪽에서 본다. 폰마다 본 방향만 서로 알리고(영상·사진은 보내지 않는다)
   서로 앞뒤가 맞는 짝을 고른다. 게임 내내 계속하므로 자리가 섞여도 다시 맞는다.
   방향은 모두 북쪽 기준 시계 방향(도). h는 화면 속 키(클수록 가깝다) */
(function (root) {
  "use strict";
  var R = Math.PI / 180;
  function norm(d) { d = d % 360; return d > 180 ? d - 360 : d < -180 ? d + 360 : d; }

  function Who() { this.reset(); }
  Who.prototype.reset = function () { this.tracks = []; this.nextId = 1; };

  /* 한 화면에 보인 사람들(dets: [{b, h}])을 앞서 본 사람과 잇는다. facing 내가 보는 쪽, half 화각의 반. 돌려주는 값: 네모마다 이어진 사람 */
  Who.prototype.see = function (dets, at, facing, half) {
    var ts = this.tracks = this.tracks.filter(function (t) { return at - t.at < (t.n < 3 ? 1500 : 20000); });
    if (ts.length > 8) { ts.sort(function (a, b) { return b.at - a.at; }); ts.length = 8; }
    var cost = ts.map(function (t) {
      var dt = Math.max(0, (at - t.at) / 1000), p = t.b + t.v * Math.min(dt, 0.6), wide = Math.min(22, 3 + 9 * dt);
      return { miss: Math.abs(norm(facing - p)) < half - wide ? 2.5 : 0, to: dets.map(function (d) {
        var off = Math.abs(norm(d.b - p)) / wide, size = Math.log(d.h / t.h) / (0.12 + 0.25 * Math.min(dt, 2));
        return off > 3 ? Infinity : (off * off + Math.min(6, size * size)) / 2 + Math.log(wide);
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
      t.b = norm(d.b); t.h = d.h; t.at = at; t.n += 1;
      out[pick[i]] = t;
    });
    dets.forEach(function (d, j) {
      if (out[j]) return;
      out[j] = { id: self.nextId++, b: norm(d.b), h: d.h, v: 0, at: at, n: 1, who: null, e: {} };
      self.tracks.push(out[j]);
    });
    return out;
  };

  /* 다른 폰에 알릴 내용: [방향, 키, 본 지 몇 초]. 잠깐 스친 것은 뺀다 */
  Who.prototype.report = function (at) {
    return this.tracks.filter(function (t) { return t.n >= 2; }).map(function (t) { return [Math.round(t.b), Math.round(t.h * 100) / 100, Math.round((at - t.at) / 100) / 10]; });
  };

  /* 이름 붙이기. ids: 나 말고 사람들의 id. looks: {id: {t: report(), at: 받은 때}} */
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
      for (var k = 0; k < ts.length; k++) sum += chosen[k] < 0 ? NONE : misfit(chosen[k], k);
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
    });
  };
  Who.prototype.find = function (id) { return this.tracks.filter(function (t) { return t.who === id; })[0] || null; };
  if (typeof module === "object" && module.exports) module.exports = Who; else root.Who = Who;
})(this);
