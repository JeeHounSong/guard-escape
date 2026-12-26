// 게임 공간: 바닥 높이, 충돌, 시야, 길찾기. 렌더링과 무관한 순수 계산이라 Node에서도 그대로 검증한다.
// 좌표계: x=동, y=북, z=위 (미터, z=0은 정문 앞길)
export const CELL = 0.4;
const HASH = 2;                     // 충돌 격자 한 칸
const NX0 = -186, NY0 = -98, NW = 942, NH = 432;
const RAD = 0.26;                   // AI 반지름
const DIR = [1, -1, NW, -NW, NW + 1, NW - 1, -NW + 1, -NW - 1], HW = 1.2;    // HW: 목적지 쪽을 먼저 살피는 정도 (클수록 빠르고 길이 조금 돌아간다)

export class Geo {
  constructor(scene, heightRG, hw, hh) {
    this.S = scene;
    const [gx0, gy0, gx1, gy1, st, nx, ny] = scene.ground;
    Object.assign(this, { gx0, gy0, gx1, gy1, st, nx, ny });
    this.H = new Float32Array(nx * ny);           // 남→북 순서로 뒤집어 저장
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = ((ny - 1 - j) * hw + i) * 4;
      this.H[j * nx + i] = (heightRG[k] * 256 + heightRG[k + 1]) / 65535 * 60 - 30;
    }
    this.rects = [];
    for (const k in scene.b) for (const r of scene.b[k].rects) this.rects.push({ b: k, x0: r[0], y0: r[1], x1: r[2], y1: r[3], z: scene.b[k].z });
    const [jx, jy, jz] = scene.jail; if (!scene.cage) { scene.cage = 1; for (const [x, y, hx, hy] of [[-2.2, 0, .06, 2.2], [2.2, 0, .06, 2.2], [0, -2.2, 2.2, .06], [0, 2.2, 2.2, .06]]) scene.cols.push([jx + x, jy + y, hx, hy, 0, jz, jz + 2.6, 'v']); }
    this.cols = scene.cols.map((c, i) => ({ i, x: c[0], y: c[1], hx: c[2], hy: c[3], c: Math.cos(c[4]), s: Math.sin(c[4]), z0: c[5], z1: c[6], k: c[7] }));
    this.hash = new Map();
    for (const c of this.cols) this.insert(c);
    this.doors = scene.doors.map((d, i) => {
      const h = d.o === 'h';
      return { i, d, open: 0, x: d.p[0], y: d.p[1], hx: h ? d.w / 2 : 0.06, hy: h ? 0.06 : d.w / 2, c: 1, s: 0, z0: d.z, z1: d.z + d.h, glass: d.t === 'dbl' };
    });
    this.doorHash = new Map();
    for (const d of this.doors) this.cells(d, 0.4, k => this.push(this.doorHash, k, d));
    this.buildNav();
  }
  push(m, k, v) { const a = m.get(k); a ? a.push(v) : m.set(k, [v]); }
  cells(c, pad, fn) {
    const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hy + pad, ey = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hy + pad;
    for (let i = Math.floor((c.x - ex) / HASH); i <= Math.floor((c.x + ex) / HASH); i++)
      for (let j = Math.floor((c.y - ey) / HASH); j <= Math.floor((c.y + ey) / HASH); j++) fn((i + 512) * 4096 + j + 512);
  }
  insert(c) { this.cells(c, 0.45, k => this.push(this.hash, k, c)); }
  key(x, y) { return (Math.floor(x / HASH) + 512) * 4096 + Math.floor(y / HASH) + 512; }

  building(x, y) { for (const r of this.rects) if (x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1) return r; return null; }
  ground(x, y) {
    let u = (x - this.gx0) / this.st, v = (y - this.gy0) / this.st;
    u = Math.min(Math.max(u, 0), this.nx - 1.001); v = Math.min(Math.max(v, 0), this.ny - 1.001);
    const i = u | 0, j = v | 0, fx = u - i, fy = v - j, H = this.H, k = j * this.nx + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fy) + (H[k + this.nx] * (1 - fx) + H[k + this.nx + 1] * fx) * fy;
  }
  floor(x, y) { const b = this.building(x, y); return b ? b.z : this.ground(x, y); }

  // 원(반지름 r)을 충돌체 밖으로 밀어낸다
  resolve(p, r, feet, opt = {}) {
    let hit = null;
    for (let it = 0; it < 3; it++) {
      let moved = false;
      const list = this.hash.get(this.key(p.x, p.y)), dl = this.doorHash.get(this.key(p.x, p.y));
      const test = (c, door) => {
        if (c.z0 > feet + 1.5 || c.z1 < feet + 0.36) return;
        if (opt.ghost && opt.ghost(c)) return;
        const dx = p.x - c.x, dy = p.y - c.y, lx = dx * c.c + dy * c.s, ly = -dx * c.s + dy * c.c;
        const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qy = Math.max(-c.hy, Math.min(c.hy, ly));
        let ex = lx - qx, ey = ly - qy, d2 = ex * ex + ey * ey;
        if (d2 >= r * r) return;
        let nx, ny, push;
        if (d2 > 1e-9) { const d = Math.sqrt(d2); nx = ex / d; ny = ey / d; push = r - d; }
        else { // 안쪽에 있으면 가장 가까운 면으로
          const px = c.hx - Math.abs(lx), py = c.hy - Math.abs(ly);
          if (px < py) { nx = Math.sign(lx) || 1; ny = 0; push = px + r; } else { nx = 0; ny = Math.sign(ly) || 1; push = py + r; }
        }
        p.x += (nx * c.c - ny * c.s) * push; p.y += (nx * c.s + ny * c.c) * push; moved = true; hit = door ? { door: c } : c;
      };
      if (list) for (const c of list) test(c, false);
      if (dl) for (const c of dl) if (!c.open) test(c, true);
      if (!moved) break;
    }
    return hit;
  }
  // 한 걸음 이동 (경사·단차 제한, 벽 미끄러짐). p:{x,y,z}
  walk(p, dx, dy, r = 0.27, opt = {}) {
    const len = Math.hypot(dx, dy); if (len < 1e-6) return null;
    const n = Math.max(1, Math.ceil(len / 0.14)); let hit = null;
    for (let s = 0; s < n; s++) {
      const sx = dx / n, sy = dy / n;
      const tryMove = (mx, my) => {
        const q = { x: p.x + mx, y: p.y + my }, h = this.resolve(q, r, p.z, opt); if (h) hit = h;
        const l = Math.hypot(q.x - p.x, q.y - p.y); if (l < 1e-5) return false;
        const ux = (q.x - p.x) / l, uy = (q.y - p.y) / l, f0 = this.floor(p.x, p.y), f1 = this.floor(q.x + ux * 0.3, q.y + uy * 0.3), f2 = this.floor(q.x, q.y);
        if (f1 - Math.max(f0, p.z - 0.02) > 0.24 + (0.3 + l) * 0.45 || f2 - p.z > 0.42) return false;   // 너무 가파르다
        p.x = q.x; p.y = q.y; return true;
      };
      if (!tryMove(sx, sy) && !(Math.abs(sx) > Math.abs(sy) ? tryMove(sx, 0) || tryMove(0, sy) : tryMove(0, sy) || tryMove(sx, 0))) break;
    }
    return hit;
  }
  // 시야가 막혔는가 (눈→표적, 3차원)
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 1e-3) return true;
    const seen = new Set(), step = 0.9, n = Math.ceil(L / step);
    const block = c => {
      const rx = ax - c.x, ry = ay - c.y, ox = rx * c.c + ry * c.s, oy = -rx * c.s + ry * c.c, vx = dx * c.c + dy * c.s, vy = -dx * c.s + dy * c.c;
      let t0 = 0, t1 = 1;
      for (const [o, v, h] of [[ox, vx, c.hx], [oy, vy, c.hy]]) {
        if (Math.abs(v) < 1e-9) { if (Math.abs(o) > h) return false; continue; }
        let a = (-h - o) / v, b = (h - o) / v; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return false;
      }
      const za = az + (bz - az) * t0, zb = az + (bz - az) * t1; return Math.min(za, zb) < c.z1 && Math.max(za, zb) > c.z0;
    };
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + dx * t, y = ay + dy * t, k = this.key(x, y);
      if (i % 2 === 0 && i && i < n && !this.building(x, y) && this.ground(x, y) > az + (bz - az) * t) return false;
      if (seen.has(k)) continue; seen.add(k);
      const l = this.hash.get(k); if (l) for (const c of l) if ((c.k === 'w' || c.k === 'l') && block(c)) return false;
      const d = this.doorHash.get(k); if (d) for (const c of d) if (!c.open && !c.glass && block(c)) return false;
    }
    return true;
  }

  // ---- 길찾기 격자 ----
  buildNav() {
    const N = NW * NH, F = this.F = new Float32Array(N), W = this.W = new Uint8Array(N);   // W: 0 막힘, 1 통행, 2 벽 근처
    for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) F[j * NW + i] = this.ground(NX0 + (i + .5) * CELL, NY0 + (j + .5) * CELL);
    for (const r of this.rects) this.eachCell(r.x0, r.y0, r.x1, r.y1, (k, x, y) => { if (x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1) F[k] = r.z; });
    W.fill(1);
    for (const c of this.cols) {
      const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hy + RAD, ey = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hy + RAD;
      this.eachCell(c.x - ex, c.y - ey, c.x + ex, c.y + ey, (k, x, y) => {
        if (!W[k] || c.z0 > F[k] + 1.5 || c.z1 < F[k] + 0.36) return;
        const dx = x - c.x, dy = y - c.y, lx = Math.abs(dx * c.c + dy * c.s) - c.hx, ly = Math.abs(-dx * c.s + dy * c.c) - c.hy;
        const mx = Math.max(lx, 0), my = Math.max(ly, 0); if (mx * mx + my * my < RAD * RAD) W[k] = 0;
      });
    }
    // 정문이 열리기 전에는 닫힌 문도 벽 (gateCells는 열릴 때 되살린다)
    const [gx0, gx1, gy] = this.S.gate; this.gateCells = [];
    this.eachCell(gx0, gy - .3, gx1, gy + .3, k => { if (W[k]) { this.gateCells.push(k); W[k] = 0; } });
    const near = [];
    for (let j = 1; j < NH - 1; j++) for (let i = 1; i < NW - 1; i++) { const k = j * NW + i; if (W[k] && (!W[k - 1] || !W[k + 1] || !W[k - NW] || !W[k + NW])) near.push(k); }
    for (const k of near) W[k] = 2;
  }
  closeGate() { this.queue = []; this.cur = null; for (const k of this.gateCells) this.W[k] = 0; for (const d of this.doors) d.open = 0; }
  openGate() { for (const k of this.gateCells) this.W[k] = 1; }
  eachCell(x0, y0, x1, y1, fn) {
    const i0 = Math.max(0, Math.floor((x0 - NX0) / CELL)), i1 = Math.min(NW - 1, Math.floor((x1 - NX0) / CELL)), j0 = Math.max(0, Math.floor((y0 - NY0) / CELL)), j1 = Math.min(NH - 1, Math.floor((y1 - NY0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * NW + i, NX0 + (i + .5) * CELL, NY0 + (j + .5) * CELL);
  }
  cell(x, y) { const i = Math.floor((x - NX0) / CELL), j = Math.floor((y - NY0) / CELL); return i < 1 || j < 1 || i >= NW - 1 || j >= NH - 1 ? -1 : j * NW + i; }
  pos(k) { return [NX0 + (k % NW + .5) * CELL, NY0 + (Math.floor(k / NW) + .5) * CELL]; }
  nearest(x, y, maxr = 10, z = null) { // 가장 가까운 통행 가능 칸
    const c = this.cell(x, y); if (c < 0) return -1; if (this.W[c]) return c;
    let best = -1, bd = 1e9; const ci = c % NW, cj = Math.floor(c / NW);
    for (let r = 1; r <= maxr; r++) {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const a = ci + i, b = cj + j; if (a < 1 || b < 1 || a >= NW - 1 || b >= NH - 1) continue;
        const k = b * NW + a; if (!this.W[k] || (z !== null && Math.abs(this.F[k] - z) > 1)) continue; const d = i * i + j * j; if (d < bd) { bd = d; best = k; }
      }
      if (best >= 0 && bd <= (r + 1) * (r + 1)) return best;
    }
    return best;
  }
  // 한 번에 끝내는 길찾기
  path(ax, ay, bx, by, maxExp = 160000) { const c = this.begin(this.ctxA || (this.ctxA = this.ctx()), ax, ay, bx, by, maxExp); return c.done ? c.out : (this.run(c, 1e9), c.out); }
  // 여러 프레임에 나눠 하는 길찾기: job()으로 맡기고 pump()가 조금씩 푼다. j.done이 되면 j.out(길 또는 null)
  job(ax, ay, bx, by, maxExp = 160000, urgent) { const j = { a: [ax, ay, bx, by, maxExp], done: false, out: null }, q = this.queue || (this.queue = []); urgent ? q.unshift(j) : q.push(j); return j; }
  pump(ms = 1.2) {
    const q = this.queue; if (!q || (!q.length && !this.cur)) return; const t = performance.now(), c = this.ctxB || (this.ctxB = this.ctx());
    do { if (this.cur && this.cur.off) this.cur = null; if (!this.cur) { let j; while ((j = q.shift()) && j.off); if (!j) return; this.cur = j; this.begin(c, ...j.a); } if (c.done || this.run(c, 300)) { this.cur.out = c.out; this.cur.done = true; this.cur = null; } } while (performance.now() - t < ms);
  }
  ctx() { const N = this.W.length; return { g: new Float32Array(N), from: new Int32Array(N), st: new Uint32Array(N), closed: new Uint32Array(N), hk: new Int32Array(N), hf: new Float32Array(N), n: 0, T: 0 }; }
  begin(c, ax, ay, bx, by, max) {
    const s = this.nearest(ax, ay, 6), e = this.nearest(bx, by, 8); c.done = true; c.out = null; if (s < 0 || e < 0) return c; if (s === e) { c.out = [[bx, by]]; return c; }
    c.done = false; c.T++; c.e = e; c.bx = bx; c.by = by; c.max = max; c.exp = 0; c.n = 1; c.st[s] = c.T; c.g[s] = 0; c.from[s] = -1; c.hk[0] = s; c.hf[0] = 0; return c;
  }
  run(c, budget) { // → 끝났으면 true
    const W = this.W, F = this.F, { g, from, st, closed, hk, hf, T, e } = c, ex = e % NW, ey = Math.floor(e / NW); let n = c.n, ok = false;
    const hq = k => { const dx = Math.abs(k % NW - ex), dy = Math.abs((k / NW | 0) - ey); return (dx > dy ? dx + .414 * dy : dy + .414 * dx) * HW; };
    const add = (k, f) => { let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hk[i] = hk[p]; hf[i] = hf[p]; i = p; } hk[i] = k; hf[i] = f; };
    const pop = () => { const r = hk[0], k = hk[--n], f = hf[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hk[i] = hk[c]; hf[i] = hf[c]; i = c; } hk[i] = k; hf[i] = f; return r; };
    while (n) {
      if (budget-- <= 0) { c.n = n; return false; } const k = pop(); if (closed[k] === T) continue; closed[k] = T; if (k === e) { ok = true; break; } if (++c.exp > c.max) break;
      for (let d = 0; d < 8; d++) {
        const m = k + DIR[d]; if (!W[m] || closed[m] === T) continue; const dz = Math.abs(F[m] - F[k]);
        if (d < 4) { if (dz > .36) continue; } else { if (dz > .45 || !W[k + DIR[d < 6 ? 2 : 3]] || !W[k + DIR[d % 2 ? 1 : 0]]) continue; }
        const v = g[k] + (d < 4 ? 1 : 1.414) * (W[m] === 2 ? 1.7 : 1) + dz * 1.5; if (st[m] === T && g[m] <= v) continue; st[m] = T; g[m] = v; from[m] = k; if (n < hk.length - 1) add(m, v + hq(m));
      }
    }
    c.n = n; c.done = true; if (!ok) return true;
    const P = []; for (let k = e; k >= 0; k = from[k]) P.push(k); P.reverse(); this.lastLen = g[e] * CELL;
    // 직선으로 펴기
    const out = []; let i = 0; while (i < P.length - 1) { let j = Math.min(P.length - 1, i + 60); while (j > i + 1 && !this.straight(P[i], P[j])) j = j - i > 8 ? i + ((j - i) * .7 | 0) : j - 1; out.push(this.pos(P[j])); i = j; }
    if (W[this.cell(c.bx, c.by)]) out[out.length - 1] = [c.bx, c.by]; c.out = out; return true;
  }
  straight(a, b) { const [x0, y0] = this.pos(a), [x1, y1] = this.pos(b); return this.lineWalk(x0, y0, x1, y1); }
  lineWalk(x0, y0, x1, y1) {
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / .2); let pk = this.cell(x0, y0); if (pk < 0) return false;
    for (let i = 1; i <= n; i++) { const k = this.cell(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); if (k === pk) continue; if (k < 0 || this.W[k] !== 1 || Math.abs(this.F[k] - this.F[pk]) > .36) return false; pk = k; }
    return true;
  }
  // 도달 가능한 영역 표시 (맵 검증용)
  flood(x, y) { const s = this.nearest(x, y), R = new Uint8Array(this.W.length), q = [s]; R[s] = 1; while (q.length) { const k = q.pop(); for (const d of [1, -1, NW, -NW]) { const m = k + d; if (this.W[m] && !R[m] && Math.abs(this.F[m] - this.F[k]) <= .36) { R[m] = 1; q.push(m); } } } return R; }
}

