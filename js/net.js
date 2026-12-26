// 온라인: 방 presence만 써서 한 명(방장)이 게임을 계산하고 나머지는 받아 그린다. 나가면 다음 사람이 이어받는다.
// claude.ai 안에서는 초대받은 계정끼리만 되므로, 누구나 들어오는 방은 공개판(open.js)에서 한다.
import { PeerT } from './open.js';
export const OPEN_URL = 'https://jeehounsong.github.io/guard-escape/';                                   // 공개판 주소 (claude.ai 안에서 안내할 때 쓴다)
export const inClaude = () => !!(window.claude && window.claude.use);
const plain = o => JSON.parse(JSON.stringify(o));
class RoomT { // claude.ai 방
  constructor(r) { this.r = r; this.dead = false; r.onPeers(() => {}, () => { this.dead = true; }); }
  peers() { return this.r.peers().filter(p => p.kind !== 'agent').map(p => ({ id: String(p.peer), me: !!p.sameTab, d: p.presence || {} })); }
  patch(o) { const q = this.r.presence(plain(o)); if (q && q.catch) q.catch(() => {}); }
  leave() { const q = this.r.leave(); if (q && q.catch) q.catch(() => {}); }
  ok() { return !this.dead && this.r.connected(); }
}
class ChanT { // 같은 브라우저 탭끼리 (시험용)
  constructor(n) { this.id = Math.random().toString(36).slice(2, 10); this.b = new BroadcastChannel('guard-' + n); this.d = {}; this.m = new Map(); this.b.onmessage = e => { const x = e.data; if (x.bye) this.m.delete(x.id); else { if (!this.m.has(x.id)) this.b.postMessage({ id: this.id, d: this.d }); this.m.set(x.id, { d: x.d, t: performance.now() }); } }; this.b.postMessage({ id: this.id, d: this.d }); this.iv = setInterval(() => this.b.postMessage({ id: this.id, d: this.d }), 900); addEventListener('pagehide', () => this.leave()); }
  peers() { const n = performance.now(); for (const [k, v] of this.m) if (n - v.t > 4000) this.m.delete(k); return [{ id: this.id, me: true, d: this.d }, ...[...this.m].map(([id, v]) => ({ id, me: false, d: v.d }))]; } patch(o) { for (const k in o) if (o[k] === null) delete this.d[k]; else this.d[k] = plain(o[k]); this.b.postMessage({ id: this.id, d: this.d }); } leave() { clearInterval(this.iv); this.b.postMessage({ id: this.id, bye: 1 }); this.b.close(); } ok() { return true; }
}
export const roomKey = s => { const t = String(s || '').trim().toLowerCase(); if (/^[a-z0-9][a-z0-9_.-]{0,40}$/.test(t)) return t; let h = 5381; for (const c of t) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return 'r' + h.toString(36); };
export class Net {
  constructor(name) { this.name = name; this.joined = Date.now(); this.hostSince = 0; this.t0 = performance.now(); this.seq = 0; this.cmds = []; this.seen = {}; this.last = null; }
  static async open(room, name, chan) {
    const n = new Net(name); if (!chan && window.claude && window.claude.use) { const r = await window.claude.use('room'); if (!r) throw Error('Claude 링크에서는 같이 하기가 막혀 있어요.' + (OPEN_URL ? ' 누구나 들어올 수 있는 공개판에서 해 주세요: ' + OPEN_URL : ' 혼자 하기는 됩니다.')); n.T = new RoomT(await r.join('g-' + roomKey(room))); } else if (chan) n.T = new ChanT(roomKey(room)); else n.T = await PeerT.open(String(room).trim().toLowerCase().normalize('NFC'), window.GE_BROKERS, window.GE_NET); n.t0 = performance.now(); n.T.patch({ v: 1, n: String(name).slice(0, 12), j: n.joined, h: 0 }); return n;
  }
  peers() { return this.T.peers().filter(p => p.me || p.d.v === 1).map(p => ({ id: p.id, me: p.me, name: String(p.d.n || '손님').slice(0, 12), j: +p.d.j || 0, h: +p.d.h || 0, a: p.d.a === 1, d: p.d })); }
  get id() { const p = this.T.peers().find(p => p.me); return p ? p.id : ''; }
  host() { // 방장: 이미 방장인 사람 중 가장 오래된 사람, 없으면 가장 먼저 들어온 사람
    let P = this.peers(); if (!P.length) return null; const on = P.filter(p => !p.a); if (on.length) P = on; const H = P.filter(p => p.h > 0).sort((a, b) => a.h - b.h || (a.id < b.id ? -1 : 1)); return H[0] || (performance.now() - this.t0 > 1500 ? P.sort((a, b) => a.j - b.j || (a.id < b.id ? -1 : 1))[0] : null);
  }
  claim() { if (!this.hostSince) { this.hostSince = Date.now(); this.T.patch({ h: this.hostSince }); } } yield() { if (this.hostSince) { this.hostSince = 0; this.T.patch({ h: 0, s: null }); } }
  state(u) { this.T.patch({ u }); } cmd(c) { this.cmds.push([++this.seq, c]); if (this.cmds.length > 5) this.cmds.shift(); this.T.patch({ c: this.cmds }); } snap(s) { this.T.patch({ s }); }
  // 방장: 남이 보낸 새 명령만 꺼낸다
  take(p) { const c = p.d.c, o = []; if (!Array.isArray(c)) return o; let l = this.seen[p.id] || 0; for (const e of c) if (Array.isArray(e) && e[0] > l && e[1] && typeof e[1] === 'object') { l = e[0]; o.push(e[1]); } this.seen[p.id] = l; return o; }
  away(a) { if (a !== (this.aw || 0)) { this.aw = a; this.T.patch({ a }); } }   // 탭이 가려져 있음
  leave() { this.T && this.T.leave(); }
  how() { return this.T && this.T.how ? this.T.how() : ''; }
}
