// 캠퍼스 장면: 건물·지면·나무·문·아이템·비·하늘·조명
import * as THREE from 'three';
import * as A from './assets.js';
import * as M from './materials.js';
import { U, NL } from './materials.js';
import { Culler } from './cull.js';
export const V = (x, y, z, o) => (o || new THREE.Vector3()).set(x, z, -y);     // 평면 좌표 → three 좌표
const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), q5 = new THREE.Quaternion(), tmpA = [0, 0, 0], Y = new THREE.Vector3(0, 1, 0);

// 단순 재질끼리 한 덩어리로: 정점·삼각형·조각 목록을 이어 붙인다
function fuse(L) {
  const by = {}, out = []; for (const g of L) if (g.kind === 'lit' && M.PLAINS.includes(g.mat)) (by[g.name] = by[g.name] || []).push(g); else out.push(g);
  for (const name in by) {
    const S = by[name], geo = new THREE.BufferGeometry(); let nv = 0, ni = 0; const off = S.map(g => { const o = [nv, ni]; nv += g.geo.attributes.position.count; ni += g.geo.index.count; return o; });
    S.forEach(g => { const t = g.geo.attributes.tint.array, k = M.PLAINS.indexOf(g.mat); for (let i = 3; i < t.length; i += 4) t[i] = k; }); for (const a in S[0].geo.attributes) { const A0 = S[0].geo.attributes[a], z = A0.itemSize, d = new A0.array.constructor(nv * z); S.forEach((g, i) => d.set(g.geo.attributes[a].array, off[i][0] * z)); geo.setAttribute(a, new THREE.BufferAttribute(d, z, A0.normalized)); }
    const I = new Uint32Array(ni); S.forEach((g, i) => { const s = g.geo.index.array, [v, o] = off[i]; for (let j = 0; j < s.length; j++) I[o + j] = s[j] + v; }); geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 500); const c = { n: 0 }; S.forEach((g, i) => { c.n += g.chunks.n; for (let j = 0; j < g.chunks.n; j++) g.chunks.s[j] += off[i][1]; }); for (const f of ['s', 'c', 'x', 'y', 'z', 'r', 'd0', 'd1', 'id']) { const d = new S[0].chunks[f].constructor(c.n); let o = 0; for (const g of S) { d.set(g.chunks[f], o); o += g.chunks.n; } c[f] = d; } out.push({ name, mat: 'plain', geo, kind: 'lit', chunks: c });
  } return out;
}
export class World {
  constructor(q) { this.q = q; this.scene = new THREE.Scene(); this.b = {}; this.pow = {}; this.dyn = {}; }
  async load(S, geo, probes, renderer) {
    this.S = S; this.geo = geo; this.pr = probes; const q = this.q, keys = Object.keys(S.b), jobs = []; this.cull = new Culler(renderer, q); jobs.push(this.cull.load());
    for (const k of keys) this.pow[k] = { value: 1 }; this.pow.ext = { value: 1 }; U.uSSR.value = 0;
    jobs.push(M.loadTextures(q)); const lms = {}, bins = {};
    for (const k of [...keys, 'ext']) { jobs.push(A.image(`lm_${k}.webp`, k === 'ext' ? (q.tex < 1024 ? 2048 : 4096) : (q.tex < 1024 ? 1024 : 2048)).then(im => { lms[k] = A.tex(im, { clamp: true, aniso: 2 }); })); jobs.push(A.mesh(k + '.bin').then(m => { bins[k] = m; })); }
    jobs.push(A.mesh('dyn.bin').then(m => { bins.dyn = m; })); jobs.push(A.mesh('trees.bin').then(m => { bins.trees = m; })); await Promise.all(jobs);
    for (const k of [...keys, 'ext']) {
      const G = new THREE.Group(); G.name = k; const props = new THREE.Group(); G.add(props); const ext = k === 'ext';
      for (const g of bins[k]) g.chunks.id = this.cull.ids(g.chunks.n); for (const g of fuse(bins[k])) {
        const mt = M.get(g.mat, g.kind, { id: g.kind === 'lm' ? k : ext ? 'ext' : k, ext, u: g.kind === 'lm' ? { uLm: { value: lms[k] } } : {}, pow: ext ? undefined : this.pow[k], a2c: q.msaa > 0 }), me = new THREE.Mesh(g.geo, mt); me.matrixAutoUpdate = false; me.name = k + ':' + g.name + ':' + g.mat;
        const far = g.name === 'p_town' || g.name === 'p_terrain'; me.castShadow = !far && g.mat !== 'glass' && g.mat !== 'wire' && !g.name.startsWith('ground') && !g.mat.startsWith('em') && !g.mat.startsWith('sign') && g.mat !== 'leaves'; me.receiveShadow = !far && !g.mat.startsWith('em');
        if (g.mat === 'glass') me.renderOrder = 5; const C = this.cull.add(me, g.chunks); if (!ext && g.kind !== 'lm') C.b = k; (g.kind === 'lm' ? G : props).add(me);
      }
      this.b[k] = { G, props }; this.scene.add(G);
    }
    this.lamps = S.lamps.map((l, i) => ({ ...l, id: i, v: V(...l.p), lum: l.i * (l.c[0] * .3 + l.c[1] * .59 + l.c[2] * .11) })); this.buildDyn(bins.dyn); this.buildTrees(bins.trees); this.buildSky(); this.buildRain(); this.buildLights(); this.buildCones();
  }
  // ---- 문·정문·감옥·아이템 ----
  buildDyn(bin) {
    const by = {}; for (const g of bin) (by[g.name] = by[g.name] || []).push(g); this.parts = by; const S = this.S, inst = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(.1), 3); return by[name].map(g => { const geo = g.geo.clone(); geo.setAttribute('iAmb', a); const me = new THREE.InstancedMesh(geo, M.get(g.mat, 'dyn', { inst: 1, a2c: this.q.msaa > 0 }), n); me.count = n; me.frustumCulled = false; me.castShadow = g.mat !== 'glass'; me.receiveShadow = true; if (g.mat === 'glass') me.renderOrder = 6; me.userData.amb = a; this.scene.add(me); return me; }); };
    // 문짝 목록: {문, 재질종류, 경첩, 방향}
    const leaf = { door_cls: [], door_dbl: [], door_steel: [] }; this.leaves = leaf;
    S.doors.forEach((d, i) => { const k = d.t === 'cls' ? 'door_cls' : d.t === 'dbl' ? 'door_dbl' : 'door_steel', w = { door_cls: 1.06, door_dbl: .935, door_steel: .965 }[k], two = d.w > 1.4; for (const s of two ? [-1, 1] : [-1]) leaf[k].push({ i, s, d, sc: (two ? d.w / 2 - .01 : d.w - .03) / w }); });
    this.doorAng = new Float32Array(S.doors.length); this.doorDir = new Float32Array(S.doors.length).fill(1); this.doorMesh = {}; for (const k in leaf) this.doorMesh[k] = inst(k, leaf[k].length); this.doorDirty = true;
    const single = (name, geoOnly) => { const G = new THREE.Group(); G.name = name; for (const g of by[name]) { const mt = M.get(g.mat, 'dyn', { id: 'one:' + name, a2c: this.q.msaa > 0 }), me = new THREE.Mesh(g.geo, mt); me.castShadow = g.mat !== 'glass' && !g.mat.startsWith('em'); me.receiveShadow = true; G.add(me); } this.scene.add(G); return G; }; this.single = single;
    const [gx0, gx1, gy] = S.gate; this.gate = single('gate'); this.gateX = (gx0 + gx1) / 2; V(this.gateX, gy, .06, this.gate.position); this.setAmb(this.gate, this.gateX, gy + 1, 1);
    const J = S.jail; this.cage = single('cage'); V(J[0], J[1], J[2], this.cage.position); this.cageDoor = single('cagedoor'); V(J[0] - .55, J[1] + 2.2, J[2], this.cageDoor.position); this.setAmb(this.cage, J[0] + 2.8, J[1] + 2.8, .8); this.setAmb(this.cageDoor, J[0] + 2.8, J[1] + 2.8, .8);
    this.items = {}; const E = (by.doll ? 1 : 0); if (E) { this.doll = single('doll'); V(...S.doll, this.doll.position); }
    // 아이템 빛무리
    const gl = document.createElement('canvas'); gl.width = gl.height = 64; const x = gl.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); this.glowTex = A.tex(gl, { srgb: true, clamp: true });
  }
  setAmb(G, x, y, k = 1, col) { const b = this.geo.building(x, y), c = this.pr.at(b ? b.b : 'ext', x, y, [0, 0, 0]), pw = b ? this.pow[b.b].value : 1; G.traverse(o => { if (o.isMesh && o.material.userData.u) { const u = o.material.userData.u.uAmb; if (u) u.value.setRGB(c[0] * k * pw + .006, c[1] * k * pw + .007, c[2] * k * pw + .010); } }); return c; }
  placeItem(id, model, x, y, z, rot = 0, scale = 1) {
    let o = this.items[id]; if (!o) { o = this.items[id] = { G: this.single(model) }; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffe2a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .35 })); sp.position.y = .06; o.G.add(sp); o.sp = sp; }
    V(x, y, z, o.G.position); o.G.rotation.y = rot; o.G.scale.setScalar(scale); o.x = x; o.y = y; const b = this.geo.building(x, y); o.b = b ? b.b : 'ext'; o.G.visible = true; return o;
  }
  updateDoors(dt, open) { // 보이는 문만 앞에서부터 채운다
    this.open = open;
    let ch = this.doorDirty; const D = this.S.doors; for (let i = 0; i < D.length; i++) { const t = open[i] ? 1.75 * (open[i] === 2 ? -1 : 1) : 0, a = this.doorAng[i]; if (Math.abs(t - a) > .002) { this.doorAng[i] = a + (t - a) * Math.min(1, dt * 6) + Math.sign(t - a) * Math.min(Math.abs(t - a), dt * .4); ch = true; } }
    if (!ch && !this.ambTick) return; this.ambTick = false; this.doorDirty = false; const c = [0, 0, 0];
    for (const k in this.leaves) {
      const L = this.leaves[k], ms = this.doorMesh[k], am = ms[0].userData.amb; let n = 0; L.forEach(l => {
        if (!this.cull.door(l.i)) return; const d = l.d, h = d.o === 'h', a = this.doorAng[l.i] * l.s * -1, base = h ? 0 : Math.PI / 2, off = d.w / 2 * l.s; const hx = d.p[0] + (h ? off : 0), hy = d.p[1] + (h ? 0 : off); // 경첩
        q4.setFromAxisAngle(Y, base + (l.s > 0 ? Math.PI : 0) + a * (l.s > 0 ? 1 : 1)); V(hx, hy, d.z, p3); s3.set(l.sc, d.h / (k === 'door_dbl' ? 2.29 : 2.09), 1); m4.compose(p3, q4, s3); for (const m of ms) m.setMatrixAt(n, m4);
        const sd = 1.0, x = d.p[0] + (h ? 0 : sd), y = d.p[1] + (h ? sd : 0); this.pr.at(d.b, x, y, c); const pw = this.pow[d.b].value; let r0 = c[0], g0 = c[1], b0 = c[2]; this.pr.at(d.b, d.p[0] - (h ? 0 : sd), d.p[1] - (h ? sd : 0), c); am.setXYZ(n, (r0 + c[0]) * .4 * pw + .005, (g0 + c[1]) * .4 * pw + .006, (b0 + c[2]) * .4 * pw + .008); n++;
      }); for (const m of ms) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; } am.needsUpdate = true;
    }
  }
  // ---- 나무·풀·낙엽 ----
  // 보이는 무리만, 바라보는 쪽만 그린다. 거리마다 자세한 모델(a) → 단순(b) → 잎만 큰 것(c)
  buildTrees(bin) {
    const T = this.S.trees, R = rnd(7), ext = this.lamps.filter(l => l.b === 'ext' && l.i > 3), parts = {}, g = this.geo; for (const p of bin) (parts[p.name] = parts[p.name] || []).push(p);
    const lum = ext.map(l => l.lum); this.info = (x, y, z, h, P, C, Am, n) => { let best = -1, bw = 0; const zz = z + h * .5; for (let i = 0; i < ext.length; i++) { const p = ext[i].p, a = p[0] - x, b = p[1] - y, c = p[2] - zz, w = lum[i] / (a * a + b * b + c * c + 2); if (w > bw) { bw = w; best = i; } } const a = this.pr.at('ext', x, y, tmpA), l = ext[best]; if (l) { P[n * 4] = l.p[0]; P[n * 4 + 1] = l.p[2]; P[n * 4 + 2] = -l.p[1]; P[n * 4 + 3] = l.i; C[n * 3] = l.c[0]; C[n * 3 + 1] = l.c[1]; C[n * 3 + 2] = l.c[2]; } Am[n * 3] = a[0] * .35 + .010; Am[n * 3 + 1] = a[1] * .35 + .012; Am[n * 3 + 2] = a[2] * .35 + .019; };
    const set = this.tset = {}, mk = (name, max, gs, cast) => { const L = { max, n: 0, at: {} }; for (const [k, z] of [['iLp', 4], ['iLc', 3], ['iAmb', 3]]) L.at[k] = new THREE.InstancedBufferAttribute(new Float32Array(max * z), z).setUsage(THREE.DynamicDrawUsage); L.M = new THREE.InstancedBufferAttribute(new Float32Array(max * 16), 16).setUsage(THREE.DynamicDrawUsage);
      L.m = gs.map(([geo, mat]) => { for (const k in L.at) geo.setAttribute(k, L.at[k]); const me = new THREE.InstancedMesh(geo, M.get(mat, 'dyn', { id: 'tree', tree: 1, a2c: this.q.msaa > 0 }), 1); me.instanceMatrix = L.M; me.frustumCulled = false; me.count = 0; me.visible = false; me.castShadow = cast && mat === 'bark'; me.receiveShadow = name.endsWith('a'); this.scene.add(me); return me; }); set[name] = L; };
    const P = n => parts[n].map(p => [p.geo, p.mat]), thin = (geo, st, k) => { // 잎 카드를 st장마다 하나씩, k배로
      const I = geo.index.array, q = Math.floor(I.length / 6), o = new THREE.BufferGeometry(), src = geo.attributes, v = [], idx = []; for (let i = 0; i < q; i += st) { const a = [...new Set(I.subarray(i * 6, i * 6 + 6))], b = v.length, m = new Map(a.map((x, j) => [x, b + j])); v.push(...a); for (let j = 0; j < 6; j++) idx.push(m.get(I[i * 6 + j])); a.length < 4 && v.push(...Array(4 - a.length).fill(a[0])); }
      for (const n of ['position', 'normal', 'uv', 'tint']) { const s = src[n], z = s.itemSize, A2 = new s.array.constructor(v.length * z); v.forEach((x, i) => { for (let c = 0; c < z; c++) A2[i * z + c] = s.array[x * z + c]; }); if (n === 'position') for (let i = 0; i < v.length; i += 4) for (let c = 0; c < 3; c++) { const m = (A2[i * 3 + c] + A2[i * 3 + 3 + c] + A2[i * 3 + 6 + c] + A2[i * 3 + 9 + c]) / 4; for (let j = 0; j < 4; j++) A2[(i + j) * 3 + c] = m + (A2[(i + j) * 3 + c] - m) * k; } o.setAttribute(n, new THREE.BufferAttribute(A2, z, s.normalized)); } o.setIndex(idx); return o; };
    for (const k of [0, 1, 2, 3, 4, 5, 6, 7, 11]) { const nb = k > 4 && k < 8 ? 300 : 160; if (parts[`t${k}a`]) mk(k + 'a', 60, P(`t${k}a`), true); mk(k + 'b', nb, P(`t${k}b`)); mk(k + 'c', nb, parts[`t${k}b`].flatMap(p => p.mat === 'leaves' ? [[thin(p.geo, 2, 1.36), p.mat]] : k > 4 && k < 8 ? [] : [[p.geo.clone(), p.mat]])); } mk('8a', 700, P('t8a')); mk('9a', 2600, P('t9a')); mk('10a', 700, P('t10a'));
    // 자리마다 변환·조명을 한 번만 계산해 둔다
    const H = [8.6, 10.2, 7.2, 7.8, 8.8, 11, 13, 9.5, .7, .6, .1, 7.6], lf = []; T.forEach((t, c) => { if (t[0] < 3) { const n = 5 + (R() * 5 | 0); for (let i = 0; i < n; i++) { const a = R() * 6.28, d = .4 + Math.sqrt(R()) * 3.6 * t[4], x = t[1] + Math.cos(a) * d, y = t[2] + Math.sin(a) * d, s = .7 + R() * .8, r = R() * 6.28; if (!g.building(x, y)) lf.push([10, x, y, g.ground(x, y), s, r, c]); } } });
    const L = [...T.map((t, c) => [...t.slice(0, 6), c]), ...lf], n = L.length, tr = this.tr = { n, k: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), r: new Float32Array(n), c: new Uint16Array(n), M: new Float32Array(n * 16), P: new Float32Array(n * 4), C: new Float32Array(n * 3), A: new Float32Array(n * 3), set: new Array(n) };
    L.forEach(([k, x, y, z, s, r, c], i) => { const h = H[k] * s; tr.k[i] = k; tr.x[i] = x; tr.y[i] = z + h * .5; tr.z[i] = -y; tr.r[i] = Math.max(h * .62, .5); tr.c[i] = c; this.place(tr.M, i, x, y, z, s, r, k === 10 ? this.slope(x, y) : null); this.info(x, y, z, k === 10 ? 0 : h, tr.P, tr.C, tr.A, i); });
    this.tiles = new Map(); this.list = []; this.gl = []; this.fd = new THREE.Vector3(0, 0, 0);
  }
  slope(x, y) { const g = this.geo; return new THREE.Vector3(-(g.ground(x + .4, y) - g.ground(x - .4, y)) / .8, 1, (g.ground(x, y + .4) - g.ground(x, y - .4)) / .8).normalize(); }
  place(out, i, x, y, z, s, r, n) { if (n) { q4.setFromUnitVectors(Y, n); q4.multiply(q5.setFromAxisAngle(Y, r)); } else q4.setFromAxisAngle(Y, r); m4.compose(V(x, y, z, p3), q4, s3.setScalar(s)).toArray(out, i * 16); }
  // 풀: 4 m 타일마다 한 번만 만든다 (한 프레임에 몇 장씩)
  tile(tx, ty) {
    const mk = this.mask, m2 = this.mask2, g = this.geo, L = []; for (let i = tx * 4; i < tx * 4 + 4; i++) for (let j = ty * 4; j < ty * 4 + 4; j++) for (let e = 0; e < 2; e++) {
      const h = Math.sin(i * 127.1 + j * 311.7 + e * 74.7) * 43758.5453, a = h - Math.floor(h), h2 = Math.sin(i * 269.5 + j * 183.3 + e * 19.1) * 43758.5453, b = h2 - Math.floor(h2), px = i + a, py = j + b; if ((a * 7.13 + b * 3.7) % 1 > .62) continue; const u = Math.floor((px + 215) / 430 * mk.width), v = Math.floor((80 - py) / 180 * mk.height); if (u < 0 || v < 0 || u >= mk.width || v >= mk.height) continue; const o = (v * mk.width + u) * 4; if (mk.data[o] > 116 || mk.data[o + 1] > 116 || mk.data[o + 2] > 120 || m2.data[o] > 118 || m2.data[o + 1] > 118 || (m2.data[o + 2] > 132 && e) || g.building(px, py)) continue; const n = this.slope(px, py); if (n.y < .72) continue; L.push([px, py, a, n]); }
    const n = L.length, t = { n, x: tx * 4 + 2, z: -(ty * 4 + 2), y: g.ground(tx * 4 + 2, ty * 4 + 2), M: new Float32Array(n * 16), P: new Float32Array(n * 4), C: new Float32Array(n * 3), A: new Float32Array(n * 3) }; L.forEach(([x, y, a, nm], i) => { const z = g.ground(x, y); this.place(t.M, i, x, y, z - .02, .55 + ((a * 13.7) % 1) * .75, a * 20, nm); this.info(x, y, z, 0, t.P, t.C, t.A, i); }); return t;
  }
  updateTrees(cam, moved) {
    const c = cam.position, x = c.x, y = -c.z, Q = this.q, tr = this.tr, cu = this.cull; let ch = moved || !this.tpos || Math.hypot(this.tpos[0] - x, this.tpos[1] - y) > 3; const e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], D = this.fd;
    if (ch) { this.tpos = [x, y]; const L = this.list; L.length = 0; for (let i = 0; i < tr.n; i++) { if (!cu.tree(tr.c[i])) continue; const k = tr.k[i], d = Math.hypot(tr.x[i] - x, tr.z[i] + y); if (k === 8 ? d > Q.bush : k === 10 && d > Q.bush * .8) continue; tr.set[i] = this.tset[k + (k === 8 || k === 10 ? 'a' : d < Q.treeNear && this.tset[k + 'a'] ? 'a' : d < Q.treeMid ? 'b' : 'c')]; L.push(i); } this.want = null; }
    // 풀 타일
    const r = this.grassR ?? Q.grass, G = this.gl; if (ch || this.want) { if (!this.want) { this.want = []; G.length = 0; if (this.mask) for (let i = Math.floor((x - r) / 4); i <= (x + r) / 4; i++) for (let j = Math.floor((y - r) / 4); j <= (y + r) / 4; j++) { const d = Math.hypot(i * 4 + 2 - x, j * 4 + 2 - y); if (d < r) { const t = this.tiles.get(i * 4096 + j); if (t) { if (t.n) G.push(t); } else this.want.push([d, i, j]); } } this.want.sort((a, b) => a[0] - b[0]); }
      let k = this.warm ? 1e9 : 3; while (this.want.length && k-- > 0) { const [, i, j] = this.want.shift(), t = this.tile(i, j); this.tiles.set(i * 4096 + j, t); if (t.n) { G.push(t); ch = true; } } if (!this.want.length) this.want = null; if (this.tiles.size > 1500) { const k0 = this.tiles.keys().next().value; this.tiles.delete(k0); } }
    if (!ch && D.x * fx + D.y * fy + D.z * fz > .988) return; D.set(fx, fy, fz);
    for (const k in this.tset) this.tset[k].n = 0; const tn = Math.tan(cam.fov * Math.PI / 360), lim = Math.atan(tn * Math.hypot(1, cam.aspect)) + .19, cl = Math.cos(lim), sl = Math.sin(lim);
    const see = (px, py, pz, rad) => { const a = px - x, b = py - c.y, d = pz - c.z, l2 = a * a + b * b + d * d; if (l2 < (rad + 1.5) * (rad + 1.5)) return true; const f = a * fx + b * fy + d * fz, h = Math.sqrt(Math.max(0, l2 - f * f)); return h * cl - f * sl < rad; };
    const put = (L, S, i, n) => { n = Math.min(n, L.max - L.n); if (n <= 0) return; const o = L.n; L.M.array.set(S.M.subarray(i * 16, (i + n) * 16), o * 16); L.at.iLp.array.set(S.P.subarray(i * 4, (i + n) * 4), o * 4); L.at.iLc.array.set(S.C.subarray(i * 3, (i + n) * 3), o * 3); L.at.iAmb.array.set(S.A.subarray(i * 3, (i + n) * 3), o * 3); L.n += n; };
    for (const i of this.list) if (see(tr.x[i], tr.y[i], tr.z[i], tr.r[i])) put(tr.set[i], tr, i, 1); for (const t of G) if (see(t.x, t.y, t.z, 3.4)) put(this.tset['9a'], t, 0, t.n);
    for (const k in this.tset) { const L = this.tset[k], n = L.n; for (const m of L.m) { m.count = n; m.visible = n > 0; } if (n) for (const a of [L.M, L.at.iLp, L.at.iLc, L.at.iAmb]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } } this.warm = false;
  }
  // ---- 하늘 ----
  buildSky() {
    const m = this.sky = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: { uTime: U.uTime, uFlash: U.uFlash, uN: U.uN }, vertexShader: 'varying vec3 d; void main(){ d=normalize(position); vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z=p.w*.999999; }', fragmentShader: `varying vec3 d; uniform float uTime,uFlash;
      uniform sampler2D uN; float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return textureLod(uN,(i+f+.5)/256.,0.).r; } float fb(vec2 p){ float a=0.,w=.5; for(int i=0;i<${this.q.nl > 6 ? 6 : 5};i++){ a+=w*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; w*=.5; } return a; }
      void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 md=normalize(vec3(.42,.36,-.62)); float mu=dot(v,md);
        vec3 c=mix(vec3(.020,.026,.048),vec3(.0032,.0055,.0135),pow(clamp(y*1.7,0.,1.),.55)); float city=exp(-y*7.5)*(.65+.35*v.z); c+=vec3(.125,.072,.036)*city*.85;
        vec2 p=v.xz/(y+.13)*1.05+uTime*vec2(.006,.003); float f=fb(p+fb(p*1.9+uTime*.008)*.75), f2=fb(p*1.3+vec2(5.2,1.3)+.12*md.xz); float cl=smoothstep(.42,.80,f), edge=smoothstep(.8,.42,f2);
        float s=step(.9986,h(floor(v.xz/(y+.35)*420.)))*(1.-cl)*smoothstep(.05,.4,y); c+=s*vec3(.35,.4,.5)*(.4+.6*h(floor(v.xz*300.)));
        float mo=smoothstep(.99925,.99942,mu), hl=pow(max(mu,0.),900.)*.35+pow(max(mu,0.),70.)*.045+pow(max(mu,0.),9.)*.012; vec2 mt=(v.xz-md.xz)*70.; vec3 moon=vec3(1.5,1.42,1.25)*(.72+.42*n(mt*2.2+3.)); c+=(moon*mo+hl*vec3(.75,.85,1.))*(1.-cl*.86);
        vec3 cc=mix(vec3(.010,.013,.022),vec3(.052,.050,.058),edge)+vec3(.085,.052,.030)*exp(-y*3.6)*.6+vec3(.30,.33,.40)*pow(max(mu,0.),14.)*.20*edge; c=mix(c,cc,cl*.92); c+=uFlash*vec3(.55,.62,.85)*(.25+cl*f2*1.5)*smoothstep(-.1,.3,y); if(v.y<0.) c=mix(c,vec3(.012,.012,.016),smoothstep(0.,-.08,v.y)); gl_FragColor=vec4(c,1.); }` });
    const s = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m); s.frustumCulled = false; s.renderOrder = 3; this.scene.add(s);
    const n = 900, P = new Float32Array(n * 3), C = new Float32Array(n * 3), R = rnd(3); for (let i = 0; i < n; i++) { const a = Math.PI + R() * Math.PI + (R() - .5) * .9, r = 480 + R() * 330; P[i * 3] = Math.cos(a) * r; P[i * 3 + 1] = -26 + R() * R() * 58; P[i * 3 + 2] = -Math.sin(a) * r; const w = R(), k = .5 + R() * 2.6; C[i * 3] = k * (w < .7 ? 1 : .6); C[i * 3 + 1] = k * (w < .7 ? .66 : .8); C[i * 3 + 2] = k * (w < .7 ? .32 : 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); const pt = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.1, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); pt.frustumCulled = false; this.scene.add(pt);
  }
  // ---- 비 ----
  buildRain() {
    const n = this.rainN = this.q.rain, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4), R = rnd(9); for (let i = 0; i < a.length; i++) a[i] = R(); g.setAttribute('s', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const rc = this.geo.rects.slice(0, 24); this.rain = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: 2, uniforms: { uTime: U.uTime, uLw: { value: null }, uLc: U.uLc, uA: { value: 1 }, uFlash: U.uFlash, uR: { value: rc.map(r => new THREE.Vector4(r.x0 - .9, -r.y1 - .9, r.x1 + .9, -r.y0 + .9)) }, uH: { value: rc.map(r => this.S.b[r.b].h) } }, vertexShader: `attribute vec4 s; varying float k; varying vec3 c; varying vec2 q; uniform float uTime,uA,uFlash; uniform vec4 uLw[${NL}]; uniform vec3 uLc[${NL}]; uniform vec4 uR[${rc.length}]; uniform float uH[${rc.length}];
      void main(){ vec3 box=vec3(30.,15.,30.), v=vec3(1.1,-(13.+s.w*5.),.7); vec3 p=vec3(s.x,s.y,s.z)*box+v*uTime; p=mod(p-cameraPosition+box*.5,box)-box*.5+cameraPosition; k=1.; for(int i=0;i<${rc.length};i++) if(p.x>uR[i].x&&p.x<uR[i].z&&p.z>uR[i].y&&p.z<uR[i].w&&p.y<uH[i]) k=0.;
        c=vec3(.010,.013,.020)+uFlash*vec3(.3,.34,.42); for(int i=0;i<${NL};i++){ vec3 l=uLw[i].xyz-p; float d2=dot(l,l); vec3 vd=normalize(p-cameraPosition); c+=uLc[i]*uLw[i].w/(d2+1.)*(.05+.22*pow(max(dot(vd,normalize(l)),0.),6.)); }
        vec3 up=normalize(-v), sd=normalize(cross(up,p-cameraPosition)); float d=length(p-cameraPosition); p+=up*position.y*(.34+.25*s.w)+sd*position.x*(.0045+d*.0007); q=position.xy; k*=uA*smoothstep(.4,1.4,d); if(k<.01) gl_Position=vec4(2.,2.,2.,1.); else gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: 'varying float k; varying vec3 c; varying vec2 q; void main(){ gl_FragColor=vec4(c*2.6*clamp(k,0.,1.)*clamp(1.-q.y,0.,1.)*clamp(1.-4.*q.x*q.x,0.,1.),1.); }' })); this.rain.frustumCulled = false; this.rain.renderOrder = 8; this.scene.add(this.rain);
  }
  // ---- 손전등 광원 ----
  buildLights() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 126); g.addColorStop(0, '#ffffff'); g.addColorStop(.18, '#f4f4f0'); g.addColorStop(.34, '#a8a8a4'); g.addColorStop(.42, '#b4b4b0'); g.addColorStop(.62, '#5c5c58'); g.addColorStop(.88, '#2a2a28'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); x.globalAlpha = .06; for (let i = 0; i < 9; i++) { x.strokeStyle = i % 2 ? '#000' : '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(128 + (i % 3) * 3, 128, 22 + i * 11, 0, 7); x.stroke(); }
    const ck = A.tex(c, { clamp: true, srgb: true }); this.sp = []; const q = this.q; for (let i = 0; i < q.spots; i++) { const l = new THREE.SpotLight(0xffffff, 0, 46, i ? .46 : .45, .45, 1); l.map = i ? null : ck; if (q.shadow && (i || q.own)) { l.castShadow = true; l.shadow.mapSize.setScalar(i ? q.shadow / 2 : q.shadow); l.shadow.camera.near = .15; l.shadow.bias = -.0012; l.shadow.normalBias = .03; l.shadow.autoUpdate = false; l.shadow.radius = 2.5; } this.scene.add(l, l.target); this.sp.push(l); }
  }
  // 다른 사람 손전등의 원뿔 빛 (멀리서도 보인다)
  buildCones() {
    this.coneG = new THREE.ConeGeometry(1, 1, 40, 1, true); this.coneG.translate(0, -.5, 0); this.coneG.rotateX(Math.PI / 2); this.cones = [];
  }
  cone(i) { let c = this.cones[i]; if (!c) { c = this.cones[i] = new THREE.Mesh(this.coneG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending, uniforms: { col: { value: new THREE.Color() }, a: { value: 1 }, uTime: U.uTime }, vertexShader: 'varying vec3 w,n; varying float l; void main(){ l=-position.z; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; n=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*p; }', fragmentShader: 'varying vec3 w,n; varying float l; uniform vec3 col; uniform float a; void main(){ vec3 v=normalize(cameraPosition-w); float f=pow(abs(dot(v,normalize(n))),2.2); gl_FragColor=vec4(col*a*f*pow(1.-l,1.8)/(l*3.2+.10),1.); }' })); c.renderOrder = 7; c.frustumCulled = false; this.scene.add(c); } return c; }
  // ---- 매 프레임 ----
  update(cam, dt, t) {
    U.uTime.value = t; const c = cam.position; this.eye = c; const px = c.x, py = -c.z, b = this.geo.building(px, py), inb = b && c.y < this.S.b[b.b].h ? b.b : null, moved = this.cull.inside !== inb; this.inside = this.cull.inside = inb; U.uViewInv.value.copy(cam.matrixWorld); if (moved) this.cull.lp = null;
    const mv = this.cull.move(c); if (mv) { this.doorDirty = true; this.open && this.updateDoors(0, this.open); }
    // 가까운 등: 고르는 일은 초당 10번, 위치 변환은 매 프레임
    this.lw = this.lw || Array.from({ length: NL }, () => new THREE.Vector4()); this.lt = (this.lt || 0) - dt; if (this.lt <= 0 || moved || !this.near) {
      this.lt = .1; const L = []; for (const l of this.lamps) { if (inb ? l.b !== inb && l.b !== 'ext' : l.b !== 'ext' && l.i < 1.5) continue; const d = l.v.distanceToSquared(c); if (d > 3600) continue; L.push([d / Math.max(l.i, .5) + d * .05, l, d]); } L.sort((a, b) => a[0] - b[0]); const cut = L.length > NL ? L[NL][0] : 1e9; this.near = L.slice(0, NL).map(e => [e[1], Math.min(1, Math.max(0, (cut - e[0]) / (cut * .25 + 1e-6))) * Math.min(1, (3600 - e[2]) / 900)]);
    }
    for (let i = 0; i < NL; i++) { const e = this.near[i], o = this.lw[i], v = U.uLp.value[i]; if (!e) { o.set(0, -999, 0, 0); v.set(0, -999, 0, 0); continue; } const l = e[0], I = l.i * e[1] * this.pow[l.b].value; o.set(l.v.x, l.v.y, l.v.z, Math.min(I, l.b === 'ext' ? 40 : 14) * (l.b === 'ext' ? 1 : inb ? .35 : 0)); p3.copy(l.v).applyMatrix4(cam.matrixWorldInverse); v.set(p3.x, p3.y, p3.z, I); U.uLc.value[i].set(l.c[0], l.c[1], l.c[2]); }
    this.rain.material.uniforms.uLw.value = this.lw; this.rain.visible = this.q.rain > 0; this.updateTrees(cam, mv);
  }
}
