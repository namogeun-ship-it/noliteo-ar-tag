/* 앉았는지 일어섰는지 폰의 위아래 움직임으로 알아챈다.
   가만히 있다가 움직이고 다시 가만해질 때까지, 위아래 가속도를 두 번 쌓아 폰이 얼마나 내려갔거나 올라갔는지 잰다.
   폰을 들고 내리는 동작은 기울기가 크게 바뀌므로 세지 않는다. 확실하지 않으면 아무 말도 하지 않는다(단추로 바꿀 수 있다) */
(function (root) {
  "use strict";
  /* HOLD가 짧으면 천천히 앉을 때 한가운데(가장 빠르지만 가속도는 0인 순간)를 멈춘 것으로 잘못 본다 */
  var CALM = 0.38, HOLD = 0.5, MOVE = 0.23, LONG = 3, TILT = 24;
  function Pose() { this.g = 9.81; this.buf = []; this.quiet = 0; this.moving = false; this.t = null; this.soft = 0; }
  /* t 초, a 위쪽 가속도(중력 포함, 가만히 있으면 약 9.8), lift 카메라가 위를 본 각도. "sit" · "stand" · null */
  Pose.prototype.push = function (t, a, lift) {
    var dt = this.t === null ? 0 : t - this.t; this.t = t;
    if (dt <= 0 || dt > 0.25) { this.buf = []; this.quiet = 0; this.moving = false; return null; } /* 끊겼으면 처음부터 */
    var v = a - this.g; this.soft += (v - this.soft) * Math.min(1, dt * 18); /* 손떨림은 거른다 */
    var still = Math.abs(this.soft) < CALM;
    this.quiet = still ? this.quiet + dt : 0;
    if (!this.moving) {
      if (this.quiet > HOLD) { this.g += v * Math.min(1, dt * 1.5); this.buf = this.buf.slice(-20); } /* 가만할 때 중력 값을 다시 맞춘다 */
      this.buf.push([dt, v, lift]);
      if (!still) { this.moving = true; this.since = 0; }
      return null;
    }
    this.buf.push([dt, v, lift]); this.since += dt;
    if (this.quiet < HOLD) { if (this.since > 12) this.buf = this.buf.slice(-400); return null; }
    /* 다시 가만해졌다. 멈춘 지금은 빠르기가 0이므로, 쌓인 어긋남을 고르게 빼 준다 */
    var b = this.buf, T = 0, i, long = this.since > LONG;
    if (long) { for (i = b.length - 1; i > 0 && T < 2.4; i--) T += b[i][0]; b = b.slice(i); T = 0; }
    /* 위아래로 자꾸 출렁였으면 걸은 것이다. 앉거나 일어서는 것은 한 번에 끝난다 */
    var wave = 0, dir = 0; for (i = 0; i < b.length; i++) { var w = b[i][1] > 0.9 ? 1 : b[i][1] < -0.9 ? -1 : 0; if (w && w !== dir) { if (dir) wave++; dir = w; } }
    if (wave > 6) { this.moving = false; this.buf = []; return null; }
    var vel = [], s = 0, lo = Infinity, hi = -Infinity;
    for (i = 0; i < b.length; i++) { s += b[i][1] * b[i][0]; T += b[i][0]; vel.push(s); lo = Math.min(lo, b[i][2]); hi = Math.max(hi, b[i][2]); }
    var run = 0, far = 0; for (i = 0; i < b.length; i++) { run += b[i][0]; far += (vel[i] - s * run / T) * b[i][0]; }
    this.moving = false; this.buf = []; this.far = far;
    if (Math.abs(b[b.length - 1][2] - b[0][2]) > TILT || hi - lo > TILT * 1.8) return null;
    /* 걷다가 바로 앉은 것처럼 길게 움직인 뒤에는 덜 정확하므로 더 크게 움직였을 때만 믿는다 */
    var need = long ? MOVE * 1.6 : MOVE;
    return far < -need ? "sit" : far > need ? "stand" : null;
  };
  if (typeof module === "object" && module.exports) module.exports = Pose; else root.Pose = Pose;
})(this);
