// 렌더러·장면·후처리를 묶고 화질을 관리한다
import * as THREE from 'three';
import * as A from './assets.js';
import { Geo, Probes } from './geo.js';
import { World, V } from './world.js';
import { Post } from './post.js';
import { U, tune } from './materials.js';
// mpx: 3차원 장면을 그리는 픽셀 수 상한(백만), out: 화면에 내보내는 픽셀 수 상한, nl: 하이라이트 등 수, lod: 작은 부품을 그릴 거리 배율, shR: 그림자를 만들 거리, own: 내 손전등도 그림자를 만든다
export const QUALITY = {
  high: { nl: 12, tex: 1024, aniso: 8, msaa: 4, ssr: 22, soft: true, shadow: 1536, own: true, spots: 3, shR: 34, rain: 5200, treeNear: 44, treeMid: 130, bush: 60, grass: 26, inner: 60, lod: 1.7, actor: [9, 24], dpr: 1.5, mpx: 2.3, out: 2.8, name: '높음' },
  mid: { nl: 7, tex: 1024, ntex: 512, aniso: 2, msaa: 0, ssr: 10, ssrR: .46, shiny: .7, shadow: 1024, own: false, spots: 2, shR: 24, rain: 2200, treeNear: 20, treeMid: 70, bush: 38, grass: 16, inner: 34, lod: .95, actor: [6, 16], dpr: 1.25, mpx: .92, out: 1.6, name: '보통' },
  low: { nl: 5, tex: 512, aniso: 2, msaa: 0, ssr: 0, shiny: .6, shadow: 0, own: false, spots: 1, shR: 20, rain: 900, treeNear: 10, treeMid: 45, bush: 22, grass: 9, inner: 20, lod: .6, actor: [3.4, 10], dpr: 2, mpx: .46, out: .95, name: '낮음' },
};
// 느린 기기에서 내려가는 단계: [해상도 배율, 효과 단계]. 셰이더나 버퍼를 다시 만들지 않아 멈추지 않는다
const STEPS = [[1, 0], [.9, 0], [.81, 0], [.73, 1], [.66, 1], [.59, 2], [.53, 2], [.47, 3], [.42, 3]], BUDGET = 11.5;      // BUDGET: 60프레임을 지키기 위한 그래픽카드 시간(ms)
const gpuRaw = r => { try { const g = r.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return String(x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)); } catch { return ''; } };
export const isSoft = n => /swiftshader|llvmpipe|basic render|software/i.test(n);
export const gpuName = n => { if (isSoft(n)) return '없음 (CPU로 그리는 중)'; const m = n.match(/^ANGLE \([^,]*, *(.*)\)$/); if (m) n = m[1]; return n.replace(/^ANGLE Metal Renderer: /, '').replace(/,.*$/, '').replace(/ *\(0x[0-9a-f]+\)/i, '').replace(/ *(Direct3D|OpenGL|Vulkan|vs_).*$/i, '').trim().slice(0, 60); };
export class Engine {
  constructor(canvas, qname) {
    this.q = { ...QUALITY[qname] }; this.qname = qname; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = !!this.q.shadow; r.shadowMap.type = this.q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; r.info.autoReset = false; if (r.capabilities.maxTextureSize < 4096) this.q.tex = 512; tune(this.q);
    this.cam = new THREE.PerspectiveCamera(74, 1, .05, 1400); this.t = 0; this.exp = 1; this.flash = 0; this.fogK = 1; this.nextFlash = 14; this.fn = 0; this.step = 0; this.pf = { n: 0, s: 0, good: 0, cap: 0, wait: 0, g: [], ms: 16, cpu: 0, gpu: 0 }; { const n = gpuRaw(r); this.gpu = gpuName(n); this.soft = isSoft(n); }
    const g = r.getContext(); this.tq = g.getExtension('EXT_disjoint_timer_query_webgl2'); this.qs = []; this.qf = [];
  }
  async load() {
    const [S, hp] = await Promise.all([A.json('scene.json'), A.rawPixels('height.png')]); this.S = S; this.geo = new Geo(S, hp.data, hp.width, hp.height); this.pr = new Probes(S);
    await Promise.all([...Object.keys(S.b), 'ext'].map(async k => { const d = await A.rawPixels(`pr_${k}.png`); this.pr.set(k, d.data, d.width, d.height); }));
    this.w = new World(this.q); [this.w.mask, this.w.mask2] = await Promise.all([A.rawPixels('ground_mask.png'), A.rawPixels('ground_mask2.png')]); await this.w.load(S, this.geo, this.pr, this.r); this.post = new Post(this.r, this.q); this.w.scene.add(this.cam); this.resize(); this.setStep(this.step, true);
  }
  resize() { // 화면(canvas) 크기는 고정하고 장면만 단계에 맞춰 작게 그려 키운다
    const w = innerWidth, h = innerHeight, q = this.q, o = Math.min(devicePixelRatio || 1, q.dpr, Math.sqrt(q.out * 1e6 / (w * h))); this.out = [Math.round(w * o), Math.round(h * o)]; this.base = Math.min(o, Math.sqrt(q.mpx * 1e6 / (w * h))); this.css = [w, h];
    this.r.setPixelRatio(1); this.r.setSize(...this.out, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.post) { this.post.reset(); this.post.C.asp.value = w / h; this.fit(); } if (this.w) this.w.tpos = null;
  }
  fit() { const [w, h] = this.css, m = this.base, d = Math.min(m, Math.max(m * STEPS[this.step][0], Math.sqrt(140000 / (w * h)))); this.post.resize(w * d, h * d); }
  // 단계 바꾸기. 효과 1: 작은 부품 거리 줄임, 2: 바닥 반사 끄고 비·풀 줄임, 3: 그림자 끔
  setStep(i, force) { i = Math.max(0, Math.min(STEPS.length - 1, i)); if (i === this.step && !force) return; const f0 = this.fx; this.step = i; const f = STEPS[i][1], w = this.w, q = this.q; this.fx = f; this.fit(); if (f === f0 && !force) return; this.post.noSSR = f > 1; w.cull.lod = q.lod * [1, .85, .7, .6][f]; w.cull.lp = null; w.tpos = null; w.rain.geometry.instanceCount = Math.round(q.rain * [1, .8, .5, .4][f]); w.grassR = q.grass * [1, 1, .6, 0][f]; w.sp.forEach(l => { l.shadow.intensity = f > 2 ? 0 : 1; }); }
  // 필요한 배율에 가장 가까운 단계 (비용은 픽셀 수, 즉 배율의 제곱에 비례한다고 본다)
  stepFor(k) { const t = STEPS[this.step][0] * k; let i = STEPS.findIndex(a => a[0] <= t + .005); return i < 0 ? STEPS.length - 1 : i; }
  // 화질 자동 조절 (ms: 이번 프레임 시간). 그래픽카드 시간을 직접 재서 한 번에 맞는 단계로 간다. 못 재는 브라우저는 프레임 시간으로 어림한다
  adapt(ms) {
    const p = this.pf, now = performance.now(), last = STEPS.length - 1, s = this.step; p.ms += (Math.min(ms, 200) - p.ms) * .08; if (p.wait > 0) { p.wait--; p.g.length = 0; p.n = p.s = 0; return; }
    if (p.g.length >= 8) { const a = p.g.splice(0).sort((x, y) => x - y), g = a[a.length >> 1]; p.gpu = g; p.seen = now;
      if (g > BUDGET * 1.2 && s < last) { this.setStep(Math.max(s + 1, this.stepFor(Math.sqrt(BUDGET * .92 / g)))); p.good = 0; p.wait = 6; p.cap = now + 4000; }
      else if (s > 0 && now > p.cap && g * (STEPS[s - 1][0] / STEPS[s][0]) ** 2 < BUDGET * .86) { if (++p.good >= 4) { p.good = 0; this.setStep(s - 1); p.wait = 6; p.cap = now + 1500; } } else p.good = 0;
    }
    if (p.seen && now - p.seen < 3000) return s !== this.step; p.s += ms; if (++p.n < 30) return; const a = p.s / p.n; p.n = p.s = 0;
    if (s === last && p.was && a > p.was * .94) { const f = p.from; p.was = 0; p.tgt = a * 1.2; p.cap = now + 90000; this.setStep(f); p.wait = 8; return f !== s; }   // 끝까지 낮췄는데도 그대로면 화질 탓이 아니다 (절전 모드의 30프레임 제한 등)
    if (a > (p.tgt || 21)) { p.good = 0; if (p.up) { p.cap = now + 60000; p.up = 0; } if (s < last) { if (!p.was) { p.was = a; p.from = s; } this.setStep(s + (a > 60 ? 4 : a > 34 ? 3 : 1)); p.wait = 8; } }
    else { p.up = p.was = 0; if (a < 17.6 && s > 0 && now > p.cap && ++p.good >= 12) { p.good = 0; p.up = 1; this.setStep(s - 1); p.wait = 8; } }
    return s !== this.step;
  }
  // 그래픽카드가 이번 프레임을 그리는 데 쓴 시간 재기
  time(run) {
    const t = this.tq, g = this.r.getContext(), Q = this.qs; if (!t) return run();
    const bad = g.getParameter(t.GPU_DISJOINT_EXT); while (Q.length && g.getQueryParameter(Q[0][0], g.QUERY_RESULT_AVAILABLE)) { const [x, st] = Q.shift(), v = g.getQueryParameter(x, g.QUERY_RESULT) / 1e6; this.qf.push(x); if (!bad && v > .05 && v < 1000 && st === this.step) this.pf.g.push(v); }
    if (Q.length > 5) return run(); const q = this.qf.pop() || g.createQuery(); g.beginQuery(t.TIME_ELAPSED_EXT, q); try { run(); } finally { g.endQuery(t.TIME_ELAPSED_EXT); Q.push([q, this.step]); }
  }
  // 시작 전에 무거운 장면을 몇 번 그려 보고 알맞은 단계를 고른다
  probe() {
    const g = this.r.getContext(), px = new Uint8Array(4), { w, cam } = this; V(4, -39, 4.4, cam.position); cam.lookAt(V(-6, 0, 9)); cam.updateMatrixWorld(); const one = () => { const a = performance.now(); w.cull.begin(); w.update(cam, .016, 1); this.post.render(w.scene, cam); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return performance.now() - a; };
    for (let k = 0; k < 4; k++) { one(); one(); const t = Math.min(one(), one(), one()); this.pf.first = this.pf.first || t; if (t < BUDGET * 1.35 || this.step >= STEPS.length - 1) break; this.setStep(Math.max(this.step + 1, this.stepFor(Math.sqrt(BUDGET * 1.2 / t)))); }
  }
  // 불러오는 동안 모든 셰이더·버퍼·텍스처를 미리 그래픽 장치에 올린다: 놀이 중에 처음 보는 것 때문에 멈추지 않게
  async warm(extra) {
    const { w, cam, r, post } = this, C = w.cull, tmp = new THREE.Group(); w.scene.add(tmp); for (const o of extra) tmp.add(o); for (const k in w.parts) if (!/^(cap|door|gate|cage|doll)/.test(k)) tmp.add(w.single(k)); for (let i = 0; i < 4; i++) w.cone(i).visible = true;
    V(-3.9, -40, 1.75, cam.position); cam.lookAt(V(6, -20, 4)); cam.updateMatrixWorld(); C.all = true; w.warm = true; tmp.position.set(-3.9, 1, 37); w.update(cam, .016, 0); w.updateDoors(1, new Uint8Array(this.S.doors.length)); w.sp.forEach(l => { l.intensity = 1; l.position.copy(cam.position); l.target.position.set(0, 1, 0); l.target.updateMatrixWorld(); });
    for (const k in w.tset) for (const m of w.tset[k].m) { m.visible = true; if (!m.count) m.count = 1; }
    r.setRenderTarget(post.rt); try { await Promise.race([r.compileAsync(w.scene, cam), new Promise(f => setTimeout(f, 20000))]); } catch {} r.shadowMap.needsUpdate = true; for (const l of w.sp) l.shadow.needsUpdate = true; post.render(w.scene, cam); r.getContext().flush();
    tmp.removeFromParent(); for (const c of w.cones) c.visible = false; C.all = false; C.lp = null; w.tpos = null; w.near = null; w.doorDirty = true; w.sp.forEach(l => { l.intensity = 0; }); w.warm = true; this.probe(); this.pf.wait = 20;
  }
  // 반지름 r인 물체가 화면에 걸리는가
  sees(p, r) { const e = this.cam.matrixWorld.elements, c = this.cam.position, x = p.x - c.x, y = p.y - c.y, z = p.z - c.z, l2 = x * x + y * y + z * z; if (l2 < r * r * 2) return true; const f = -(x * e[8] + y * e[9] + z * e[10]), lim = Math.atan(Math.tan(this.cam.fov * Math.PI / 360) * Math.hypot(1, this.cam.aspect)) + .05; return Math.sqrt(Math.max(0, l2 - f * f)) * Math.cos(lim) - f * Math.sin(lim) < r; }
  // spots: [{p:Vector3, d:Vector3, i:세기, c:[r,g,b], cone:bool, me:bool}]
  frame(dt, spots = []) {
    const t0 = performance.now(); this.t += dt; this.fn++; const { w, cam, post } = this; cam.updateMatrixWorld(); w.cull.begin(); w.update(cam, dt, this.t);
    // 번개
    this.nextFlash -= dt; if (this.nextFlash < 0) { this.nextFlash = 22 + Math.random() * 40; this.fl = .9; this.onThunder && this.onThunder(); } if (this.fl > 0) { this.fl -= dt; const f = this.fl; this.flash = Math.max(0, Math.sin(f * 40) * .5 + .5) * f * f * 1.5; } else this.flash = 0; U.uFlash.value = this.flash;
    // 노출 적응
    const px = cam.position.x, py = -cam.position.z, L = this.pr.lum(w.inside || 'ext', px, py) * (w.inside ? w.pow[w.inside].value : 1), te = Math.min(2.6, Math.max(.95, 1.55 / Math.pow(L + .10, .33))); this.exp += (te - this.exp) * Math.min(1, dt * 1.6); const C = post.C; C.expo.value = this.exp; C.uFog.value.set(w.inside ? .004 : .0058, w.inside ? .0024 : .0030, .0075, 0); C.uLw.value = w.lw;
    // 손전등. 그림자는 내 것만 매 프레임, 남의 것은 한 프레임씩 건너뛴다
    const cp = cam.position; spots.sort((a, b) => (b.me ? 1e9 : 0) - (a.me ? 1e9 : 0) || a.p.distanceToSquared(cp) - b.p.distanceToSquared(cp));
    for (let i = 0; i < w.sp.length; i++) { const l = w.sp[i], s = spots[i], d = s ? s.p.distanceTo(cp) : 99, on = s && (s.me || d < 48); l.intensity = on ? s.i : 0; if (!on) { continue; } l.color.setRGB(...s.c); l.position.copy(s.p); l.target.position.copy(s.p).add(s.d); l.target.updateMatrixWorld(); l.updateMatrixWorld(); if (l.castShadow && l.shadow.intensity && (s.me || !l.shadow.map || (this.fn + i) % (d < 14 ? 2 : 4) === 0)) l.shadow.needsUpdate = true; }
    for (let i = 0; i < 4; i++) { const s = spots[i], u = C.uSp.value[i]; if (!s) { u.w = 0; continue; } u.set(s.p.x, s.p.y, s.p.z, s.me ? s.i * .03 : s.i * .40); C.uSd.value[i].set(s.d.x, s.d.y, s.d.z, s.me ? .84 : .87); C.uSc.value[i].set(...s.c); }
    this.r.info.reset(); this.time(() => post.render(w.scene, cam)); this.pf.cpu += (performance.now() - t0 - this.pf.cpu) * .08;
  }
}
export { V, THREE, U };
