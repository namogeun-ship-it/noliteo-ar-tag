/* 좀비 탈출 규칙. 화면·GPS·소리를 모른다. 단위는 미터와 초, 자리는 탈출 지점에서 본 {x 동쪽, y 북쪽}.
   폰마다 자기 좀비를 따로 돌린다. 그래서 내 위치를 남에게 보내지 않아도 된다 */
(function (root) {
  "use strict";
  /* from~to 출발할 수 있는 거리, time 제한 시간, zone·last 처음과 끝 영역, count 좀비 수, each 다음 좀비까지, born 나타나는 거리,
     touch 붙는 거리, hold 붙어 있으면 물리는 시간, reach 도착으로 치는 거리, slow~fast 좀비 빠르기(m/초), run 뛰는 것으로 보는 빠르기, spare 예비 탄, view 레이더 반지름,
     first 첫 좀비까지, doors 찾아야 할 문 수(찾을 때마다 다른 곳으로 옮겨 간다). 영역의 가운데는 늘 {0, 0}이다 */
  var SIZE = {
    /* 실내: GPS 대신 걸음을 세므로 자리가 정확하다. 그래서 모든 거리를 줄였다. 제자리걸음으로도 된다 */
    room: { name: "실내", from: 5, to: 6.5, time: 150, zone: 7.5, last: 5, count: 3, first: 4, each: 18, born: 6, touch: 1.2, hold: 2, reach: 1.2, slow: 0.18, fast: 0.3, run: 1.9, spare: 6, view: 8, doors: 4 },
    small: { name: "짧게", from: 40, to: 80, time: 180, zone: 100, last: 14, count: 3, first: 8, each: 16, born: 32, touch: 8, hold: 3, reach: 8, slow: 0.7, fast: 1.05, run: 2.3, spare: 6, view: 48, doors: 1 },
    big: { name: "보통", from: 80, to: 150, time: 300, zone: 180, last: 14, count: 4, first: 8, each: 25, born: 42, touch: 8, hold: 3, reach: 8, slow: 0.7, fast: 1.05, run: 2.3, spare: 6, view: 48, doors: 1 }
  };
  var HEARTS = 3, OUT = 10;
  /* 총은 총게임과 같다. 탄은 모자라게 준다: 다 쏘아 없애는 게임이 아니라, 길을 트고 걸어가는 게임이다 */
  var MAG = 6, GUNS = { rifle: { dmg: 30, gap: 650 }, pistol: { dmg: 20, gap: 400 }, shotgun: { dmg: 45, gap: 1150 } }, DOWN = 10;

  function Run(size, me, rnd) {
    this.S = SIZE[size] || SIZE.big;
    this.rnd = rnd || Math.random;
    this.t = 0; this.hearts = HEARTS; this.state = "run"; /* run · safe · dead · late */
    this.zombies = []; this.born = 0; this.next = this.S.first;
    this.zone = this.S.zone; this.outside = 0; this.loud = 0; this.ran = 0; this.speed = 0;
    this.trail = [{ t: 0, x: me.x, y: me.y }];
    this.me = { x: me.x, y: me.y };
    this.doors = this.S.doors; this.exit = { x: 0, y: 0 }; if (this.doors > 1) this.move();
    this.ammo = MAG; this.spare = this.S.spare; this.got = 0;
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
  /* again: 쓰러졌다가 다시 오는 좀비. 앞이 아니라 옆이나 뒤에서 온다 */
  P.spawn = function (again) {
    var me = this.me, i = again ? 2 : this.born++, home = Math.atan2(this.exit.x - me.x, this.exit.y - me.y), d = this.S.born;
    /* 셋 중 둘은 가는 길 앞을 막고, 하나는 옆이나 뒤에서 온다 */
    var side = this.rnd() < 0.5 ? -1 : 1, turn = i % 3 !== 2 ? this.rnd() * 0.5 : 1.4 + this.rnd() * 1.6;
    /* 탈출 지점이 코앞이면 그 너머가 아니라 옆에서 나온다 */
    if (i % 3 !== 2 && gap(me, this.exit) < d + this.S.reach) turn = 1.2 + this.rnd() * 0.6;
    var a = home + side * turn;
    var z = again || { id: i };
    z.x = me.x + d * Math.sin(a); z.y = me.y + d * Math.cos(a); z.near = z.stun = z.slow = z.down = 0; z.hp = 100;
    if (!again) this.zombies.push(z);
  };
  /* dt초가 지났다. at은 지금 내 자리, acc는 GPS 오차, pace는 걸음으로 잰 빠르기(없으면 자리로 어림한다). 일어난 일을 돌려준다: born · loud · ran · bite · again · door · edge · out · safe · dead · late */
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
      if (z.down > 0) { z.down -= dt; if (z.down <= 0) { self.spawn(z); ev.push("again"); } return; }
      if (z.stun > 0) { z.stun -= dt; return; }
      var d = gap(z, me), go = Math.min(d, go1 * (z.slow > 0 ? 0.3 : 1) * dt);
      z.slow -= dt;
      if (d > 0.3) { z.x += (me.x - z.x) / d * go; z.y += (me.y - z.y) / d * go; }
      /* 너무 멀어진 좀비는 다시 다가온다(잊히지 않게) */
      var most = S.born * 1.7; if (d > most) { z.x = me.x + (z.x - me.x) * most / d; z.y = me.y + (z.y - me.y) * most / d; }
      /* 좀비끼리 겹치지 않게 조금 벌린다 */
      self.zombies.forEach(function (w) { if (w.id < z.id && !(w.down > 0)) { var g = gap(z, w); if (g < S.touch * 0.6 && g > 0.01) { z.x += (z.x - w.x) / g * go1 * 0.7 * dt; z.y += (z.y - w.y) / g * go1 * 0.7 * dt; } } });
      if (gap(z, me) <= S.touch) {
        z.near += dt;
        if (z.near >= S.hold) {
          self.hearts -= 1; ev.push("bite");
          /* 한 번 물면 모두 물러나 숨 돌릴 틈을 준다 */
          self.zombies.forEach(function (w) { var g = gap(w, me) || 1, far = Math.max(g, S.born * 0.7); w.x = me.x + (w.x - me.x) / g * far; w.y = me.y + (w.y - me.y) / g * far; w.near = 0; w.stun = 6; });
        }
      } else z.near = Math.max(0, z.near - dt * 2);
    });
    if (this.hearts <= 0) { this.hearts = 0; this.state = "dead"; ev.push("dead"); }
    return ev;
  };
  P.left = function () { return Math.max(0, this.S.time - this.t); };
  P.nearest = function () {
    var me = this.me, best = null, d = Infinity;
    this.zombies.forEach(function (z) { var g = gap(z, me); if (g < d && !(z.down > 0)) { d = g; best = z; } });
    return best && { z: best, m: d };
  };
  /* 카메라가 보는 쪽(heading 북쪽 기준, pitch 위가 +)의 한가운데에 걸린 좀비. 여럿이면 가까운 쪽 */
  P.aim = function (heading, pitch) {
    var me = this.me, best = null, bd = this.S.born, deg = 180 / Math.PI;
    this.zombies.forEach(function (z) {
      var d = gap(z, me); if (z.down > 0 || d > bd) return;
      var off = Math.abs(((Math.atan2(z.x - me.x, z.y - me.y) * deg - heading + 540) % 360 + 360) % 360 - 180), m = Math.max(d, 1);
      if (off > Math.atan(0.5 / m) * deg + 1.5 || pitch > Math.atan(0.4 / m) * deg + 2 || pitch < -Math.atan(1.4 / m) * deg - 2) return;
      best = z; bd = d;
    });
    return best;
  };
  /* 한 발. 돌려주는 값: "empty" 탄 없음 · {z, kill} 맞음 · null 빗나감 */
  P.fire = function (gun, heading, pitch) {
    if (this.state !== "run") return null;
    if (this.ammo <= 0) return "empty";
    this.ammo -= 1;
    var z = this.aim(heading, pitch), me = this.me;
    if (!z) return null;
    z.hp -= GUNS[gun].dmg; z.slow = 2.5; z.near = 0;
    var d = gap(z, me) || 1; z.x += (z.x - me.x) / d * this.S.touch * 0.15; z.y += (z.y - me.y) / d * this.S.touch * 0.15; /* 맞으면 움찔 밀린다 */
    if (z.hp > 0) return { z: z, kill: false };
    z.hp = 0; z.down = DOWN; this.got += 1;
    return { z: z, kill: true };
  };
  P.reload = function () { var n = Math.min(MAG - this.ammo, this.spare); this.ammo += n; this.spare -= n; return n; };
  /* 내가 보는 쪽(face, 북쪽 기준 도)에서 어느 쪽인가 */
  Run.side = function (me, to, face) {
    var a = (Math.atan2(to.x - me.x, to.y - me.y) * 180 / Math.PI - face + 720 + 22.5) % 360;
    return ["앞", "오른쪽 앞", "오른쪽", "오른쪽 뒤", "뒤", "왼쪽 뒤", "왼쪽", "왼쪽 앞"][Math.floor(a / 45)];
  };
  Run.SIZE = SIZE; Run.HEARTS = HEARTS; Run.OUT = OUT; Run.GUNS = GUNS; Run.MAG = MAG;
  if (typeof module === "object" && module.exports) module.exports = Run; else root.Run = Run;
})(this);
