/* 좀비 탈출 규칙. 화면·GPS·소리를 모른다. 단위는 미터와 초, 자리는 탈출 지점에서 본 {x 동쪽, y 북쪽}.
   폰마다 자기 좀비를 따로 돌린다. 그래서 내 위치를 남에게 보내지 않아도 된다 */
(function (root) {
  "use strict";
  /* from~to 출발할 수 있는 거리, time 제한 시간, zone 처음 영역, count 좀비 수, each 다음 좀비까지, born 나타나는 거리 */
  var SIZE = {
    small: { name: "짧게", from: 40, to: 80, time: 180, zone: 100, count: 3, each: 16, born: 32 },
    big: { name: "보통", from: 80, to: 150, time: 300, zone: 180, count: 4, each: 25, born: 42 }
  };
  var CATCH = 8, HOLD = 3, HEARTS = 3, OUT = 10, RUN = 2.3, SLOW = 0.7, FAST = 1.05, LAST = 14;

  function Run(size, me, rnd) {
    this.S = SIZE[size] || SIZE.big;
    this.rnd = rnd || Math.random;
    this.t = 0; this.hearts = HEARTS; this.state = "run"; /* run · safe · dead · late */
    this.zombies = []; this.born = 0; this.next = 8;
    this.zone = this.S.zone; this.outside = 0; this.loud = 0; this.ran = 0; this.speed = 0;
    this.trail = [{ t: 0, x: me.x, y: me.y }];
    this.me = { x: me.x, y: me.y };
  }
  var P = Run.prototype;
  function gap(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  P.spawn = function () {
    var me = this.me, i = this.born++, home = Math.atan2(-me.x, -me.y), d = this.S.born;
    /* 셋 중 둘은 가는 길 앞을 막고, 하나는 옆이나 뒤에서 온다 */
    var side = this.rnd() < 0.5 ? -1 : 1, turn = i % 3 !== 2 ? this.rnd() * 0.5 : 1.4 + this.rnd() * 1.6;
    /* 탈출 지점이 코앞이면 그 너머가 아니라 옆에서 나온다 */
    if (i % 3 !== 2 && gap(me, { x: 0, y: 0 }) < d + 8) turn = 1.2 + this.rnd() * 0.6;
    var a = home + side * turn;
    this.zombies.push({ id: i, x: me.x + d * Math.sin(a), y: me.y + d * Math.cos(a), near: 0, stun: 0 });
  };
  /* dt초가 지났다. at은 지금 내 자리, acc는 GPS 오차. 일어난 일을 돌려준다: born · loud · ran · bite · edge · out · safe · dead · late */
  P.step = function (dt, at, acc) {
    var self = this, ev = [], S = this.S, me = this.me;
    if (this.state !== "run") return ev;
    this.t += dt; me.x = at.x; me.y = at.y;
    /* 빠르기는 4초 동안 옮겨 간 거리로 본다. GPS가 한 번 튄 것을 뛴 것으로 치지 않게 */
    this.trail.push({ t: this.t, x: me.x, y: me.y });
    while (this.trail.length > 2 && this.t - this.trail[1].t >= 4) this.trail.shift();
    var o = this.trail[0], span = this.t - o.t;
    this.speed = span >= 3 ? Math.max(0, gap(o, me) - Math.min(4, (acc || 0) * 0.3)) / span : 0;
    /* 화면을 보며 뛰면 위험하다. 뛰면 먼저 알려 주고, 그래도 4초 더 뛰면 하트를 잃는다 */
    if (this.speed > RUN) {
      if (this.loud <= 0) { ev.push("loud"); this.ran = 0; }
      this.loud = 5; this.ran += dt;
      if (this.ran >= 4) { this.ran = 0; this.hearts -= 1; ev.push("ran"); }
    } else this.loud -= dt;

    if (gap(me, { x: 0, y: 0 }) <= Math.max(8, Math.min(12, acc || 0))) { this.state = "safe"; return ev.concat("safe"); }
    if (this.t >= S.time) { this.state = "late"; return ev.concat("late"); }

    /* 영역: 처음 15%는 그대로, 끝나기 15% 전까지 고르게 좁아진다 */
    var k = Math.max(0, Math.min(1, (this.t / S.time - 0.15) / 0.7));
    this.zone = S.zone + (LAST - S.zone) * k;
    if (gap(me, { x: 0, y: 0 }) > this.zone) {
      if (this.outside === 0) ev.push("edge");
      this.outside += dt;
      if (this.outside >= OUT) { this.outside = 0.001; this.hearts -= 1; ev.push("out"); }
    } else this.outside = 0;

    this.next -= dt;
    if (this.next <= 0 && this.born < S.count) { this.spawn(); this.next = S.each; ev.push("born"); }
    var pace = (SLOW + (FAST - SLOW) * Math.min(1, this.t / S.time)) * (this.loud > 0 ? 1.8 : 1);
    this.zombies.forEach(function (z) {
      if (z.stun > 0) { z.stun -= dt; return; }
      var d = gap(z, me), go = Math.min(d, pace * dt);
      if (d > 0.5) { z.x += (me.x - z.x) / d * go; z.y += (me.y - z.y) / d * go; }
      /* 너무 멀어진 좀비는 다시 다가온다(잊히지 않게) */
      if (d > 70) { z.x = me.x + (z.x - me.x) * 70 / d; z.y = me.y + (z.y - me.y) * 70 / d; }
      /* 좀비끼리 겹치지 않게 조금 벌린다 */
      self.zombies.forEach(function (w) { if (w.id < z.id) { var g = gap(z, w); if (g < 5 && g > 0.01) { z.x += (z.x - w.x) / g * 0.6 * dt; z.y += (z.y - w.y) / g * 0.6 * dt; } } });
      if (gap(z, me) <= CATCH) {
        z.near += dt;
        if (z.near >= HOLD) {
          self.hearts -= 1; ev.push("bite");
          /* 한 번 물면 모두 물러나 숨 돌릴 틈을 준다 */
          self.zombies.forEach(function (w) { var g = gap(w, me) || 1, far = Math.max(g, 25); w.x = me.x + (w.x - me.x) / g * far; w.y = me.y + (w.y - me.y) / g * far; w.near = 0; w.stun = 6; });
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
  /* 내가 보는 쪽(face, 북쪽 기준 도)에서 어느 쪽인가 */
  Run.side = function (me, to, face) {
    var a = (Math.atan2(to.x - me.x, to.y - me.y) * 180 / Math.PI - face + 720 + 22.5) % 360;
    return ["앞", "오른쪽 앞", "오른쪽", "오른쪽 뒤", "뒤", "왼쪽 뒤", "왼쪽", "왼쪽 앞"][Math.floor(a / 45)];
  };
  Run.SIZE = SIZE; Run.CATCH = CATCH; Run.HOLD = HOLD; Run.HEARTS = HEARTS; Run.OUT = OUT;
  if (typeof module === "object" && module.exports) module.exports = Run; else root.Run = Run;
})(this);
