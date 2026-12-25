/* 좀비 탈출 규칙. 화면·GPS·소리를 모른다. 단위는 미터와 초, 자리는 탈출 지점에서 본 {x 동쪽, y 북쪽}.
   폰마다 자기 좀비를 따로 돌린다. 그래서 내 위치를 남에게 보내지 않아도 된다 */
(function (root) {
  "use strict";
  /* from~to 출발할 수 있는 거리, time 제한 시간, zone·last 처음과 끝 영역, count 좀비 수, each 다음 좀비까지, born 나타나는 거리,
     touch 붙는 거리, hold 붙어 있으면 물리는 시간, reach 도착으로 치는 거리, slow~fast 좀비 빠르기(m/초), run 뛰는 것으로 보는 빠르기, view 레이더 반지름,
     first 첫 좀비까지, doors 찾아야 할 문 수(찾을 때마다 다른 곳으로 옮겨 간다). 영역의 가운데는 늘 {0, 0}이다 */
  var SIZE = {
    /* 실내: GPS 대신 걸음을 세므로 자리가 정확하다. 그래서 모든 거리를 줄였다. 제자리걸음으로도 된다 */
    room: { name: "실내", from: 5, to: 6.5, time: 150, zone: 7.5, last: 5, count: 3, first: 4, each: 14, born: 6, touch: 1.2, hold: 2, reach: 1.2, slow: 0.18, fast: 0.28, run: 1.9, view: 8, doors: 5 },
    small: { name: "짧게", from: 40, to: 80, time: 180, zone: 100, last: 14, count: 3, first: 8, each: 16, born: 32, touch: 8, hold: 3, reach: 8, slow: 0.7, fast: 1.05, run: 2.3, view: 48, doors: 1 },
    big: { name: "보통", from: 80, to: 150, time: 300, zone: 180, last: 14, count: 4, first: 8, each: 25, born: 42, touch: 8, hold: 3, reach: 8, slow: 0.7, fast: 1.05, run: 2.3, view: 48, doors: 1 }
  };
  var HEARTS = 3, OUT = 10;
  /* 도망치는 게임이다. 총은 좀비를 없애지 못하고 잠깐 비틀거리게만 한다. 탄은 한 판에 6발뿐이다 */
  var MAG = 6, STUN = 3.5, GAP = 450;
  /* 좀비는 가끔 소리를 지르며 짧게 달려든다 */
  var RUSH = 2.5, FASTER = 1.9;

  function Run(size, me, rnd) {
    this.S = SIZE[size] || SIZE.big;
    this.rnd = rnd || Math.random;
    this.t = 0; this.hearts = HEARTS; this.state = "run"; /* run · safe · dead · late */
    this.zombies = []; this.born = 0; this.next = this.S.first;
    this.zone = this.S.zone; this.outside = 0; this.loud = 0; this.ran = 0; this.speed = 0;
    this.trail = [{ t: 0, x: me.x, y: me.y }];
    this.me = { x: me.x, y: me.y };
    this.doors = this.S.doors; this.exit = { x: 0, y: 0 }; if (this.doors > 1) this.move();
    this.ammo = MAG; this.got = 0;
  }
  var P = Run.prototype;
  function gap(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /* 문을 지금 자리에서 멀고 영역 안인 곳으로 옮긴다 */
  P.move = function () {
    var best = null, far = -1;
    for (var i = 0; i < 6; i++) {
      var a = this.rnd() * Math.PI * 2, r = (this.zone - 1.5) * Math.sqrt(0.3 + 0.7 * this.rnd()), p = { x: r * Math.sin(a), y: r * Math.cos(a) }, d = gap(p, this.me);
      if (d > far) { far = d; best = p; }
    }
    this.exit = best;
  };
  P.spawn = function () {
    var me = this.me, i = this.born++, home = Math.atan2(this.exit.x - me.x, this.exit.y - me.y), d = this.S.born;
    /* 셋 중 둘은 가는 길 앞을 막고, 하나는 옆이나 뒤에서 온다 */
    var side = this.rnd() < 0.5 ? -1 : 1, turn = i % 3 !== 2 ? this.rnd() * 0.5 : 1.4 + this.rnd() * 1.6;
    /* 탈출 지점이 코앞이면 그 너머가 아니라 옆에서 나온다 */
    if (i % 3 !== 2 && gap(me, this.exit) < d + this.S.reach) turn = 1.2 + this.rnd() * 0.6;
    var a = home + side * turn;
    this.zombies.push({ id: i, x: me.x + d * Math.sin(a), y: me.y + d * Math.cos(a), near: 0, stun: 0, rush: 0, wait: 5 + this.rnd() * 6 });
  };
  /* dt초가 지났다. at은 지금 내 자리, acc는 GPS 오차, pace는 걸음으로 잰 빠르기(없으면 자리로 어림한다). 일어난 일을 돌려준다: born · loud · ran · bite · rush · door · edge · out · safe · dead · late */
  P.step = function (dt, at, acc, pace) {
    var self = this, ev = [], S = this.S, me = this.me;
    if (this.state !== "run") return ev;
    this.t += dt; me.x = at.x; me.y = at.y;
    /* 빠르기는 4초 동안 옮겨 간 거리로 본다. GPS가 한 번 튄 것을 뛴 것으로 치지 않게 */
    this.trail.push({ t: this.t, x: me.x, y: me.y });
    while (this.trail.length > 2 && this.t - this.trail[1].t >= 4) this.trail.shift();
    var o = this.trail[0], span = this.t - o.t;
    this.speed = span >= 3 ? Math.max(0, gap(o, me) - Math.min(4, (acc || 0) * 0.3)) / span : 0;
    if (typeof pace === "number") this.speed = pace;
    /* 화면을 보며 뛰면 위험하다. 뛰면 먼저 알려 주고, 그래도 4초 더 뛰면 하트를 잃는다 */
    if (this.speed > S.run) {
      if (this.loud <= 0) { ev.push("loud"); this.ran = 0; }
      this.loud = 5; this.ran += dt;
      if (this.ran >= 4) { this.ran = 0; this.hearts -= 1; ev.push("ran"); }
    } else this.loud -= dt;

    if (gap(me, this.exit) <= Math.max(S.reach, Math.min(S.reach * 1.5, acc || 0))) {
      this.doors -= 1;
      if (this.doors <= 0) { this.state = "safe"; return ev.concat("safe"); }
      this.move(); ev.push("door");
    }
    if (this.t >= S.time) { this.state = "late"; return ev.concat("late"); }

    /* 영역: 처음 15%는 그대로, 끝나기 15% 전까지 고르게 좁아진다 */
    var k = Math.max(0, Math.min(1, (this.t / S.time - 0.15) / 0.7));
    this.zone = S.zone + (S.last - S.zone) * k;
    if (gap(me, { x: 0, y: 0 }) > this.zone) {
      if (this.outside === 0) ev.push("edge");
      this.outside += dt;
      if (this.outside >= OUT) { this.outside = 0.001; this.hearts -= 1; ev.push("out"); }
    } else this.outside = 0;

    this.next -= dt;
    if (this.next <= 0 && this.born < S.count) { this.spawn(); this.next = S.each; ev.push("born"); }
    var go1 = (S.slow + (S.fast - S.slow) * Math.min(1, this.t / S.time)) * (this.loud > 0 ? 1.8 : 1);
    this.zombies.forEach(function (z) {
      if (z.stun > 0) { z.stun -= dt; return; }
      var d = gap(z, me), go;
      if (z.rush > 0) z.rush -= dt;
      else if ((z.wait -= dt) <= 0) { z.wait = 8 + self.rnd() * 7; if (d > S.touch * 1.6 && d < S.born) { z.rush = RUSH; ev.push("rush"); self.rusher = z; } }
      go = Math.min(d, go1 * (z.rush > 0 ? FASTER : 1) * dt);
      if (d > 0.3) { z.x += (me.x - z.x) / d * go; z.y += (me.y - z.y) / d * go; }
      /* 너무 멀어진 좀비는 다시 다가온다(잊히지 않게) */
      var most = S.born * 1.7; if (d > most) { z.x = me.x + (z.x - me.x) * most / d; z.y = me.y + (z.y - me.y) * most / d; }
      /* 좀비끼리 겹치지 않게 조금 벌린다 */
      self.zombies.forEach(function (w) { if (w.id < z.id) { var g = gap(z, w); if (g < S.touch * 0.6 && g > 0.01) { z.x += (z.x - w.x) / g * go1 * 0.7 * dt; z.y += (z.y - w.y) / g * go1 * 0.7 * dt; } } });
      if (gap(z, me) <= S.touch) {
        z.near += dt;
        if (z.near >= S.hold) {
          self.hearts -= 1; ev.push("bite");
          /* 한 번 물면 모두 물러나 숨 돌릴 틈을 준다 */
          self.zombies.forEach(function (w) { var g = gap(w, me) || 1, far = Math.max(g, S.born * 0.7); w.x = me.x + (w.x - me.x) / g * far; w.y = me.y + (w.y - me.y) / g * far; w.near = 0; w.rush = 0; w.stun = 6; });
        }
      } else z.near = Math.max(0, z.near - dt * 2);
    });
    if (this.hearts <= 0) { this.hearts = 0; this.state = "dead"; ev.push("dead"); }
    return ev;
  };
  P.left = function () { return Math.max(0, this.S.time - this.t); };
  P.nearest = function () {
    var me = this.me, best = null, d = Infinity;
    this.zombies.forEach(function (z) { var g = gap(z, me); if (g < d) { d = g; best = z; } });
    return best && { z: best, m: d };
  };
  /* 실내에서 좀비를 방 안 바닥에만 세운다. floor: {eye 폰 높이, walls: [{a 방향, d 바닥 끝까지}]}
     판은 15m인데 방은 2~3m라, 그대로 그리면 벽 너머 바닥에 서서 떠 보인다. 가장 먼 곳을 바닥 끝에 맞추고 그 안에서 다가오게 줄인다 */
  Run.edge = function (floor, a) {
    var best = 6;
    floor.walls.forEach(function (w) { var c = Math.cos((w.a - a) * Math.PI / 180); if (c > 0.2 || floor.walls.length === 1) best = Math.min(best, w.d / Math.max(c, 0.75)); });
    return Math.max(1.3, best - 0.3);
  };
  P.shown = function (z, floor) {
    var x = z.x - this.me.x, y = z.y - this.me.y, d = Math.hypot(x, y), a = Math.atan2(x, y) * 180 / Math.PI;
    if (!floor) return { m: d, a: a };
    var S = this.S, end = Run.edge(floor, a), near = Math.min(1, end * 0.6);
    return { a: a, m: d <= S.touch ? near * d / S.touch : near + (end - near) * Math.min(1, (d - S.touch) / (S.born - S.touch)) };
  };
  /* 카메라가 보는 쪽(heading 북쪽 기준, pitch 위가 +)의 한가운데에 걸린 좀비. 여럿이면 가까운 쪽. 보이는 자리로 판정한다 */
  P.aim = function (heading, pitch, floor) {
    var self = this, me = this.me, best = null, bd = this.S.born, deg = 180 / Math.PI, eye = floor ? floor.eye : 1.4;
    this.zombies.forEach(function (z) {
      var d = gap(z, me); if (d > bd) return;
      var p = self.shown(z, floor), m = Math.max(p.m, 0.6), off = Math.abs(((p.a - heading + 540) % 360 + 360) % 360 - 180);
      if (off > Math.atan(0.4 / m) * deg + 1.5 || pitch > Math.atan((1.8 - eye) / m) * deg + 2 || pitch < -Math.atan(eye / m) * deg - 2) return;
      best = z; bd = d;
    });
    return best;
  };
  /* 한 발. 돌려주는 값: "empty" 탄 없음 · 맞은 좀비 · null 빗나감 */
  P.fire = function (heading, pitch, floor) {
    if (this.state !== "run") return null;
    if (this.ammo <= 0) return "empty";
    this.ammo -= 1;
    var z = this.aim(heading, pitch, floor), me = this.me;
    if (!z) return null;
    var d = gap(z, me) || 1, push = this.S.touch * 0.5;
    z.stun = STUN; z.near = 0; z.rush = 0; z.x += (z.x - me.x) / d * push; z.y += (z.y - me.y) / d * push; this.got += 1;
    return z;
  };
  /* 내가 보는 쪽(face, 북쪽 기준 도)에서 어느 쪽인가 */
  Run.side = function (me, to, face) {
    var a = (Math.atan2(to.x - me.x, to.y - me.y) * 180 / Math.PI - face + 720 + 22.5) % 360;
    return ["앞", "오른쪽 앞", "오른쪽", "오른쪽 뒤", "뒤", "왼쪽 뒤", "왼쪽", "왼쪽 앞"][Math.floor(a / 45)];
  };
  Run.SIZE = SIZE; Run.HEARTS = HEARTS; Run.OUT = OUT; Run.MAG = MAG; Run.GAP = GAP;
  if (typeof module === "object" && module.exports) module.exports = Run; else root.Run = Run;
})(this);
