/* 위치를 남에게 알릴 모양으로 바꾸고, 두 폰 사이의 거리와 방향을 낸다.
   실제 좌표는 보내지 않는다. 512로 나눈 나머지만 남겨, 가까이 있는 둘 사이는 알 수 있지만 어느 동네인지는 알 수 없다 */
(function (root) {
  "use strict";
  var R = Math.PI / 180, WRAP = 512, EARTH = 6378137;
  function wrap(v) { return Math.round((v % WRAP + WRAP) % WRAP * 100) / 100; }
  var Place = {
    /* [동쪽, 북쪽, 오차(m)] */
    hide: function (lat, lon, acc) { return [wrap(EARTH * lon * R), wrap(EARTH * Math.log(Math.tan(Math.PI / 4 + lat * R / 2))), Math.round(acc)]; },
    /* a에서 본 b. lat은 내 위도(지도 배율을 되돌릴 때만 쓴다). 한국에서는 약 200m 안에서만 맞다 */
    between: function (a, b, lat) {
      var k = Math.cos(lat * R), near = function (d) { return ((d + WRAP * 1.5) % WRAP - WRAP / 2) * k; };
      var x = near(b[0] - a[0]), y = near(b[1] - a[1]);
      return { m: Math.sqrt(x * x + y * y), deg: (Math.atan2(x, y) / R + 360) % 360 };
    },
    ok: function (v) { return Array.isArray(v) && v.length === 3 && v.every(function (n) { return typeof n === "number" && isFinite(n) && n >= 0; }) && v[0] <= WRAP && v[1] <= WRAP; }
  };
  if (typeof module === "object" && module.exports) module.exports = Place; else root.Place = Place;
})(this);
