// 보이는 조각만 그리기: 미리 계산한 위치별 가시 목록(pvs.bin, blender/pvs.py) + 시야각 + 거리.
// 같은 재질의 조각들은 한 메시에 모여 있고, 그릴 구간만 골라 한 번에(multi draw) 보낸다.
import * as THREE from 'three';
import * as A from './assets.js';
const M = new THREE.Matrix4();
function planes(cam, P) { // 시야 절두체 6면 (안쪽이 +)
  const e = M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; let o = 0;
  for (const [r, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const a = e[3] + s * e[r], b = e[7] + s * e[4 + r], c = e[11] + s * e[8 + r], d = e[15] + s * e[12 + r], l = 1 / Math.hypot(a, b, c); P[o++] = a * l; P[o++] = b * l; P[o++] = c * l; P[o++] = d * l; }
  return P;
}
const EMPTY = new Uint8Array(0); function drop() { this.array = EMPTY; }       // 그래픽 장치에 올린 원본은 메모리에서 지운다
export class Culler {
  constructor(r, q) {
    this.r = r; this.q = q; this.gl = r.getContext(); this.md = this.gl.getExtension('WEBGL_multi_draw'); this.groups = []; this.n = 0; this.tick = 0; this.P = new Map(); this.row = -2; this.all = false; this.lod = q.lod; this.sh = q.shR;
    this.st = new Int32Array(4096); this.ct = new Int32Array(4096); const rbd = r.renderBufferDirect.bind(r); this.stat = { chunks: 0 };
    r.renderBufferDirect = (cam, scene, geo, mat, obj, group) => { const G = obj.multi; G ? this.draw(G, cam, scene, geo, mat, obj, rbd) : rbd(cam, scene, geo, mat, obj, group); };
    r.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || (a.object.nd ?? a.z) - (b.object.nd ?? b.z) || a.id - b.id);   // 가까운 것부터 그려 뒤에 가려질 픽셀을 아낀다
  }
  async load() {
    try {
      const b = await A.gunzip(await A.buf('pvs.bin')), l = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, l))), X = new Uint8Array(b, 4 + l), m = h.cells.length, w = X.length / m, B = new Uint8Array(m * w);
      for (let c = 0; c < w; c++) { let v = 0; for (let i = 0; i < m; i++) { v ^= X[c * m + i]; B[i * w + c] = v; } } const ix = new Int32Array(h.nx * h.ny).fill(-1); let k = 0; h.cells.forEach((d, i) => { k += d; ix[k] = i; }); Object.assign(this, { h, B, w, ix });
    } catch (e) { console.warn('가시 목록 없이 진행', e); this.h = null; }
  }
  ids(n) { const a = new Uint16Array(n); for (let i = 0; i < n; i++) a[i] = this.n++; return a; }      // 가시 목록의 번호: 파일 순서대로
  add(mesh, c) { // c: 조각 정보 (assets.mesh가 만든다)
    const n = c.n, G = { mesh, c, id: c.id, vis: new Uint16Array(n), nv: 0 }; mesh.multi = G; mesh.frustumCulled = false; for (const a of [mesh.geometry.index, ...Object.values(mesh.geometry.attributes)]) a.onUpload(drop); mesh.nd = 0; this.groups.push(G); return G;
  }
  find(x, y) { const h = this.h; if (!h) return -1; const i = Math.floor((x - h.x) / h.cs), j = Math.floor((y - h.y) / h.cs); let best = -1, bd = 99; for (let r = 0; r < 4 && best < 0; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= h.nx || v >= h.ny) continue; const k = this.ix[v * h.nx + u], d = a * a + b * b; if (k >= 0 && d < bd) { bd = d; best = k; } } return best; }
  bit(i) { return this.row < 0 || (this.B[this.row * this.w + (i >> 3)] >> (7 - (i & 7)) & 1) === 1; }
  door(i) { return this.row < 0 || this.bit(this.h.nc + i); }
  tree(i) { return this.row < 0 || this.bit(this.h.nc + this.h.nd + this.h.tc[i]); }
  // 위치가 바뀌면 후보를 다시 고른다. → 바뀌었으면 true
  move(p) {
    const x = p.x, y = -p.z, row = this.all ? -1 : this.find(x, y); if (row === this.row && this.lp && Math.abs(x - this.lp[0]) + Math.abs(y - this.lp[1]) + Math.abs(p.y - this.lp[2]) < 1.5) return false; this.row = row; this.lp = [x, y, p.y];
    const K = this.lod, D = this.D || (this.D = new Float32Array(8192)); let tot = 0;
    for (const G of this.groups) {
      const c = G.c, V = G.vis, cap = G.b && G.b !== this.inside ? this.q.inner : 1e9; let n = 0, nd = 1e9; for (let i = 0; i < c.n; i++) { if (!this.bit(G.id[i])) continue; const d = Math.max(0, Math.hypot(c.x[i] - p.x, c.y[i] - p.y, c.z[i] - p.z) - c.r[i]); if (!this.all && (d >= cap || d >= c.d1[i] * K || (c.d0[i] && d < c.d0[i] * K))) continue; D[i] = d; if (d < nd) nd = d; V[n++] = i; }
      if (this.md && n > 2) V.subarray(0, n).sort((a, b) => D[a] - D[b]); G.nv = n; G.mesh.visible = n > 0 && !G.off; G.mesh.nd = nd; tot += n;
    } this.stat.cand = tot; return true;
  }
  begin() { this.tick++; this.stat.chunks = 0; }
  draw(G, cam, scene, geo, mat, obj, rbd) {
    let p = this.P.get(cam); if (!p) this.P.set(cam, p = { t: -1, f: new Float32Array(24) }); if (p.t !== this.tick) { p.t = this.tick; planes(cam, p.f); }
    const f = p.f, c = G.c, V = G.vis, S = this.st, C = this.ct, sh = scene === null, R = this.sh, wm = cam.matrixWorld.elements, ox = wm[12], oy = wm[13], oz = wm[14], merge = !this.md; let n = 0;
    out: for (let k = 0; k < G.nv; k++) {
      const i = V[k], x = c.x[i], y = c.y[i], z = c.z[i], r = -c.r[i]; if (sh && (c.d1[i] < 60 || Math.hypot(x - ox, y - oy, z - oz) + r > R)) continue; if (!this.all) for (let o = 0; o < 24; o += 4) if (f[o] * x + f[o + 1] * y + f[o + 2] * z + f[o + 3] < r) continue out;
      if (merge && n && S[n - 1] + C[n - 1] === c.s[i]) C[n - 1] += c.c[i]; else { S[n] = c.s[i]; C[n++] = c.c[i]; } if (n > 4090) break;
    }
    if (!n) return; this.stat.chunks += n; geo.drawRange.start = S[0]; geo.drawRange.count = C[0]; rbd(cam, scene, geo, mat, obj, null); if (n === 1) return;
    const gl = this.gl, T = gl.UNSIGNED_INT; let t = 0; for (let i = 1; i < n; i++) { S[i] *= 4; t += C[i]; }
    if (this.md) this.md.multiDrawElementsWEBGL(gl.TRIANGLES, C, 1, T, S, 1, n - 1); else for (let i = 1; i < n; i++) gl.drawElements(gl.TRIANGLES, C[i], T, S[i]); this.r.info.update(t, gl.TRIANGLES, 1);
  }
}