// 조도판: 로그 인코딩 PNG → 밝기(룩스 비슷한 값)
export class Probes {
  constructor(scene) { this.p = {}; this.S = scene; }
  set(k, data, w, h) {
    let r; if (k === 'ext') { const g = this.S.ground; r = [g[0], g[1], g[2], g[3]]; } else { const R = this.S.b[k].rects; r = [Math.min(...R.map(a => a[0])), Math.min(...R.map(a => a[1])), Math.max(...R.map(a => a[2])), Math.max(...R.map(a => a[3]))]; }
    const f = new Float32Array(w * h * 3), L = new Float32Array(256); for (let i = 0; i < 256; i++) L[i] = Math.max(0, 2 ** (i / 255 * 14 - 10) - 2 ** -10); for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) f[i * 3 + c] = L[data[i * 4 + c]];
    this.p[k] = { r, w, h, f };
  }
  at(b, x, y, out = [0, 0, 0]) {
    const q = this.p[b] || this.p.ext; if (!q) { out[0] = out[1] = out[2] = .05; return out; }
    let u = (x - q.r[0]) / (q.r[2] - q.r[0]) * q.w - .5, v = (q.r[3] - y) / (q.r[3] - q.r[1]) * q.h - .5; u = Math.max(0, Math.min(q.w - 1.001, u)); v = Math.max(0, Math.min(q.h - 1.001, v)); const i = u | 0, j = v | 0, a = u - i, c = v - j, k = (j * q.w + i) * 3, m = q.w * 3;
    for (let n = 0; n < 3; n++) out[n] = (q.f[k + n] * (1 - a) + q.f[k + 3 + n] * a) * (1 - c) + (q.f[k + m + n] * (1 - a) + q.f[k + m + 3 + n] * a) * c; return out;
  }
  lum(b, x, y) { const o = this.at(b, x, y, this._o || (this._o = [0, 0, 0])); return o[0] * .3 + o[1] * .59 + o[2] * .11; }
}
