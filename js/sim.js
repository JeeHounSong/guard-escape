// 게임 규칙과 AI. 방장(host) 한 명만 돌리고 결과를 모두에게 보낸다. 렌더링과 무관해 Node에서 통째로 검증한다.
export const NIGHT = 900;                                  // 00:00 → 06:00 (초)
export const NEED = 5;
// 경비는 언제나 한 명이다. hunt: 사람이 있는 쪽으로 순찰을 트는 간격(초)
export const DIFF = { easy: { sp: .92, see: .8, hunt: 34, name: '쉬움' }, normal: { sp: 1, see: 1, hunt: 17, name: '보통' }, hard: { sp: 1.08, see: 1.3, hunt: 7, name: '악몽' } };
export const ITEM = { transcript: '성적표 원본', camera: '방송 카메라', drawing: '졸업작품 도면', ring: '세공 반지', fuse: '실습용 퓨즈', chart: '간호 차트', usb: '과제 USB', scissors: '재단 가위' };
export const BOTS = ['민수', '지아', '서준', '하린'];
export const EYE = 1.62, EYEC = 1.02;
const WALK = 2.6, RUN = 5.2, CROUCH = 1.3;
const cl = (v, a, b) => v < a ? a : v > b ? b : v, hyp = Math.hypot, ang = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const ZONE = { b: ['GH', 'HQ', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'], ext: [[1, -36], [0, -21], [24, -8], [0, 0], [-34, -30], [38, -24], [-50, -3], [50, 0], [90, 0], [-90, -2], [-92, 22], [-30, 25]] };

export class Sim {
  constructor(geo, probes, o = {}) {
    this.geo = geo; this.pr = probes; this.S = geo.S; let s = (o.seed ?? Math.random() * 1e9) >>> 0; this.seed = s; this.rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    this.dk = o.diff || 'normal'; this.D = DIFF[this.dk]; this.phase = 'pre'; this.t = 0; this.clock = 0; this.events = []; this.evId = 1; this.noises = []; this.pl = []; this.panel = 0; this.free = 0; this.gate = false; this.result = null; this.botMode = 'mix'; this.black = null; this.calm = 0; this.cageOpen = 0;
    this.doors = new Uint8Array(this.S.doors.length); const R = this.rnd, reach = this.reach = geo.flood(1.3, -40), ok = p => { const k = geo.nearest(p[0], p[1], 5); return k >= 0 && reach[k]; };
    this.pick = [...this.S.items].map(i => [R(), i]).sort((a, b) => a[0] - b[0]).slice(0, NEED).map(a => a[1]).map(i => { const sp = i.s.filter(ok), q = sp[R() * sp.length | 0]; return { id: i.id, room: i.room, b: i.b, x: q[0], y: q[1], z: q[2], got: false, seen: false }; });
    this.loot = this.S.loot.filter(ok).map(p => [R(), p]).sort((a, b) => a[0] - b[0]).slice(0, 24).map((a, i) => ({ p: a[1], k: i % 3 === 2 ? 'drink' : 'battery', got: false }));
    this.bush = this.S.trees.filter(t => t[0] === 8); this.rooms = this.S.rooms.map((r, i) => ({ ...r, i, x: (r.r[0] + r.r[2]) / 2, y: (r.r[1] + r.r[3]) / 2 }));
    this.guards = [{ i: 0, x: 13, y: -41, z: 0, yaw: R() * 6.28, st: 'sleep', pts: this.zone(ZONE), path: null, pi: 0, wait: 16, det: {}, look: 0, tgt: -1, lost: 0, last: null, sp: 0, stuck: 0, face: null, line: 0, cry: 0 }];
    const d = this.S.doll; this.doll = { x: d[0], y: d[1], hx: d[0], hy: d[1], yaw: 0, t: 0, cd: 0 };
  }
  zone(z) { const L = []; for (const r of this.rooms) if (z.b.includes(r.b) && r.t !== 'toilet' && r.t !== 'storage' && r.t !== 'server' && r.t !== 'archive') { const n = r.t === 'corr' ? 4 : 1; for (let i = 0; i < n; i++) { const f = n > 1 ? (i + .5) / n : .5, w = r.r[2] - r.r[0], h = r.r[3] - r.r[1], x = w > h ? r.r[0] + w * f : r.x, y = w > h ? r.y : r.r[1] + h * f, k = this.geo.nearest(x, y, 8); if (k >= 0 && this.reach[k]) L.push(this.geo.pos(k)); } } for (const e of z.ext || []) { const k = this.geo.nearest(e[0], e[1], 8); if (k >= 0 && this.reach[k]) L.push(this.geo.pos(k)); } return L; }
  ev(type, x, y, d) { this.events.push({ n: this.evId++, k: type, x: +(x || 0).toFixed(1), y: +(y || 0).toFixed(1), d: d ?? 0 }); if (this.events.length > 24) this.events.shift(); }
  noise(x, y, r, who = -1) { this.noises.push({ x, y, r, who }); }

  // ---- 참가자 ----
  addPlayer(kind, name, pid, slot) {
    const i = slot ?? this.pl.length, s = this.S.spawn[i % 4]; const p = { i, kind, name, pid, x: s[0], y: s[1], z: this.geo.floor(s[0], s[1]), yaw: 0, pitch: 0, crouch: false, run: false, light: kind === 'bot', st: 'free', hide: -1, v: 1, sp: 0, hold: 0, seenT: 0, foot: 0, ai: { mode: i % 2 ? 'search' : 'follow', path: null, pi: 0, wait: 0, tgt: null, dw: 0, re: 0, flee: 0 }, jt: 0, inc: 0 }; this.pl[i] = p; return p;
  }
  human(i, s) { // 원격/로컬 사람의 상태 반영
    const p = this.pl[i]; if (!p) return; if (p.st === 'free' || p.st === 'hide') { if (p.grace > 0) { if (hyp(s.x - p.x, s.y - p.y) > 2) return; } if (isFinite(s.x) && isFinite(s.y)) { const d = hyp(s.x - p.x, s.y - p.y); p.sp = p.sp * .6 + .4 * Math.min(7, d / Math.max(.03, s.dt || .1)); p.x = cl(s.x, -184, 184); p.y = cl(s.y, -98, 78); } }
    p.yaw = +s.yaw || 0; p.pitch = +s.pitch || 0; p.crouch = !!s.crouch; p.run = !!s.run; p.light = !!s.light; p.hold = s.hold | 0; p.air = s.air ? 1 : 0;
  }
  botsN() { return this.pl.filter(p => p.kind === 'bot').length; }
  cmd(i, c) {
    const p = this.pl[i]; if (!p || !c) return; const near = (x, y, r) => hyp(p.x - x, p.y - y) < r;
    if (c.c === 'door') { const d = this.S.doors[c.i]; if (d && p.st === 'free' && near(d.p[0], d.p[1], 3.2)) this.setDoor(c.i, !this.doors[c.i], p.x, p.y, p.crouch ? 3 : 7); }
    else if (c.c === 'take') { const it = this.pick[c.i]; if (it && !it.got && p.st === 'free' && near(it.x, it.y, 3.2)) { it.got = true; it.by = i; this.ev('item', it.x, it.y, c.i); } }
    else if (c.c === 'loot') { const l = this.loot[c.i]; if (l && !l.got && near(l.p[0], l.p[1], 3.2)) { l.got = true; this.ev('loot', l.p[0], l.p[1], i * 100 + c.i); } }
    else if (c.c === 'hide') { const h = this.S.hides[c.i]; if (h && p.st === 'free' && near(h.p[0], h.p[1], 3) && !this.pl.some(q => q.st === 'hide' && q.hide === c.i)) { p.st = 'hide'; p.hide = c.i; this.ev('locker', h.p[0], h.p[1], 1); this.noise(h.p[0], h.p[1], 4, i); for (const g of this.guards) if (g.st === 'chase' && g.tgt === i && this.sees(g, p, 24)) g.saw = c.i; } }
    else if (c.c === 'unhide' && p.st === 'hide') { this.ev('locker', p.x, p.y, 0); this.unhide(p); }
    else if (c.c === 'vault') { this.ev('vault', p.x, p.y, i); this.noise(p.x, p.y, 8, i); }
    else if (c.c === 'noise') { this.noise(p.x, p.y, cl(+c.r || 0, 0, 30), i); this.ev('shout', p.x, p.y, i); }
    else if (c.c === 'bot') { if (['follow', 'search', 'hide', 'mix'].includes(c.m)) { this.botMode = c.m; this.ev('order', p.x, p.y, { follow: 1, search: 2, hide: 3, mix: 4 }[c.m]); for (const b of this.pl) if (b.kind === 'bot') { b.ai.path = null; b.ai.tgt = null; b.ai.dw = 0; } } }
  }
  unhide(p) { const h = this.S.hides[p.hide]; p.st = 'free'; if (h) { p.x = h.p[0] + h.f[0] * .75; p.y = h.p[1] + h.f[1] * .75; p.z = h.p[2]; } p.hide = -1; p.grace = .5; }
  setDoor(i, open, x, y, r) { const d = this.S.doors[i], g = this.geo.doors[i]; const side = d.o === 'h' ? (y > d.p[1] ? 1 : -1) : (x > d.p[0] ? -1 : 1); this.doors[i] = open ? (side > 0 ? 1 : 2) : 0; g.open = this.doors[i]; this.ev('door', d.p[0], d.p[1], open ? 1 : 0); if (r) this.noise(d.p[0], d.p[1], r); }

  // ---- 한 틱 ----
  step(dt) {
    if (this.phase === 'end') return; this.geo.pump(1.5); this.t += dt; for (const p of this.pl) { if (!p) continue; p.z = this.geo.floor(p.x, p.y); if (p.grace > 0) p.grace -= dt; }
    if (this.phase === 'pre') { if (this.pl.some(p => p && p.kind === 'human' && p.y > -42.2 && p.y < 80)) { this.phase = 'play'; this.ev('start', 1, -41); } }
    else {
      this.clock += dt; if (this.clock >= NIGHT) return this.finish('time');
      this.light(dt); this.steps(dt); for (const g of this.guards) this.guard(g, dt); this.noises.length = 0; this.dolls(dt); this.holds(dt); this.flicker(dt);
      const A = this.pl.filter(p => p); if (this.gate) for (const p of A) if (p.st === 'free' && p.y < -46.4) { p.st = 'out'; this.ev('out', p.x, p.y, p.i); }
      const out = A.filter(p => p.st === 'out').length, jail = A.filter(p => p.st === 'jail').length; if (jail === A.length || (jail + out === A.length && !out)) return this.finish('caught'); if (out && jail + out === A.length) { if (jail) { this.leave = (this.leave || 0) + dt; if (this.leave > 1.5) return this.finish('escape'); } else return this.finish('escape'); }
    }
    for (const p of this.pl) if (p && p.kind === 'bot') this.bot(p, dt);
  }
  finish(r) { this.phase = 'end'; this.result = { r, time: this.clock, out: this.pl.filter(p => p && p.st === 'out').map(p => p.i), items: this.pick.filter(i => i.got).length }; this.ev('end', 0, 0, r === 'escape' ? 1 : r === 'time' ? 2 : 3); }
  got() { let n = 0; for (const i of this.pick) if (i.got) n++; return n; }
  flicker(dt) { if (this.black) { if ((this.black.t -= dt) <= 0) this.black = null; } else if (this.rnd() < dt / 75) { const c = Object.keys(this.S.b).filter(b => b !== 'GH'), h = this.pl.filter(p => p.st === 'free'), q = h.length && this.rnd() < .7 ? this.geo.building(h[this.rnd() * h.length | 0].x, h[this.rnd() * h.length | 0].y) : null; this.black = { b: q ? q.b : c[this.rnd() * c.length | 0], t: 14 + this.rnd() * 12 }; const r = this.S.b[this.black.b].rects[0]; this.ev('power', (r[0] + r[2]) / 2, (r[1] + r[3]) / 2); } }
  // 얼마나 잘 보이는가 0..1
  light() { for (const p of this.pl) { const b = this.geo.building(p.x, p.y), k = b ? b.b : 'ext'; let L = this.pr.lum(k, p.x, p.y); if (this.black && this.black.b === k) L *= .06; let v = .14 + .86 * cl((Math.log2(L + .001) + 8) / 7, 0, 1); if (p.light) v = Math.max(v, .85); if (p.crouch) v *= .6; if (p.sp > 3.4) v *= 1.15; p.bush = false; if (!b && p.crouch && !p.light) for (const t of this.bush) if (Math.abs(t[1] - p.x) < 1 && Math.abs(t[2] - p.y) < 1) { v *= .2; p.bush = true; break; } p.v = cl(v, .05, 1); } }
  steps(dt) { for (const p of this.pl) { if (p.st !== 'free' || p.sp < .4) continue; p.foot -= dt * p.sp; if (p.foot < 0) { p.foot = 1.5; this.noise(p.x, p.y, p.sp > 3.6 ? 13 : p.crouch ? 1.4 : 5.2, p.i); } } }
  holds(dt) {
    const [x, y] = this.S.panel, J = this.S.jail; let pn = 0, fr = 0; for (const p of this.pl) if (p.st === 'free') { if (p.hold === 1 && hyp(p.x - x, p.y - y) < 2.4) pn++; if (p.hold === 2 && hyp(p.x - J[0], p.y - J[1] - 2.2) < 2.8) fr++; }
    const full = this.got() >= NEED; if (pn && full && !this.gate) { const a = this.panel; this.panel += dt / 7 * (1 + .35 * (pn - 1)); if (Math.floor(a * 5) !== Math.floor(this.panel * 5)) { this.noise(x, y, 26); this.ev('panel', x, y, Math.floor(this.panel * 5)); } if (this.panel >= 1) { this.gate = true; this.geo.openGate(); this.ev('gate', 0, -42.8); this.noise(0, -42, 70); } } else if (!this.gate) this.panel = Math.max(0, this.panel - dt * .05);
    const jail = this.pl.filter(p => p.st === 'jail'); if (fr && jail.length) { const a = this.free; this.free += dt / 5 * (1 + .3 * (fr - 1)); if (Math.floor(a * 4) !== Math.floor(this.free * 4)) { this.ev('lock', J[0], J[1] + 2.2); this.noise(J[0], J[1], 12); } if (this.free >= 1) { this.free = 0; jail.forEach((p, i) => { p.st = 'free'; p.x = J[0] - 1 + i * 1; p.y = J[1] + 3.3; p.grace = 1.2; p.ai.path = null; }); this.cageOpen = 6; this.ev('free', J[0], J[1] + 2.2, jail.length); this.noise(J[0], J[1], 20); } } else this.free = Math.max(0, this.free - dt * .2); if (this.cageOpen > 0) this.cageOpen -= dt;
  }
  capture(g, p) { const J = this.S.jail, n = this.pl.filter(q => q.st === 'jail').length; if (p.st === 'hide') p.hide = -1; this.ev('caught', p.x, p.y, p.i * 10 + g.i); p.st = 'jail'; p.x = J[0] - 1 + (n % 3); p.y = J[1] - .8 + (n > 2 ? 1.4 : 0); p.jt = 0; p.sp = 0; p.grace = 1.5; p.light = false; g.st = 'gloat'; g.wait = 3.2; g.path = null; g.tgt = -1; g.det = {}; for (const h of this.guards) if (h.tgt === p.i) { h.tgt = -1; if (h !== g) { h.st = 'patrol'; h.path = null; h.wait = 2; } } }

  // ---- 경비 ----
  sees(g, p, R, wide) {
    if (p.st !== 'free') return 0; const dx = p.x - g.x, dy = p.y - g.y, d = hyp(dx, dy); if (d > R) return 0; const a = Math.abs(ang(Math.atan2(dx, dy) - g.yaw - (g.look || 0))); if (a > (wide ? 1.75 : .68) && !(d < 2.2 && !p.crouch) && !(d < 1.1)) return 0;
    return this.geo.los(g.x, g.y, g.z + 1.8, p.x, p.y, p.z + (p.crouch ? .85 : 1.5)) ? d + .01 : 0;
  }
  guard(g, dt) {
    const D = this.D, R = this.rnd, geo = this.geo; g.z = geo.floor(g.x, g.y); g.tm = (g.tm || 0) + dt; let sp = 0;
    // 눈: 0.1초마다
    g.eye = (g.eye || 0) - dt; if (g.eye <= 0 && g.st !== 'sleep' && g.st !== 'gloat') {
      const e = .1 - Math.max(-.1, g.eye); g.eye = .1; for (const p of this.pl) {
        let k = g.det[p.i] || 0; const beam = p.v, R0 = g.st === 'chase' && g.tgt === p.i ? 34 : 5 + 23 * p.v * (p.kind === 'bot' ? .75 : 1), d = this.sees(g, p, Math.max(R0, 15), g.st === 'chase'); let v = beam; if (d && d < 15) { const a = Math.abs(ang(Math.atan2(p.x - g.x, p.y - g.y) - g.yaw - (g.look || 0))); if (a < .3) v = Math.max(v, p.bush ? .3 : .9); }
        const Rm = 5 + 23 * v * (p.kind === 'bot' ? .75 : 1); if (d && d < Math.max(Rm, 2.4)) { const f = 1 - d / (Rm + 3); k += e * D.see * (.35 + 3.2 * f * f + (d < 4 ? 2.5 : 0)) * (p.crouch ? .75 : 1) * (g.st === 'chase' || g.st === 'search' ? 2 : 1); p.seenT = this.t; } else k -= e * .28; k = cl(k, 0, 1.2); g.det[p.i] = k;
        if (k >= 1 && g.st !== 'chase') { g.st = 'chase'; g.tgt = p.i; g.path = null; g.lost = 0; g.last = [p.x, p.y]; g.lead = .55; this.ev('spot', g.x, g.y, g.i * 10 + p.i); g.cry = 0; g.line = 0; } else if (k > .38 && (g.st === 'patrol' || g.st === 'search')) { g.st = 'sus'; g.wait = 1.5; g.face = [p.x, p.y]; this.ev('hmm', g.x, g.y, g.i); }
      }
    }
    // 귀
    if (g.st !== 'chase' && g.st !== 'gloat') { let b = null, bs = 0; for (const n of this.noises) { const d = hyp(n.x - g.x, n.y - g.y), bg = geo.building(g.x, g.y), bn = geo.building(n.x, n.y), m = (bg && bg.b) === (bn && bn.b) ? 1 : 1.7, s = n.r - d * m; if (s > bs) { bs = s; b = n; } } if (b) { const e = Math.max(1, (b.r - bs) * .16); g.path = null; if (g.st !== 'inv') this.ev('hmm', g.x, g.y, g.i); g.st = 'inv'; g.goal = [b.x + (R() - .5) * e * 2, b.y + (R() - .5) * e * 2]; g.react = .5; g.wait = 0; } }
    if (g.st === 'sleep') { if (this.clock > g.wait) { g.st = 'patrol'; g.wait = 0; } return; }
    if (g.st === 'gloat') { g.wait -= dt; if (g.wait < 0) { g.st = 'patrol'; g.path = null; g.wait = .5; } g.sp = 0; return; }
    if (g.st === 'sus') { this.turn(g, g.face[0], g.face[1], dt * 3.5); g.wait -= dt; if (g.wait < 0) { g.st = 'inv'; g.goal = g.face; g.path = null; g.react = 0; } }
    else if (g.st === 'chase') {
      const p = this.pl[g.tgt]; if (!p || (p.st !== 'free' && p.st !== 'hide')) { g.st = 'patrol'; g.path = null; g.tgt = -1; } else {
        const d = hyp(p.x - g.x, p.y - g.y); g.cry -= dt; if (g.cry <= 0) { this.ev('yell', g.x, g.y, g.line % 3); g.line++; g.cry = 2.3 + R() * 1.1; }   // 쫓는 동안 계속 소리친다
        if (g.lead > 0) { g.lead -= dt; this.turn(g, p.x, p.y, dt * 7); g.sp = 0; return; }
        const s = p.st === 'free' && this.sees(g, p, 34, true); if (s) { g.lost = 0; g.last = [p.x, p.y]; g.vel = [p.x - (g.px ?? p.x), p.y - (g.py ?? p.y)]; } else g.lost += dt; g.px = p.x; g.py = p.y; sp = 4.62 * D.sp * (d < 3 ? 1.04 : 1);
        if (p.st === 'free' && d < 1.05 && Math.abs(p.z - g.z) < 1.3 && (s || d < .8)) return this.capture(g, p);
        if (p.st === 'hide') { const h = this.S.hides[p.hide]; if (g.saw === p.hide || g.lost < .8) { g.saw = p.hide; g.last = [h.p[0] + h.f[0] * .8, h.p[1] + h.f[1] * .8]; if (hyp(g.last[0] - g.x, g.last[1] - g.y) < 1.1) return this.capture(g, p); } }
        if (g.lost < 1.1 && p.st === 'free') g.last = [p.x, p.y]; g.re = (g.re || 0) - dt; if (g.re <= 0 || !g.path) { const r = this.find(g, 'chase', g.x, g.y, g.last[0], g.last[1], 40000, 5000); if (r !== undefined) { g.re = .35; g.path = r; g.pi = 0; if (!r) g.lost += 1; } }
        if (g.lost > 3.2 || (g.lost > 1.2 && hyp(g.last[0] - g.x, g.last[1] - g.y) < 1.2)) { g.st = 'search'; g.sn = 3 + (R() * 3 | 0); g.path = null; g.wait = 1.2; g.tgt = -1; g.saw = -1; g.det = {}; this.ev('lost', g.x, g.y, g.i); }
      }
    } else if (g.st === 'inv') {
      if (g.react > 0) { g.react -= dt; this.turn(g, g.goal[0], g.goal[1], dt * 4); g.sp = 0; return; } sp = 2.3 * D.sp; if (!g.path) { const r = this.find(g, 'inv', g.x, g.y, g.goal[0], g.goal[1], 60000); if (r !== undefined) { g.path = r; g.pi = 0; if (!r) g.st = 'patrol'; } } else if (g.pi >= g.path.length) { g.st = 'search'; g.sn = 2 + (R() * 2 | 0); g.wait = 1.8; g.path = null; g.last = [g.x, g.y]; }
    } else if (g.st === 'search') {
      sp = 2.1 * D.sp; if (g.wait > 0) { g.wait -= dt; g.look = Math.sin(g.tm * 2.1) * .9; sp = 0; if (g.lk != null && g.wait < .3) { const p = this.pl.find(q => q.st === 'hide' && q.hide === g.lk); g.lk = null; if (p) return this.capture(g, p); } } else {
        g.look = 0; if (g.path && g.pi >= g.path.length) { g.path = null; g.wait = g.lk != null ? 1.1 : .9 + R() * 1.6; if (g.lk != null) { const h = this.S.hides[g.lk]; g.yaw = Math.atan2(-h.f[0], -h.f[1]); this.ev('rattle', h.p[0], h.p[1], g.lk); } if (--g.sn < 0) { g.st = 'patrol'; g.lk = null; } }
        else if (!g.path && g.job && g.job.k === 'search') { const r = this.poll(g, g.x, g.y); if (r !== undefined) { g.path = r; g.pi = 0; if (!r) { g.lk = null; if (--g.sn < 0) g.st = 'patrol'; } } }
        else if (!g.path) { const hs = this.S.hides.map((h, i) => [hyp(h.p[0] - g.last[0], h.p[1] - g.last[1]), i]).filter(a => a[0] < 9); let q; if (hs.length && R() < .34) { const h = hs[R() * hs.length | 0][1], H = this.S.hides[h]; g.lk = h; q = [H.p[0] + H.f[0] * .8, H.p[1] + H.f[1] * .8]; } else { g.lk = null; const a = R() * 6.28, r = 3 + R() * 9; q = [g.last[0] + Math.cos(a) * r, g.last[1] + Math.sin(a) * r]; } const k = geo.nearest(q[0], q[1], 6); if (k >= 0 && this.reach[k]) { q = g.lk != null ? q : geo.pos(k); const r = this.find(g, 'search', g.x, g.y, q[0], q[1], 30000); if (r !== undefined) { g.path = r; g.pi = 0; if (!r) { g.lk = null; g.sn--; } } } else { g.lk = null; g.sn--; } if (g.sn < 0) { g.st = 'patrol'; g.path = null; g.lk = null; } }
      }
    } else { // 순찰
      sp = 1.35; if (g.wait > 0) { g.wait -= dt; sp = 0; g.look = Math.sin(g.tm * .9) * .8; } else { g.look = Math.sin(g.tm * .55) * .28; if (!g.path && g.job && g.job.k === 'patrol') { sp = 0; const r = this.poll(g, g.x, g.y); if (r !== undefined) { g.path = r; g.pi = 0; if (!r) g.wait = .5; } } else if (!g.path) {
        let q = g.pts[R() * g.pts.length | 0]; const H = this.pl.filter(p => p.st === 'free' || p.st === 'hide'); this.calmT = this.calmT || 0; if (H.length && R() < .6) { const h = H[R() * H.length | 0]; if (this.t - this.calmT > D.hunt) { const near = g.pts.filter(a => { const d = hyp(a[0] - h.x, a[1] - h.y); return d < 42 && d > 6; }); if (near.length) { q = near[R() * near.length | 0]; this.calmT = this.t; } } }
        if (this.gate && g.i < 2 && R() < .5) q = [1 + (R() - .5) * 9, -35]; const r = this.find(g, 'patrol', g.x, g.y, q[0], q[1]); if (r !== undefined) { g.path = r; g.pi = 0; if (!r) g.wait = .5; } } else if (g.pi >= g.path.length) { g.path = null; g.wait = 1.6 + R() * 3.4; } }
    }
    if (g.st === 'chase') g.look = 0; this.follow(g, sp, dt, true);
  }
  // 길찾기: 가까우면 바로 답하고, 멀면 여러 프레임에 나눠 계산한다. undefined: 아직 계산 중, null: 길 없음
  find(o, k, ax, ay, bx, by, max = 160000, quick = 1000) {
    let j = o.job; if (j && (j.k !== k || (k !== 'chase' && hyp(j.a[2] - bx, j.a[3] - by) > 8))) { j.off = true; j = o.job = null; } if (j) return this.poll(o, ax, ay);
    const g = this.geo, c = g.begin(g.ctxA || (g.ctxA = g.ctx()), ax, ay, bx, by, quick); if (!c.done) g.run(c, 1e9); if (c.out || c.exp <= c.max) return c.out; o.job = g.job(ax, ay, bx, by, max, k === 'chase'); o.job.k = k; return undefined;
  }
  poll(o, x, y) { // 기다리는 사이 자리를 옮겼으면 지금 자리에서 길머리까지 이어 붙인다
    const j = o.job, g = this.geo; if (!j || !j.done) return undefined; o.job = null; const P = j.out; if (!P || hyp(x - j.a[0], y - j.a[1]) < .3 || g.lineWalk(x, y, P[0][0], P[0][1])) return P; const a = g.path(x, y, P[0][0], P[0][1], 2500); return a ? a.concat(P.slice(1)) : undefined;
  }
  turn(o, x, y, k) { const a = ang(Math.atan2(x - o.x, y - o.y) - o.yaw); o.yaw = ang(o.yaw + cl(a, -k, k)); return Math.abs(a); }
  // 경로 따라 걷기 (문은 열고 지나간다)
  follow(o, sp, dt, guard) {
    if (!o.path || sp <= 0 || o.pi >= o.path.length) { o.sp = 0; return; } if (o.dw > 0) { o.dw -= dt; o.sp = 0; return; } let left = sp * dt; const ox = o.x, oy = o.y;
    while (left > 0 && o.pi < o.path.length) {
      const [tx, ty] = o.path[o.pi], dx = tx - o.x, dy = ty - o.y, d = hyp(dx, dy); if (d < .05) { o.pi++; continue; } const a = this.turn(o, tx, ty, dt * (sp > 3 ? 11 : 5)); if (a > 1.3 && sp < 3) { left *= .25; } const m = Math.min(d, left), nx = o.x + dx / d * m, ny = o.y + dy / d * m;
      const dl = this.geo.doorHash.get(this.geo.key(nx, ny)); if (dl) for (const c of dl) if (!c.open) { const ex = .5, lx = Math.abs(nx - c.x) - c.hx, ly = Math.abs(ny - c.y) - c.hy; if (lx < (c.hx > c.hy ? .1 : ex) && ly < (c.hx > c.hy ? ex : .1)) { this.setDoor(c.i, true, o.x, o.y, guard ? 0 : 4); (o.shut = o.shut || []).push([c.i, this.t]); o.dw = guard ? (o.st === 'chase' ? .38 : .7) : (sp > 3 ? .12 : .4); o.sp = 0; return; } }
      o.x = nx; o.y = ny; left -= m; if (m === d) o.pi++;
    }
    o.sp = hyp(o.x - ox, o.y - oy) / dt; if (o.shut && o.shut.length) { const [i, t] = o.shut[0], d = this.geo.doors[i]; if (this.t - t > .9 && hyp(o.x - d.x, o.y - d.y) > 1.3) { o.shut.shift(); if (d.open && (guard ? o.st === 'patrol' : sp < 3) && !this.pl.some(p => p.st === 'free' && hyp(p.x - d.x, p.y - d.y) < 1.1) && !this.guards.some(g => g !== o && hyp(g.x - d.x, g.y - d.y) < 1.1)) this.setDoor(i, false, o.x, o.y, 0); } }
  }
  // ---- 재봉실 마네킹: 아무도 안 볼 때만 움직인다 ----
  dolls(dt) {
    const d = this.doll, z = this.geo.floor(d.x, d.y); if (d.cd > 0) { d.cd -= dt; if (d.cd <= 0) { d.x = d.hx; d.y = d.hy; } return; } let n = null, nd = 14, seen = false; for (const p of this.pl) { if (p.st !== 'free') continue; const x = d.x - p.x, y = d.y - p.y, r = hyp(x, y); if (r > 26) continue; const f = Math.abs(ang(Math.atan2(x, y) - p.yaw)) < .95, l = this.geo.los(p.x, p.y, p.z + 1.5, d.x, d.y, z + 1.3); if (l && f && p.kind === 'human') seen = true; if (r < nd) { nd = r; n = p; } }
    d.mv = false; if (!n || seen) return; if (nd < .95) { this.ev('doll', d.x, d.y, n.i); this.noise(d.x, d.y, 55); d.cd = 40; d.x = d.hx + 400; return; } d.re = (d.re || 0) - dt; if (!d.path || d.re < 0) { d.re = .6; d.path = this.geo.path(d.x, d.y, n.x, n.y, 4000); d.pi = 0; } if (!d.path) return; const q = d.path[Math.min(d.pi, d.path.length - 1)], dx = q[0] - d.x, dy = q[1] - d.y, l = hyp(dx, dy); if (l < .2) d.pi++; else { const m = Math.min(l, dt * 2.7); const nx = d.x + dx / l * m, ny = d.y + dy / l * m; const dl = this.geo.doorHash.get(this.geo.key(nx, ny)); if (dl) for (const c of dl) if (!c.open && Math.abs(nx - c.x) < c.hx + .35 && Math.abs(ny - c.y) < c.hy + .35) return; d.x = nx; d.y = ny; d.yaw = Math.atan2(n.x - d.x, n.y - d.y); d.mv = true; }
  }

  // ---- AI 동료 ----
  bot(p, dt) {
    const a = p.ai, geo = this.geo, R = this.rnd; p.hold = 0; if (p.st === 'jail' || p.st === 'out') { p.sp = 0; return; } if (a.vt > 0) { a.vt -= dt; const f = 1 - a.vt / 1.15; p.x = a.v[0]; p.y = -44.05 + 2.6 * f; p.air = 1; p.yaw = 0; if (a.vt <= 0) { p.air = 0; this.noise(p.x, p.y, 7, p.i); } return; }
    const H = this.pl.filter(q => q.kind === 'human'), lead = H.find(q => q.st === 'free' || q.st === 'hide'), go = (x, y, sp, key) => { a.sp = sp; if (a.key !== key || !a.path) { if (a.key !== key) a.path = null; a.key = key; const r = this.find(a, key, p.x, p.y, x, y); if (r === undefined) return false; a.path = r; a.pi = 0; if (!r) { a.wait = 1; a.key = null; return false; } } return a.pi >= a.path.length; };
    const mv = () => { const o = a.o || (a.o = {}); o.x = p.x; o.y = p.y; o.yaw = p.yaw; o.path = a.path; o.pi = a.pi; this.follow(o, p.crouch ? Math.min(CROUCH, a.sp) : a.sp, dt, false); p.x = o.x; p.y = o.y; p.yaw = o.yaw; a.pi = o.pi; p.sp = o.sp; p.run = p.sp > 3.4; };
    if (this.phase === 'pre' || (p.y < -43.1 && !this.gate)) { // 담 밖
      p.crouch = false; if (this.phase === 'pre') { if (lead && hyp(lead.x - p.x, lead.y - p.y) > 3.5) { a.re -= dt; if (a.re <= 0) { a.re = .6; a.path = null; } go(lead.x + (p.i - 1.5) * .9, lead.y - 1.2, hyp(lead.x - p.x, lead.y - p.y) > 9 ? 4.2 : 2.4, 'pre'); mv(); } else { p.sp = 0; if (lead) this.turnP(p, lead.x, lead.y, dt * 2); } return; }
      if (!a.v) a.v = [[-12.9, -11.6, -10.3, -9.0][p.i] + R() * .4]; a.dl = (a.dl ?? .6 + p.i * .9) - dt; if (a.dl > 0) return; if (go(a.v[0], -44.15, 3.6, 'wall')) { a.vt = 1.15; this.ev('vault', p.x, p.y, p.i); a.path = null; } else mv(); return;
    }
    a.th = (a.th || 0) - dt; if (a.th <= 0) { a.th = .3; let gd = 99, gg = null, ch = false; for (const g of this.guards) { const d = hyp(g.x - p.x, g.y - p.y); if (d < gd) { gd = d; gg = g; } if (g.st === 'chase' && g.tgt === p.i) ch = true; } a.gd = gd; a.gg = gg; a.ch = ch; a.sees = gg && gd < 17 && geo.los(p.x, p.y, p.z + 1.5, gg.x, gg.y, gg.z + 1.7); }
    p.light = !(a.gd < 24 || a.ch) && !(lead && lead.crouch && !lead.light);
    if (p.st === 'hide') { p.sp = 0; a.hd -= dt; if (a.gd < 11 && !a.ch) a.hd = Math.max(a.hd, 1.5); if (this.botMode === 'hide' && a.gd < 40) a.hd = Math.max(a.hd, .5); if (a.hd < 0) { this.unhide(p); a.path = null; a.flee = 0; } return; }
    // 도망
    if ((a.ch || (a.sees && a.gd < 12)) && a.flee <= 0) { a.flee = 5; a.path = null; let best = null, bs = -1e9; const g = a.gg; const hs = this.S.hides.map((h, i) => [i, hyp(h.p[0] - p.x, h.p[1] - p.y), h]).filter(q => q[1] < 26 && q[1] > (a.ch ? 7 : 1)); for (const [i, d, h] of hs) { const s = hyp(h.p[0] - g.x, h.p[1] - g.y) - d * .8 + R() * 5 - (this.pl.some(q => q.st === 'hide' && q.hide === i) ? 99 : 0); if (s > bs) { bs = s; best = { x: h.p[0] + h.f[0] * .7, y: h.p[1] + h.f[1] * .7, h: i }; } } if (!best || bs < -2 || (a.ch && R() < .5)) for (let i = 0; i < 8; i++) { const r = this.rooms[R() * this.rooms.length | 0], d = hyp(r.x - p.x, r.y - p.y), k = geo.nearest(r.x, r.y, 8); if (d > 55 || k < 0 || !this.reach[k]) continue; const s = hyp(r.x - g.x, r.y - g.y) - d * .7; if (s > bs) { bs = s; const q = geo.pos(k); best = { x: q[0], y: q[1], h: -1 }; } } a.fl = best; a.fk = 'f' + this.t; }
    if (a.flee > 0 && a.fl) { a.flee -= dt; p.crouch = false; const done = go(a.fl.x, a.fl.y, a.ch || a.gd < 9 ? RUN * .93 : WALK, a.fk); if (done) { if (a.fl.h >= 0 && !a.sees && !this.pl.some(q => q.st === 'hide' && q.hide === a.fl.h)) { p.st = 'hide'; p.hide = a.fl.h; const h = this.S.hides[p.hide]; p.x = h.p[0]; p.y = h.p[1]; a.hd = 7 + R() * 7; this.ev('locker', p.x, p.y, 1); } a.flee = 0; a.path = null; } else { mv(); if (a.flee <= 0 && a.ch) a.flee = 0; } return; }
    const danger = a.gd < 15; p.crouch = danger && !a.ch; const sp = danger ? CROUCH : WALK;
    // 구출
    const jail = this.pl.filter(q => q.st === 'jail'), J = this.S.jail; if (jail.length && this.botMode !== 'hide') { const c = this.pl.filter(q => q.kind === 'bot' && q.st === 'free').sort((u, v) => hyp(u.x - J[0], u.y - J[1]) - hyp(v.x - J[0], v.y - J[1])); if (c[0] === p) { if (go(J[0] + .3, J[1] + 3.1, danger ? CROUCH : 3.4, 'jail')) { p.hold = 2; p.sp = 0; this.turnP(p, J[0], J[1], dt * 5); } else mv(); return; } }
    if (this.gate) { const near = !lead || lead.y < -36 || H.some(q => q.st === 'out') || (a.gw = (a.gw || 0) + dt) > 50; if (go(1 + (p.i - 1.5) * 1.2, near ? -50.5 : -36, near ? 4.6 : 3, near ? 'exit' : 'wait')) { p.sp = 0; } else mv(); return; }
    const full = this.got() >= NEED, mode = this.botMode === 'mix' ? a.mode : this.botMode; if (mode !== 'search') a.tgt = null;
    if (full) { this.fullT = (this.fullT || 0) + dt / Math.max(1, this.botsN()); const op = this.pl.filter(q => q.kind === 'bot' && q.st === 'free')[0] === p, h = this.pl.some(q => q.kind === 'human' && q.hold === 1); if (op && !h && (!lead || this.fullT > 45 || hyp(lead.x - 11, lead.y + 38) < 15)) { if (go(this.S.panel[0] + .3, this.S.panel[1] - .75, sp, 'panel')) { p.hold = 1; p.sp = 0; this.turnP(p, this.S.panel[0], this.S.panel[1], dt * 5); } else mv(); return; } if (mode !== 'follow' || !lead) { if (go(-2 + p.i * 1.4, -34, sp, 'gatew')) p.sp = 0; else mv(); return; } }
    if (mode === 'hide') { if (!a.hs || a.key !== 'hs') { let b = null, bd = 99; this.S.hides.forEach((h, i) => { const d = hyp(h.p[0] - p.x, h.p[1] - p.y); if (d < bd && !this.pl.some(q => q !== p && (q.hide === i || (q.ai.hs === i && q.kind === 'bot')))) { bd = d; b = i; } }); a.hs = b; } if (a.hs != null) { const h = this.S.hides[a.hs]; if (go(h.p[0] + h.f[0] * .7, h.p[1] + h.f[1] * .7, WALK, 'hs')) { p.st = 'hide'; p.hide = a.hs; p.x = h.p[0]; p.y = h.p[1]; a.hd = 6; a.key = null; this.ev('locker', p.x, p.y, 1); } else mv(); } return; }
    if (mode === 'follow' && lead) { const d = hyp(lead.x - p.x, lead.y - p.y); a.re -= dt; if (lead.crouch) p.crouch = true; if (d > 3.2 + p.i * .5 || (a.moving && d > 2.3)) { a.moving = true; if (a.re <= 0) { a.re = .5; a.path = null; } go(lead.x, lead.y, d > 14 ? RUN * .95 : d > 6 ? 3.5 : lead.crouch ? CROUCH : WALK, 'lead'); mv(); } else { a.moving = false; p.sp = 0; a.path = null; this.turnP(p, p.x + Math.sin(lead.yaw + Math.sin(this.t * .3 + p.i) * 1.2), p.y + Math.cos(lead.yaw + Math.sin(this.t * .3 + p.i) * 1.2), dt * 2); } return; }
    // 수색
    if (a.tgt == null || this.pick[a.tgt].got) { a.tgt = null; a.dw = 0; const c = this.pick.map((it, i) => i).filter(i => !this.pick[i].got && !(this.pick[i].seen && H.length) && !this.pl.some(q => q !== p && q.kind === 'bot' && q.ai.tgt === i)); if (c.length) { c.sort((u, v) => hyp(this.pick[u].x - p.x, this.pick[u].y - p.y) - hyp(this.pick[v].x - p.x, this.pick[v].y - p.y)); a.tgt = c[R() < .6 ? 0 : R() * c.length | 0]; a.sr = 0; } }
    if (a.tgt == null) { const it = this.pick.find(i => !i.got); if (it && !lead) { a.tgt = this.pick.indexOf(it); return; } if (lead) { if (hyp(lead.x - p.x, lead.y - p.y) > 5) { a.re -= dt; if (a.re < 0) { a.re = .7; a.path = null; } go(lead.x, lead.y, sp, 'lead'); mv(); } else p.sp = 0; } return; }
    const it = this.pick[a.tgt]; if (a.dw > 0) { a.dw -= dt; p.sp = 0; p.act = 1; if (a.dw <= 0) { p.act = 0; a.path = null; if (a.sr >= 2 + (p.i % 2)) { const by = this.pick.filter(q => q.got && this.pl[q.by] && this.pl[q.by].kind === 'bot').length; if (by < 2 || !H.length || !lead) { it.got = true; it.by = p.i; this.ev('item', it.x, it.y, a.tgt); } else { it.seen = true; this.ev('found', it.x, it.y, a.tgt * 10 + p.i); } a.tgt = null; } } return; }
    const r = this.rooms.find(q => q.n === it.room), last = a.sr >= 1 + (p.i % 2); if (!a.sg) { if (last || !r) a.sg = [it.x, it.y]; else a.sg = [r.r[0] + 1 + R() * (r.r[2] - r.r[0] - 2), r.r[1] + 1 + R() * (r.r[3] - r.r[1] - 2)]; a.path = null; } if (go(a.sg[0], a.sg[1], sp, 's' + a.tgt + a.sr)) { this.turnP(p, a.sg[0], a.sg[1], 9); a.sg = null; a.sr++; a.dw = 4 + R() * 4; } else { mv(); if (a.wait > 0) { a.wait = 0; a.sg = null; a.sr++; } }
  }
  turnP(p, x, y, k) { this.turn(p, x, y, k); }

  // ---- 전송용 요약 ----
  snap() {
    const r = v => Math.round(v * 100) / 100, bits = a => { let s = ''; for (let i = 0; i < a.length; i += 5) { let v = 0; for (let k = 0; k < 5; k++) if (a[i + k]) v |= 1 << k; s += v.toString(32); } return s; };
    return { ph: this.phase, t: r(this.clock), T: r(this.t), sd: this.seed, df: this.dk, it: bits(this.pick.map(i => i.got)) + bits(this.pick.map(i => i.seen)), lo: bits(this.loot.map(l => l.got)), dr: Array.from({ length: Math.ceil(this.doors.length / 3) }, (_, i) => { let v = 0; for (let k = 0; k < 3; k++) v = v * 3 + (this.doors[i * 3 + k] || 0); return v.toString(27); }).join(''), g: this.guards.map(g => [r(g.x), r(g.y), r(g.yaw + (g.look || 0) * .0), 'patrol sleep sus inv chase search gloat'.split(' ').indexOf(g.st), r(g.sp || 0), g.tgt, Math.round(cl(Math.max(0, ...Object.values(g.det)), 0, 1) * 100), r(g.look || 0)]),
      p: this.pl.map(p => [p.kind === 'bot' ? 1 : 0, p.pid || '', p.name, r(p.x), r(p.y), r(p.yaw), 'free hide jail out'.split(' ').indexOf(p.st), p.hide, (p.crouch ? 1 : 0) | (p.light ? 2 : 0) | (p.air ? 4 : 0) | (p.act ? 8 : 0) | (p.hold ? 16 : 0), r(p.sp), p.kind === 'bot' ? 0 : Math.round(Math.max(0, ...this.guards.map(g => g.det[p.i] || 0)) * 100), r(p.v)]), pn: r(this.panel), fr: r(this.free), ga: this.gate ? 1 : 0, co: this.cageOpen > 0 ? 1 : 0, bl: this.black ? [this.black.b, r(this.black.t)] : 0, dl: [r(this.doll.x), r(this.doll.y), r(this.doll.yaw)], bm: this.botMode, rs: this.result, ev: this.events.slice(-9).map(e => [e.n, e.k, e.x, e.y, e.d]) };
  }
  // 방장이 나가면 마지막 요약에서 이어받는다
  static resume(geo, probes, s) {
    const m = new Sim(geo, probes, { seed: s.sd, diff: s.df }), ub = (t, n) => Array.from({ length: n }, (_, i) => parseInt(t[i / 5 | 0] || '0', 32) >> (i % 5) & 1); m.phase = s.ph; m.clock = s.t; m.t = s.T; ub(s.it, NEED).forEach((v, i) => { m.pick[i].got = !!v; }); ub(s.it.slice(1), NEED).forEach((v, i) => { m.pick[i].seen = !!v; }); ub(s.lo, m.loot.length).forEach((v, i) => { m.loot[i].got = !!v; }); Sim.doors(s.dr, m.doors); m.doors.forEach((v, i) => { geo.doors[i].open = v; });
    s.g.forEach((a, i) => { const g = m.guards[i]; if (g) Object.assign(g, { x: a[0], y: a[1], yaw: a[2], st: a[3] === 1 ? 'sleep' : 'patrol' }); }); s.p.forEach((a, i) => { const p = m.addPlayer(a[0] ? 'bot' : 'human', a[2], a[1], i); Object.assign(p, { x: a[3], y: a[4], yaw: a[5], st: ['free', 'hide', 'jail', 'out'][a[6]], hide: a[7] }); p.ai.hd = 5; if (a[4] < -43.1) p.ai.dl = 1; }); m.panel = s.pn; m.gate = !!s.ga; if (m.gate) geo.openGate(); m.botMode = s.bm; m.result = s.rs; m.evId = (s.ev.length ? s.ev[s.ev.length - 1][0] : 0) + 1; m.events = s.ev.map(e => ({ n: e[0], k: e[1], x: e[2], y: e[3], d: e[4] })); return m;
  }
  static doors(t, out) { for (let i = 0; i < t.length; i++) { let v = parseInt(t[i], 27); for (let k = 2; k >= 0; k--) { if (i * 3 + k < out.length) out[i * 3 + k] = v % 3; v = v / 3 | 0; } } return out; }
}
