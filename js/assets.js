// 파일 불러오기: 압축 메시(.bin), 텍스처, 캐릭터(GLB). 받은 바이트로 실제 진행률을 보여 준다.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
export const BASE = new URL('../assets/', import.meta.url).href;
export const progress = { got: 0, total: 1, label: '', on: null };
const tick = n => { progress.got += n; progress.on && progress.on(progress); };

// 모델은 글자(base64)로 저장되어 있다: 공개 링크로 들어온 사람도 받을 수 있게
const un64 = t => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(t).buffer; const b = atob(t), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o.buffer; };
export async function buf(path) { return /\.(bin|glb)$/.test(path) ? un64(new TextDecoder().decode(await raw(path + '.txt'))) : raw(path); }
async function raw(path) {
  for (let i = 0; ; i++) try {
    const r = await fetch(BASE + path); if (!r.ok) throw Error(path + ' ' + r.status);
    if (!r.body) { const b = await r.arrayBuffer(); tick(b.byteLength); return b; }
    const rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tick(value.length); }
    const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o.buffer;
  } catch (e) { if (i > 2) throw e; await new Promise(r => setTimeout(r, 500 * (i + 1))); }
}
export const json = async p => JSON.parse(new TextDecoder().decode(await buf(p)));
// webp 머리말에서 크기 읽기: 큰 그림을 통째로 풀지 않고 바로 줄여서 푼다 (휴대폰 메모리 절약)
function webpSize(b) { const v = new DataView(b); if (b.byteLength < 30 || v.getUint32(8) !== 0x57454250) return null; const t = v.getUint32(12); if (t === 0x56503820) return [v.getUint16(26, true) & 16383, v.getUint16(28, true) & 16383]; if (t === 0x5650384c) { const n = v.getUint32(21, true); return [(n & 16383) + 1, (n >> 14 & 16383) + 1]; } if (t === 0x56503858) return [(v.getUint32(24, true) & 0xffffff) + 1, (v.getUint32(27, true) & 0xffffff) + 1]; return null; }
let busy = 0; const line = []; const turn = async f => { if (busy >= 4) await new Promise(r => line.push(r)); busy++; try { return await f(); } finally { busy--; const r = line.shift(); r && r(); } };   // 한 번에 4장까지만 푼다
export async function image(path, size = 0) { const raw = await buf(path); return turn(() => decode(path, raw, size)); }
async function decode(path, raw, size) {
  const b = new Blob([raw], { type: path.endsWith('png') ? 'image/png' : 'image/webp' }), o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' }, wh = size && webpSize(raw); if (wh && wh[0] > size) { o.resizeWidth = size; o.resizeHeight = Math.round(wh[1] * size / wh[0]); o.resizeQuality = 'high'; }
  let im = await createImageBitmap(b, o); if (size && im.width > size) { const s = await createImageBitmap(im, { resizeWidth: size, resizeHeight: Math.round(im.height * size / im.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); im.close(); im = s; } return im;
}
export function pixels(im) { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height); }
export async function rawPixels(path) { const im = await createImageBitmap(new Blob([await buf(path)], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); return pixels(im); }
export function tex(im, o = {}) {
  const t = new THREE.Texture(im); t.flipY = false; t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = o.aniso || 1; t.minFilter = o.nomip ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.generateMipmaps = !o.nomip; t.needsUpdate = true; if (im && im.close) t.onUpdate = () => im.close(); return t;
}

// ---- 압축 메시 해제 (형식은 blender/pack.py) ----
export async function gunzip(b) { const u = new Uint8Array(b); if (u[0] !== 0x1f || u[1] !== 0x8b) return b; return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
export async function mesh(path) {
  const raw = await gunzip(await buf(path)), hl = new DataView(raw).getUint32(0, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hl))), out = [];
  for (const h of J) {
    const B = new Uint8Array(raw, 4 + hl + h.o, h.l), n = h.n; let o = 0;
    const u16 = c => { const r = new Uint16Array(n * c), N = n * c; for (let k = 0; k < c; k++) { let v = 0; for (let i = 0; i < n; i++) { const j = o + k * n + i, z = B[j] | B[j + N] << 8; v = (v + ((z >>> 1) ^ -(z & 1))) & 65535; r[i * c + k] = v; } } o += N * 2; return r; };
    const u8 = c => { const r = new Uint8Array(n * c); for (let k = 0; k < c; k++) { let v = 0; for (let i = 0; i < n; i++) { const z = B[o + k * n + i]; v = (v + ((z >>> 1) ^ -(z & 1))) & 255; r[i * c + k] = v; } } o += n * c; return r; };
    const p = u16(3), nr = u8(3), uv = u16(2), t = u8(3), lm = h.lm ? u16(2) : null, lit = h.lit ? u8(3) : null, P = new Float32Array(n * 3), U = new Float32Array(n * 2), N4 = new Int8Array(n * 4), T4 = new Uint8Array(n * 4), L4 = lit && new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { P[i * 3 + k] = h.p[k] + p[i * 3 + k] / 65535 * h.p[3 + k]; N4[i * 4 + k] = nr[i * 3 + k] << 24 >> 24; T4[i * 4 + k] = t[i * 3 + k]; if (L4) L4[i * 4 + k] = lit[i * 3 + k]; }
      U[i * 2] = h.u[0] + uv[i * 2] / 65535 * h.u[2]; U[i * 2 + 1] = h.u[1] + uv[i * 2 + 1] / 65535 * h.u[3];
    }
    const Q = h.q * 4, I = new Uint32Array(h.q * 6); let v = 0, m = 0; const q = [0, 0, 0, 0], K = h.c && h.c.length, c = K && { n: K, s: new Uint32Array(K), c: new Uint32Array(K), x: new Float32Array(K), y: new Float32Array(K), z: new Float32Array(K), r: new Float32Array(K), d0: Float32Array.from(h.c, a => a[1]), d1: Float32Array.from(h.c, a => a[2]) }; let ck = -1, end = 0, m0 = 0; const L = [0, 0, 0, 0, 0, 0];
    const close = () => { if (ck < 0) return; c.s[ck] = m0; c.c[ck] = m - m0; c.x[ck] = (L[0] + L[3]) / 2; c.y[ck] = (L[1] + L[4]) / 2; c.z[ck] = (L[2] + L[5]) / 2; c.r[ck] = Math.hypot(L[3] - L[0], L[4] - L[1], L[5] - L[2]) / 2; };
    for (let i = 0; i < Q; i++) { if (K && i === end) { close(); end += h.c[++ck][0] * 4; m0 = m; L[0] = L[1] = L[2] = 1e9; L[3] = L[4] = L[5] = -1e9; } const z = B[o + i] | B[o + Q + i] << 8 | B[o + 2 * Q + i] << 16; v += (z >>> 1) ^ -(z & 1); q[i & 3] = v; if (K) for (let k = 0; k < 3; k++) { const e = P[v * 3 + k]; if (e < L[k]) L[k] = e; if (e > L[k + 3]) L[k + 3] = e; } if ((i & 3) === 3) { if (q[0] !== q[1] && q[1] !== q[2]) { I[m++] = q[0]; I[m++] = q[1]; I[m++] = q[2]; } if (q[2] !== q[3] && q[3] !== q[0]) { I[m++] = q[0]; I[m++] = q[2]; I[m++] = q[3]; } } }
    if (K) close(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N4, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('tint', new THREE.BufferAttribute(T4, 4, true));
    if (lm) g.setAttribute('lmuv', new THREE.BufferAttribute(lm, 2, true)); if (L4) g.setAttribute('lit', new THREE.BufferAttribute(L4, 4, true)); g.setIndex(new THREE.BufferAttribute(I.slice(0, m), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); out.push({ name: h.name, mat: h.mat, geo: g, chunks: c || null, kind: lm ? 'lm' : L4 ? 'lit' : 'dyn' });
  }
  return out;
}
// 페이지 보안 설정이 WASM을 막으면 느리지만 순수 JS 해제기를 쓴다. 그림은 blob을 fetch하지 않는 <img> 방식으로 읽는다.
let dec = null; MeshoptDecoder.ready.catch(() => {});
const decoder = () => dec ||= MeshoptDecoder.ready.then(() => MeshoptDecoder, async () => (await import('../vendor/meshopt_decoder_reference.js')).MeshoptDecoder);
export async function glb(path) { const l = new GLTFLoader(); l.setMeshoptDecoder(await decoder()); l.register(p => { p.textureLoader = new THREE.TextureLoader(p.options.manager); return { name: 'img' }; }); return l.parseAsync(await buf(path), ''); }
