// 공개판 온라인: 계정 없이 방 이름만으로 만난다.
// 공개 MQTT 중계 서버로 서로를 찾은 뒤 브라우저끼리 직접(WebRTC) 연결한다. 직접 연결이 막힌 통신망이면 중계 서버로 계속 주고받는다.
// 중계 서버를 지나는 내용은 방 이름으로 만든 열쇠로 암호화한다. 한 서버가 멈춰도 되게 여러 곳에 함께 붙는다.
export const BROKERS = ['wss://mqtt.eclipseprojects.io:443/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
const te = new TextEncoder(), td = new TextDecoder(), str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; }, now = () => performance.now();
// ---- MQTT 3.1.1 중 필요한 것만 ----
class Broker {
  constructor(url, topic, on) { this.url = url; this.topic = topic; this.on = on; this.up = false; this.wait = 1000; this.end = false; this.open(); }
  open() {
    if (this.end) return; let w; try { w = this.w = new WebSocket(this.url, 'mqtt'); } catch { return this.again(); } w.binaryType = 'arraybuffer'; let buf = new Uint8Array(0); const kill = setTimeout(() => { if (!this.up) w.close(); }, 8000);
    w.onopen = () => this.raw(0x10, [...str('MQTT'), 4, 2, 0, 40, ...str('ge' + Math.random().toString(36).slice(2, 14))]);
    w.onmessage = e => { const n = new Uint8Array(e.data), b = new Uint8Array(buf.length + n.length); b.set(buf); b.set(n, buf.length); buf = b; for (;;) { if (buf.length < 2) return; let l = 0, m = 1, i = 1, c; do { if (i >= buf.length) return; c = buf[i++]; l += (c & 127) * m; m *= 128; } while (c & 128 && i < 5); if (l > 65536) return w.close(); if (buf.length < i + l) return; const t = buf[0] >> 4, p = buf.slice(i, i + l); buf = buf.slice(i + l);
      if (t === 2) { if (p[1]) return w.close(); this.raw(0x82, [0, 1, ...str(this.topic + '/#'), 0]); } else if (t === 9) { clearTimeout(kill); this.up = true; this.wait = 1000; this.ping = setInterval(() => this.raw(0xc0, []), 25000); this.onup && this.onup(); } else if (t === 3) { const k = p[0] << 8 | p[1]; this.on(p.slice(2 + k)); } } };
    w.onclose = () => { clearTimeout(kill); clearInterval(this.ping); this.up = false; this.again(); }; w.onerror = () => {};
  }
  again() { if (this.end) return; setTimeout(() => this.open(), this.wait); this.wait = Math.min(20000, this.wait * 2); }
  raw(h, body) { const w = this.w; if (!w || w.readyState !== 1) return; const l = []; let n = body.length; do { let c = n & 127; n >>= 7; if (n) c |= 128; l.push(c); } while (n); const o = new Uint8Array(1 + l.length + body.length); o[0] = h; o.set(l, 1); o.set(body, 1 + l.length); try { w.send(o); } catch {} }
  pub(b) { if (!this.up) return; const t = str(this.topic + '/m'), o = new Uint8Array(t.length + b.length); o.set(t); o.set(b, t.length); this.raw(0x30, o); }
  close() { this.end = true; clearInterval(this.ping); try { this.w && this.w.close(); } catch {} }
}
export class PeerT {
  constructor() { this.id = Math.random().toString(36).slice(2, 12).padEnd(10, '0'); this.d = {}; this.m = new Map(); this.n = 0; this.pn = 0; this.seen = new Map(); this.dirty = true; this.last = 0; this.relayT = 0; this.hiT = 0; }
  static async open(room, brokers = BROKERS, opt = {}) {
    const t = new PeerT(); t.opt = opt; const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('guard-escape/topic/' + room))), k = await crypto.subtle.digest('SHA-256', te.encode('guard-escape/key/' + room)); t.key = await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const topic = 'gescape1/' + [...h.slice(0, 10)].map(x => x.toString(16).padStart(2, '0')).join('');
    await new Promise((ok, no) => { const lim = setTimeout(() => { if (!t.B.some(b => b.up)) { t.leave(); no(Error('온라인 서버에 연결하지 못했어요. 인터넷이나 와이파이를 확인하고 다시 해 보세요. (학교·회사 통신망은 막혀 있을 수 있어요)')); } }, 12000); t.B = brokers.map(u => { const b = new Broker(u, topic, x => t.recv(x)); b.onup = () => { clearTimeout(lim); t.hiT = 0; ok(); }; return b; }); });
    t.iv = setInterval(() => t.tick(), 50); t.bye = () => t.leave(); addEventListener('pagehide', t.bye); return t;
  }
  // ---- 중계 서버로 보내고 받기 ----
  async cast(k, to, d) { const o = { i: this.id, n: ++this.n, k, to, d }, iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, te.encode(JSON.stringify(o)))), b = new Uint8Array(12 + c.length); b.set(iv); b.set(c, 12); for (const x of this.B) x.pub(b); }
  async recv(b) {
    if (b.length < 30 || b.length > 24000 || this.gone) return; let o; try { o = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.key, b.slice(12)))); } catch { return; }
    if (!o || typeof o.i !== 'string' || o.i.length > 16 || o.i === this.id || (o.to && o.to !== this.id)) return; const S = this.seen.get(o.i) || this.seen.set(o.i, new Set()).get(o.i); if (S.has(o.n)) return; S.add(o.n); if (S.size > 400) S.delete(S.values().next().value);     // 여러 서버로 같은 것이 온다
    if (o.k === 'bye') return this.drop(o.i); let p = this.m.get(o.i); if (!p) { if (this.m.size > 7) return; p = { id: o.i, d: {}, t: now(), n: 0, ice: [], tries: 0 }; this.m.set(o.i, p); this.hiT = 0; if (this.id < o.i) this.call(p); }
    p.t = now(); if (o.k === 'hi') this.take(p, o.d); else if (o.k === 'sdp') this.sdp(p, o.d); else if (o.k === 'ice') { if (p.pc && p.pc.remoteDescription) p.pc.addIceCandidate(o.d).catch(() => {}); else p.ice.push(o.d); }
  }
  take(p, x) { if (!x || !(x.n > p.n) || typeof x.d !== 'object' || !x.d) return; p.n = x.n; p.d = x.d; p.t = now(); }
  // ---- 브라우저끼리 직접 연결 ----
  make(p) {
    if (p.pc) try { p.pc.close(); } catch {} p.up = false; p.dc = null; if (this.opt.relayOnly || typeof RTCPeerConnection === 'undefined') return null; const c = p.pc = new RTCPeerConnection({ iceServers: ICE }); c.onicecandidate = e => { if (e.candidate) this.cast('ice', p.id, e.candidate.toJSON()); };
    c.onconnectionstatechange = () => { if (p.pc === c && (c.connectionState === 'failed' || c.connectionState === 'closed')) { p.up = false; if (this.id < p.id && p.tries < 4) setTimeout(() => { if (this.m.has(p.id) && !p.up && !this.gone) this.call(p); }, 4000); } }; return c;
  }
  wire(p, c) { p.dc = c; c.onopen = () => { p.up = true; this.dirty = true; }; c.onclose = () => { if (p.dc === c) p.up = false; }; c.onmessage = e => { if (typeof e.data !== 'string' || e.data.length > 16000) return; try { this.take(p, JSON.parse(e.data)); p.t = now(); } catch {} }; }
  async call(p) { p.tries++; const c = this.make(p); if (!c) return; this.wire(p, c.createDataChannel('s', { ordered: false, maxRetransmits: 0 })); try { await c.setLocalDescription(await c.createOffer()); this.cast('sdp', p.id, { type: 'offer', sdp: c.localDescription.sdp }); } catch {} }
  async sdp(p, d) {
    if (!d || typeof d.sdp !== 'string') return; try { let c = p.pc; if (d.type === 'offer') { p.ice.length = 0; c = this.make(p); if (!c) return; c.ondatachannel = e => this.wire(p, e.channel); await c.setRemoteDescription({ type: 'offer', sdp: d.sdp }); await c.setLocalDescription(await c.createAnswer()); this.cast('sdp', p.id, { type: 'answer', sdp: c.localDescription.sdp }); } else if (c && c.signalingState === 'have-local-offer') await c.setRemoteDescription({ type: 'answer', sdp: d.sdp }); for (const x of p.ice.splice(0)) c.addIceCandidate(x).catch(() => {}); } catch {}
  }
  // ---- 주기적으로 보내기: 언제나 전체 상태라 몇 개 빠져도 괜찮다 ----
  tick() {
    const t = now(); for (const [k, p] of this.m) if (t - p.t > 8000) this.drop(k); const P = [...this.m.values()]; let relay = false;
    if (this.dirty || t - this.last > 500) { const s = JSON.stringify({ n: ++this.pn, d: this.d }); for (const p of P) if (p.up && p.dc && p.dc.readyState === 'open') { if (p.dc.bufferedAmount < 60000) try { p.dc.send(s); } catch {} } this.last = t; if (this.dirty) this.stale = true; this.dirty = false; }
    for (const p of P) if (!p.up) relay = true; if (t - this.hiT > (relay && this.stale ? 160 : 2000)) { this.hiT = t; this.stale = false; this.cast('hi', 0, { n: ++this.pn, d: this.d }); }
  }
  drop(k) { const p = this.m.get(k); if (!p) return; this.m.delete(k); if (p.pc) try { p.pc.close(); } catch {} }
  // ---- 방 (net.js가 쓰는 모양) ----
  peers() { return [{ id: this.id, me: true, d: this.d }, ...[...this.m.values()].map(p => ({ id: p.id, me: false, d: p.d }))]; }
  patch(o) { for (const k in o) if (o[k] === null) delete this.d[k]; else this.d[k] = JSON.parse(JSON.stringify(o[k])); this.dirty = true; }
  how() { const P = [...this.m.values()]; return P.length ? P.map(p => p.up ? '직접' : '중계').join() : ''; }
  ok() { return this.B.some(b => b.up) || [...this.m.values()].some(p => p.up); }
  leave() { if (this.gone) return; clearInterval(this.iv); removeEventListener('pagehide', this.bye); this.cast && this.key && this.cast('bye', 0, 0).catch(() => {}); this.gone = true; for (const k of [...this.m.keys()]) this.drop(k); setTimeout(() => this.B && this.B.forEach(b => b.close()), 400); }
}
