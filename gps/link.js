/* 폰 두 대를 잇는다. 서버가 없어 공개 MQTT 중계 두 곳으로 함께 보내고, 두 번 온 것은 한 번만 받는다.
   공개 중계라 방 숫자를 알면 누구나 들을 수 있다. 실제 위치처럼 새면 안 되는 것은 보내지 않는다(place.js) */
"use strict";
function randId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function MqttTransport(url, label) {
  this.url = url; this.label = label;
  this.ws = null; this.connected = false; this.topic = null;
  this.onMessage = null; this.onStatus = null;
  this.closed = false; this.retryMs = 1000; this.pingTimer = null; this.buffer = new Uint8Array(0);
}
MqttTransport.prototype.encLen = function (n) {
  var o = [];
  do { var b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 0x80; o.push(b); } while (n > 0);
  return o;
};
MqttTransport.prototype.encStr = function (s) {
  var b = new TextEncoder().encode(s);
  return [b.length >> 8, b.length & 255].concat(Array.prototype.slice.call(b));
};
MqttTransport.prototype.packet = function (type, body) {
  return new Uint8Array([type].concat(this.encLen(body.length), body));
};
MqttTransport.prototype.connect = function (topic) {
  this.topic = topic; this.closed = false;
  this.openSocket();
};
MqttTransport.prototype.openSocket = function () {
  var self = this;
  if (this.closed || this.ws) return;
  var ws;
  try { ws = new WebSocket(this.url, "mqtt"); } catch (e) { this.scheduleRetry(); return; }
  this.ws = ws;
  ws.binaryType = "arraybuffer";
  var opened = false;
  var openTimer = setTimeout(function () { if (!opened) { try { ws.close(); } catch (e) {} } }, 9000);
  ws.onopen = function () {
    self.retryMs = 1000;
    opened = true; clearTimeout(openTimer);
    var vh = self.encStr("MQTT").concat([4, 0x02, 0, 30]);
    var body = vh.concat(self.encStr("artag-" + randId()));
    try { ws.send(self.packet(0x10, body)); } catch (e) {}
  };
  ws.onmessage = function (ev) { self.handleData(new Uint8Array(ev.data)); };
  ws.onerror = function () { try { ws.close(); } catch (e) {} };
  ws.onclose = function () {
    clearTimeout(openTimer);
    if (self.ws === ws) self.ws = null;
    var was = self.connected;
    self.connected = false;
    if (self.pingTimer) { clearInterval(self.pingTimer); self.pingTimer = null; }
    if (was && self.onStatus) self.onStatus();
    self.scheduleRetry();
  };
};
MqttTransport.prototype.scheduleRetry = function () {
  var self = this;
  if (this.closed) return;
  var wait = this.retryMs;
  this.retryMs = Math.min(this.retryMs * 1.7, 10000);
  setTimeout(function () { self.openSocket(); }, wait);
};
MqttTransport.prototype.handleData = function (chunk) {
  var buf = new Uint8Array(this.buffer.length + chunk.length);
  buf.set(this.buffer); buf.set(chunk, this.buffer.length);
  var i = 0;
  while (i < buf.length) {
    var type = buf[i];
    var mul = 1, len = 0, j = i + 1, b;
    var complete = false;
    while (j < buf.length) {
      b = buf[j++];
      len += (b & 127) * mul; mul *= 128;
      if (!(b & 128)) { complete = true; break; }
    }
    if (!complete || j + len > buf.length) break;
    var body = buf.slice(j, j + len);
    this.handlePacket(type, body);
    i = j + len;
  }
  this.buffer = buf.slice(i);
};
MqttTransport.prototype.handlePacket = function (type, body) {
  var kind = type >> 4;
  if (kind === 2) { /* CONNACK */
    if (body.length >= 2 && body[1] === 0) {
      this.connected = true;
      this.retryMs = 1000;
      if (this.topic) this.subscribe(this.topic);
      var self = this;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(function () {
        if (self.ws && self.ws.readyState === 1) {
          try { self.ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
        }
      }, 22000);
      if (this.onStatus) this.onStatus();
    } else if (this.ws) { try { this.ws.close(); } catch (e) {} }
  } else if (kind === 3) { /* PUBLISH */
    if (body.length < 2) return;
    var tl = (body[0] << 8) | body[1];
    var qos = (type >> 1) & 3;
    var off = 2 + tl + (qos > 0 ? 2 : 0);
    if (off > body.length) return;
    var payload = new TextDecoder().decode(body.slice(off));
    if (this.onMessage) this.onMessage(payload);
  }
};
MqttTransport.prototype.subscribe = function (topic) {
  this.topic = topic;
  if (this.connected && this.ws && this.ws.readyState === 1) {
    var body = [0, 1].concat(this.encStr(topic), [0]);
    try { this.ws.send(this.packet(0x82, body)); } catch (e) {}
  }
};
MqttTransport.prototype.publish = function (topic, payload) {
  if (!this.connected || !this.ws || this.ws.readyState !== 1) return false;
  var body = this.encStr(topic).concat(Array.prototype.slice.call(new TextEncoder().encode(payload)));
  try { this.ws.send(this.packet(0x30, body)); return true; } catch (e) { return false; }
};
MqttTransport.prototype.close = function () {
  this.closed = true;
  if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
  if (this.ws) { try { this.ws.close(); } catch (e) {} this.ws = null; }
  this.connected = false;
};

/* room: 주제 이름, onMessage(msg): 상대가 보낸 것 */
function Link(room, onMessage) {
  var self = this, seen = {}, n = 0;
  this.me = randId();
  this.topic = room;
  this.seq = 0;
  this.ways = [new MqttTransport("wss://broker.emqx.io:8084/mqtt", "emqx"), new MqttTransport("wss://broker.hivemq.com:8884/mqtt", "hivemq")];
  this.ways.forEach(function (w) {
    w.onMessage = function (text) {
      var m;
      try { m = JSON.parse(text); } catch (e) { return; }
      if (!m || typeof m.id !== "string" || typeof m.from !== "string" || m.from === self.me || seen[m.id]) return;
      if (++n > 600) { seen = {}; n = 1; }
      seen[m.id] = 1;
      onMessage(m);
    };
    w.connect(room);
  });
}
Link.prototype.send = function (m) {
  this.seq += 1;
  m.id = this.me + ":" + this.seq; m.from = this.me;
  var text = JSON.stringify(m), topic = this.topic;
  this.ways.forEach(function (w) { w.publish(topic, text); });
};
Link.prototype.connected = function () { return this.ways.some(function (w) { return w.connected; }); };
Link.prototype.close = function () { this.ways.forEach(function (w) { w.close(); }); };
/* 화면이 꺼졌다 켜지면 통로가 죽어 있는 일이 많다. 새로 연다 */
Link.prototype.kick = function () { this.ways.forEach(function (w) { w.retryMs = 300; if (w.ws) { try { w.ws.close(); } catch (e) {} } else w.openSocket(); }); };
