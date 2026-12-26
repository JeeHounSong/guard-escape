// 재질: 물리 기반 재질에 구운 간접광(라이트맵·정점광), 주변 등 하이라이트, 젖은 노면, 화면 공간 반사를 얹는다
import * as THREE from 'three';
import * as A from './assets.js';
export let NL = 12;                                // 하이라이트용 등 개수 (화질마다 다르다)
let SN = 22, SR = .62, SHINY = 2, FINE = true, GS = 1024;   // 반사 탐색 걸음 수, 반사를 찾을 거칠기 한계, 등 반짝임을 계산할 거칠기 한계
export const U = {                                // 모든 재질이 공유하는 값
  uLp: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, -999, 0, 0)) }, uLc: { value: Array.from({ length: NL }, () => new THREE.Vector3(1, 1, 1)) },
  uTime: { value: 0 }, uFlash: { value: 0 }, uWet: { value: 1 }, uPrev: { value: null }, uPrevVP: { value: new THREE.Matrix4() }, uSSR: { value: 0 }, uNF: { value: new THREE.Vector2(.06, 1200) }, uRes: { value: new THREE.Vector2(1, 1) }, uViewInv: { value: new THREE.Matrix4() }, uFrame: { value: 0 }, uN: { value: noiseTex() },
};
// 값 잡음을 매번 계산하지 않고 256칸 무작위 표에서 읽는다 (g는 r을 (37,17)만큼 민 것: 3차원 잡음을 한 번에 읽기 위해)
function noiseTex() { const n = 256, d = new Uint8Array(n * n * 4); let s = 1234567; const r = new Uint8Array(n * n).map(() => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0; return (s ^ s >>> 13) >>> 8 & 255; }); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 4; d[k] = r[j * n + i]; d[k + 1] = r[(j + 17 & 255) * n + (i + 37 & 255)]; d[k + 3] = 255; } const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
// 화질에 맞춰 셰이더를 만든다: 재질을 만들기 전에 한 번 부른다
export function tune(q) {
  NL = q.nl; SN = q.ssr || 1; SR = q.ssrR || .62; SHINY = q.shiny || 2; FINE = !!q.soft; GS = Math.min(q.tex, 1024); U.uLp.value = Array.from({ length: NL }, () => new THREE.Vector4(0, -999, 0, 0)); U.uLc.value = Array.from({ length: NL }, () => new THREE.Vector3(1, 1, 1));
  if (!q.soft) { const k = 'shadowmap_pars_fragment', s = THREE.ShaderChunk[k], a = s.indexOf('vec2 texelSize'), b = s.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'); if (a > 0 && b > a) THREE.ShaderChunk[k] = s.slice(0, a) + `vec2 texelSize = vec2( 1.0 ) / shadowMapSize, uv = shadowCoord.xy, f = fract( uv * shadowMapSize - 0.5 ); uv -= f * texelSize; float z = shadowCoord.z;
      shadow = mix( mix( texture2DCompare( shadowMap, uv, z ), texture2DCompare( shadowMap, uv + vec2( texelSize.x, 0.0 ), z ), f.x ), mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texelSize.y ), z ), texture2DCompare( shadowMap, uv + texelSize, z ), f.x ), f.y );\n` + s.slice(b); }   // 그림자 한 점에 17번 읽던 것을 4번으로
}
const one = { value: 1 };
export const TEXED = ['asphalt', 'bark', 'brick', 'ceiling', 'concrete', 'fabric', 'grass', 'granite', 'ground', 'gymfloor', 'metal', 'paintwall', 'paving', 'plaster', 'roofgreen', 'rooftile', 'rubber', 'rubble', 'rust', 'sand', 'terrazzo', 'tile', 'turf', 'wood'];
const PLAIN = { chrome: [.22, 1], steel: [.35, 1], plastic: [.45, 0], leather: [.42, 0], ceramic: [.14, 0], stone: [.35, 0], cloth: [.92, 0], cork: [.95, 0], cardboard: [.92, 0], mirror: [.06, 1], glass2: [.06, .2], paintcar: [.20, .15], paint: [.7, 0], leaf: [.75, 0], winD: [.05, .1], tubeoff: [.4, 0] };
// 텍스처 없는 재질은 한 재질로 합쳐 그린다: 번호를 정점(tint.a)에 적고 셰이더가 표에서 거칠기·금속성을 찾는다
export const PLAINS = Object.keys(PLAIN);
const PTAB = () => { const c = n => new THREE.Color(n === 'winD' ? 0x8090a0 : n === 'glass2' ? 0x1a1e22 : 0xffffff), f = v => v.toFixed(4); return `const vec2 PR[${PLAINS.length}]=vec2[](${PLAINS.map(n => `vec2(${f(PLAIN[n][0])},${f(PLAIN[n][1])})`).join()}); const vec3 PC[${PLAINS.length}]=vec3[](${PLAINS.map(n => { const k = c(n); return `vec3(${f(k.r)},${f(k.g)},${f(k.b)})`; }).join()});\nflat varying vec2 vPR;`; };
const EMIT = { emW: 7, emR: 6, emG: 4, emB: 5, emY: 6, winL: 1.7 };
const METAL = { metal: .35, rust: .1 };
const FLOORS = new Set(['terrazzo', 'gymfloor', 'tile', 'groundmix']);
export const maps = {};

export async function loadTextures(q) {
  const size = q.tex, list = new Set(TEXED); const have = JSON.parse(new TextDecoder().decode(await A.buf('files.json')));
  await Promise.all([...list].filter(n => have['tex/' + n + '_c.webp']).map(async n => {
    const [c, m, r] = await Promise.all(['c', 'n', 'r'].map(k => A.image(`tex/${n}_${k}.webp`, k === 'r' ? size / 2 : k === 'n' ? q.ntex || size : size))); const o = { aniso: q.aniso };
    maps[n] = { c: A.tex(c, { ...o, srgb: true }), n: A.tex(m, o), r: A.tex(r, o), im: [c, m, r] };
  }));
  maps.atlas = A.tex(await A.image('atlas.webp', q.tex < 1024 ? 2048 : 4096), { srgb: true, aniso: q.aniso, clamp: true });
  maps.leaves = A.tex(await A.image('leaves.webp', q.tex < 1024 ? 1024 : 2048), { srgb: true, aniso: 4, clamp: true });
  maps.mask = A.tex(await A.image('ground_mask.png'), { clamp: true }); maps.mask2 = A.tex(await A.image('ground_mask2.png'), { clamp: true });
  // 지면 재질 배열: 0 아스팔트 1 보도블록 2 인조잔디 3 잔디 4 흙 5 석축
  const s = Math.min(size, 1024), L = ['asphalt', 'paving', 'turf', 'grass', 'ground', 'rubble'], ca = new Uint8Array(s * s * 4 * 6), na = new Uint8Array(s * s * 4 * 6), cv = document.createElement('canvas'); cv.width = cv.height = s; const x = cv.getContext('2d', { willReadFrequently: true });
  L.forEach((n, i) => { const [c, m, r] = maps[n].im, g = im => { x.drawImage(im, 0, 0, s, s); return x.getImageData(0, 0, s, s).data; }; ca.set(g(c), i * s * s * 4); const a = g(m), b = g(r), o = i * s * s * 4; for (let k = 0; k < s * s; k++) { na[o + k * 4] = a[k * 4]; na[o + k * 4 + 1] = a[k * 4 + 1]; na[o + k * 4 + 2] = b[k * 4]; na[o + k * 4 + 3] = 255; } });
  for (const [k, d, cs] of [['gc', ca, THREE.SRGBColorSpace], ['gn', na, THREE.NoColorSpace]]) { const t = new THREE.DataArrayTexture(d, s, s, 6); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = q.aniso; t.colorSpace = cs; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; }; maps[k] = t; } for (const n of list) if (maps[n]) maps[n].im = null;
  // 울타리 철망
  const w = document.createElement('canvas'); w.width = w.height = 128; const y = w.getContext('2d'); y.clearRect(0, 0, 128, 128); y.strokeStyle = '#fff'; y.lineWidth = 3; for (let i = -4; i < 9; i++) { y.beginPath(); y.moveTo(i * 32, 0); y.lineTo(i * 32 + 128, 128); y.moveTo(i * 32, 0); y.lineTo(i * 32 - 128, 128); y.stroke(); } maps.wire = A.tex(w, { aniso: q.aniso });
}

const VERT_HEAD = `
attribute vec4 tint; centroid varying vec3 vTint; varying vec3 vWP;
#ifdef LM
attribute vec2 lmuv; centroid varying vec2 vLm;
#endif
#ifdef LIT
attribute vec4 lit; centroid varying vec3 vLit;
#endif
#ifdef IAMB
attribute vec3 iAmb; centroid varying vec3 vIAmb;
#endif
#ifdef TREE
attribute vec4 iLp; attribute vec3 iLc; attribute vec3 iAmb; centroid varying vec3 vIAmb; varying vec4 vLp2; centroid varying vec3 vLc2; uniform float uTime;
#endif`;
const FRAG_HEAD = () => `
centroid varying vec3 vTint; varying vec3 vWP;
uniform vec4 uLp[${NL}]; uniform vec3 uLc[${NL}]; uniform float uFlash, uTime, uWet, uPow, uSSR, uFrame; uniform vec3 uAmb; uniform mat4 uViewInv; uniform sampler2D uN;
vec3 decL(vec3 c){ return max(exp2(c*14.-10.)-exp2(-10.),0.); }
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return textureLod(uN,(i+f+.5)/256.,0.).r; }
#ifdef LM
centroid varying vec2 vLm; uniform sampler2D uLm;
#endif
#ifdef LIT
centroid varying vec3 vLit;
#endif
#if defined(IAMB) || defined(TREE)
centroid varying vec3 vIAmb;
#endif
#ifdef TREE
varying vec4 vLp2; centroid varying vec3 vLc2;
#endif
#ifdef SSR
uniform highp sampler2D uPrev; uniform mat4 uPrevVP; uniform vec2 uRes;
float pz(vec2 uv){ return texelFetch(uPrev,ivec2(uv*uRes),0).a; }
vec4 ssr(vec3 p, vec3 r, float rough, float vz){           // 이전 프레임 화면에서 반사 찾기
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.618), g=${SN>16?'1.24':'1.42'}, t=.12+vz*.012, st=${SN>16?'.22+vz*.03':'.26+vz*.036'}, pt=t;
  for(int i=0;i<${SN};i++){
    vec3 q=p+r*(t+st*j*.9); vec4 c=uPrevVP*vec4(q,1.); if(c.w<=0.) break; vec2 uv=c.xy/c.w*.5+.5; if(any(greaterThan(abs(uv-.5),vec2(.499)))) break;
    float d=c.w-pz(uv);
    if(d>0.&&d<st*2.2+.25){ float a=pt,b=t+st*j*.9; for(int k=0;k<4;k++){ float m=(a+b)*.5; vec4 e=uPrevVP*vec4(p+r*m,1.); vec2 w=e.xy/e.w*.5+.5; if(e.w>pz(w)) {b=m;uv=w;} else a=m; }
      vec2 f=smoothstep(vec2(.5),vec2(.36),abs(uv-.5)); return vec4(min(textureLod(uPrev,uv,clamp(rough*9.+log2(1.+b*rough*3.)-1.,0.,5.)).rgb,vec3(3.5)),f.x*f.y*smoothstep(26.,16.,b)); }
    pt=t; t+=st; st*=g;
  } return vec4(0.);
}
#endif
#ifdef GROUND
uniform highp sampler2DArray uGC, uGN; uniform sampler2D uMask, uMask2;
#endif
float gWet=0., gPud=0.;`;
const GROUND_MAP = () => `
  vec3 gn0=normalize(cross(dFdx(vWP),dFdy(vWP))); if(gn0.y<0.) gn0=-gn0; vec2 wp=vWP.xz; vec2 muv=vec2((wp.x+215.)/430., (-wp.y+100.)/180.);
  vec3 sd=(texture2D(uMask,muv).rgb-.5)*8., se=(texture2D(uMask2,muv).rgb-.5)*8.; float nA=vn(wp*.35), nB=vn(wp*1.7+9.), nC=vn(wp*.09+3.); sd+=(nB-.5)*.12; se+=(nB-.5)*vec3(.03,.03,.5);
  float wR=smoothstep(-.04,.04,sd.r), wP=smoothstep(-.03,.03,sd.g)*(1.-wR), wC=smoothstep(-.02,.02,sd.b), wB=smoothstep(-.02,.02,se.r), wS=smoothstep(-.02,.02,se.g)*(1.-wR)*(1.-wP)*(1.-wB), wD=smoothstep(-.25,.35,se.b); float steep=smoothstep(.80,.66,gn0.y)*(1.-wR*.9)*step(-45.,-wp.y*-1.+999.); wR*=1.-wB; wP*=1.-wB; float rest=1.-clamp(wR+wP+wB+wS,0.,1.);
  float dirt=max(smoothstep(.42,.62,nA*.6+nB*.4)*.55,wD), wear=smoothstep(.9,0.,sd.r)*0.; 
  vec2 sx=abs(gn0.x)>abs(gn0.z)?vec2(vWP.z,vWP.y):vec2(vWP.x,vWP.y);
  vec2 gx=dFdx(wp), gy=dFdy(wp), sgx=dFdx(sx), sgy=dFdy(sx); vec4 cA=vec4(0.), cP=cA, cG=cA, cD=cA; vec3 nA_=vec3(0.), nP_=nA_, nG_=nA_, nD_=nA_;
  float gd=length(vViewPosition), nk=smoothstep(46.,30.,gd);   // nk: 요철을 읽을 거리
${FINE ? '' : '  float gl=log2(max(sqrt(length(gx)*length(gy)),max(length(gx),length(gy))*.35)*'+GS.toFixed(1)+');'}
  #define GT(t,p,s,i) ${FINE ? 'textureGrad(t,vec3((p)/s,i),gx/s,gy/s)' : 'textureLod(t,vec3((p)/s,i),gl-log2(s))'}
  #define GN(p,s,i) (nk>0.?mix(vec3(.5,.5,.82),GT(uGN,p,s,i).rgb,nk):vec3(.5,.5,.82))
  if(wR+wS>.002){ cA=GT(uGC,wp,4.,0.); nA_=GN(wp,4.,0.); } if(wP+wB>.002){ cP=GT(uGC,wp,2.,1.); nP_=GN(wp,2.,1.); }
  if(rest*(1.-dirt)>.002){ cG=GT(uGC,wp,2.4,3.); nG_=GN(wp,2.4,3.); } if(rest*dirt>.002||steep>.01){ cD=GT(uGC,wp,3.,4.); nD_=GN(wp,3.,4.); }
  vec4 col=cA*wR+cP*wP+mix(cG*vec4(.80,.78,.62,1.),cD,dirt)*rest; vec3 nrm=nA_*wR+nP_*(wP+wB)+mix(nG_,nD_,dirt)*rest;
  if(wS+wB>.002){ vec2 fw=(abs(gx)+abs(gy))*1.5+.006, j=abs(fract(wp/.6)-.5)*.6; float jt=1.-(1.-smoothstep(vec2(.3)-fw-.008,vec2(.3)-.004,j).x)*(1.-smoothstep(vec2(.3)-fw-.008,vec2(.3)-.004,j).y); float cl_=h12(floor(wp/.6)); col.rgb+=cP.rgb*vec3(1.32,.50,.34)*(.8+.4*h12(floor(wp/vec2(.2,.1))))*wB+vec3(.36,.355,.335)*(.80+.24*cl_+.3*(cA.g-.12))*(1.-.45*jt*smoothstep(.4,.05,fw.x))*wS; nrm+=vec3(.5,.5,.72)*wS; }
  if(wC>.002){ vec4 cT=GT(uGC,wp,2.,2.); vec3 nT=GN(wp,2.,2.); float band=step(.5,fract((wp.x+60.5)/9.34)); cT.rgb*=mix(.86,1.12,band); col=mix(col,cT,wC); nrm=mix(nrm,nT,wC); }
  if(steep>.01){ vec4 cR=textureGrad(uGC,vec3(sx/2.6,5.),sgx/2.6,sgy/2.6); col=mix(col,mix(cD*vec4(.8,.85,.7,1.),cR,.0+smoothstep(.62,.5,gn0.y)),steep); nrm=mix(nrm,textureGrad(uGN,vec3(sx/2.6,5.),sgx/2.6,sgy/2.6).rgb,steep*smoothstep(.62,.5,gn0.y)); }
  col.rgb*=.78+.44*nC; float patchy=smoothstep(.60,.63,vn(wp*.22+40.))*wR; col.rgb*=1.-.22*patchy;
  gWet=uWet*(1.-.75*rest)*(1.-.6*wC)*(1.-.35*wB); float flatN=smoothstep(.93,.985,gn0.y); gPud=uWet*flatN*(wR+(wP+wB)*.6+wS*.35)*(1.-wC)*smoothstep(.50,.62,vn(wp*.42+17.)*.62+nB*.12+smoothstep(.55,.0,sd.r)*wR*.22); gPud=clamp(gPud,0.,1.);
  diffuseColor.rgb*=col.rgb*mix(1.,.74,gWet)*mix(1.,.7,gPud); vec3 gNrm=vec3(nrm.xy*2.-1.,0.); float gRough=nrm.z;`;
const LIGHT = () => `
  vec3 E=vec3(0.), dN=fwidth(normal); material.roughness=min(1.,sqrt(material.roughness*material.roughness+min(dot(dN,dN)*.35,.22)));
#ifdef LM
  E+=decL(texture2D(uLm,vLm).rgb)*uPow;
#endif
#ifdef LIT
  E+=decL(vLit)*uPow;
#endif
  vec3 Ng=nonPerturbedNormal, wN=(uViewInv*vec4(normal,0.)).xyz;
#ifdef DYN
  #ifdef IAMB
  E+=vIAmb*uPow*(.62+.38*wN.y);
  #else
  E+=uAmb*(.62+.38*wN.y);
  #endif
#endif
#ifdef TREE
  { vec3 L=(viewMatrix*vec4(vLp2.xyz,1.)).xyz-geometryPosition; float d2=dot(L,L); L*=inversesqrt(d2); float n=dot(normal,L), back=max(dot(geometryViewDir,-L),0.); E+=vLc2*vLp2.w/(d2+1.2)*(clamp(n*.55+.45,0.,1.)*.8+.55*pow(back,3.)); E+=vIAmb*(.55+.45*wN.y); }
#endif
#ifdef EXT
  E+=uFlash*vec3(.72,.82,1.)*(max(dot(wN,normalize(vec3(.4,.8,-.45))),0.)*1.4+.25);
#endif
  float al=pow2(material.roughness), nv=saturate(dot(normal,geometryViewDir))+1e-4; vec3 dom=vec3(0.), sp=vec3(0.); float ex=0.;
#ifndef TREE
  bool shiny=material.roughness<${SHINY.toFixed(2)};
  for(int i=0;i<${NL};i++){ vec3 L=uLp[i].xyz-geometryPosition; float d2=dot(L,L), iv=uLp[i].w/(d2+.05); if(iv<.003) continue; L*=inversesqrt(d2); float w=iv*max(dot(Ng,L),0.); dom+=L*w; ex+=w; if(!shiny) continue;
    vec3 H=normalize(L+geometryViewDir); float nl=saturate(dot(normal,L)); if(nl>0.) sp+=uLc[i]*iv*nl*D_GGX(max(al,.004),saturate(dot(normal,H)))*V_GGX_SmithCorrelated(max(al,.004),nl,nv)*F_Schlick(material.specularColor,1.,saturate(dot(geometryViewDir,H))); }
  float bl=dot(E,vec3(.3,.59,.11)), oc=clamp(bl/(ex*.5+.015),0.,1.); vec3 dm=normalize(dom+Ng*(.3*ex+.002));
  E*=clamp((max(dot(normal,dm),0.)+.4)/(max(dot(Ng,dm),0.)+.4),.35,1.9);
  #ifndef DYN
  sp*=oc*oc;
  #else
  sp*=.6;
  #endif
#endif
  irradiance+=E; reflectedLight.directSpecular+=min(sp,vec3(30.));
  vec3 envB=EnvironmentBRDF(normal,geometryViewDir,material.specularColor,material.specularF90,material.roughness), rfl=reflect(-geometryViewDir,normal), wR3=(uViewInv*vec4(rfl,0.)).xyz; vec3 envL=E*RECIPROCAL_PI*(.75+.5*wR3.y);
#ifdef EXT
  envL=max(envL*.5,vec3(.010,.014,.026)*(1.+smoothstep(.35,0.,abs(wR3.y))*vec3(2.6,1.7,1.))*smoothstep(-.1,.1,wR3.y))+uFlash*vec3(.10,.12,.16);
#endif
#ifdef SSR
  if(uSSR>.5&&material.roughness<${SR.toFixed(2)}){ vec4 s=ssr(vWP+(uViewInv*vec4(Ng,0.)).xyz*.02,wR3,material.roughness,length(vViewPosition)); envL=mix(envL,s.rgb,s.a*smoothstep(${SR.toFixed(2)},${(SR*.565).toFixed(3)},material.roughness)); }
#endif
  reflectedLight.indirectSpecular+=envL*envB;`;

export function patch(m, o) {
  const D = m.defines = { ...(m.defines || {}) }; for (const k of o.def) D[k] = 1; const X = o.u || {}, un = { ...U, uPow: o.pow || one, uAmb: { value: new THREE.Color(.1, .1, .1) }, ...X }; m.userData.u = un;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, un);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERT_HEAD + '\n' + (o.vhead || '')).replace('#include <begin_vertex>', `#include <begin_vertex>
      vTint=pow(tint.rgb,vec3(2.2))*2.;
      #ifdef LM
      vLm=lmuv;
      #endif
      #ifdef LIT
      vLit=lit.rgb;
      #endif
      #ifdef IAMB
      vIAmb=iAmb;
      #endif
      #ifdef TREE
      vIAmb=iAmb; vLp2=iLp; vLc2=iLc; { vec3 o0=vec3(instanceMatrix[3]); float hh=transformed.y; float w=sin(uTime*1.3+o0.x*.6+o0.z*.4+hh*.5)*.012+sin(uTime*3.1+o0.x+position.x*3.)*.005; transformed.x+=w*hh; transformed.z+=w*hh*.6; }
      #endif
      ${o.vert || ''}`).replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wp4=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      wp4=instanceMatrix*wp4;
      #endif
      vWP=(modelMatrix*wp4).xyz; }`);
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD() + (o.fhead || ''));
    f = f.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=max(vTint,0.);' + (D.GROUND ? GROUND_MAP() : '') + (o.color || ''));
    f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough0 || '') + (D.GROUND ? 'roughnessFactor=mix(gRough,gRough*.46,gWet); roughnessFactor=mix(roughnessFactor,.055,gPud);' : D.EXT && !D.TREE ? 'float upW=uWet*smoothstep(.2,.9,(uViewInv*vec4(normalize(vNormal),0.)).y); roughnessFactor*=mix(1.,.5,max(upW,uWet*.25)); diffuseColor.rgb*=mix(1.,.72,upW);' : '') + (o.rough || ''));
    if (o.metal) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.metal);
    if (D.GROUND) f = f.replace('#include <normal_fragment_maps>', `{ vec3 wn=(uViewInv*vec4(normal,0.)).xyz; gNrm.xy*=mix(1.,.0,gPud)*1.0; vec2 rp=vec2(0.); if(gPud>.05&&gd<16.){ for(int i=0;i<2;i++){ vec2 q=wp*(2.6+float(i)*1.7)+float(i)*7.3, c=floor(q); vec2 o=vec2(h12(c),h12(c+31.7))*.6+.2; float ph=fract(uTime*(.9+h12(c+5.)*.5)+h12(c+11.)), d=length(fract(q)-o); rp+=(fract(q)-o)/max(d,.01)*sin((d-ph*.42)*46.)*smoothstep(.07,.0,abs(d-ph*.42))*(1.-ph)*.16; } } wn=normalize(wn+vec3(gNrm.x+rp.x*gPud,0.,gNrm.y+rp.y*gPud)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`);
    f = f.replace('#include <lights_fragment_end>', LIGHT() + (o.light || '') + '\n#include <lights_fragment_end>'); s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => o.def.join() + (o.key || ''); return m;
}
const cache = new Map();
// name: 재질 이름, kind: lm(라이트맵) | lit(정점광) | dyn(움직이는 물체)
export function get(name, kind, o = {}) {
  const key = [name, kind, o.id || '', o.inst ? 'i' : ''].join('|'); if (cache.has(key)) return cache.get(key);
  const def = []; if (kind === 'lm') def.push('LM'); if (kind === 'lit') def.push('LIT'); if (kind === 'dyn') def.push('DYN'); if (o.inst) def.push('IAMB'); if (o.ext) def.push('EXT'); let m;
  if (EMIT[name]) {
    m = new THREE.MeshBasicMaterial({ color: 0xffffff }); const win = name === 'winL'; m.toneMapped = false; const pw = o.pow || one;
    m.onBeforeCompile = s => { s.uniforms.uPow = pw; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tint; centroid varying vec3 vTint; varying vec2 vU2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint=pow(tint.rgb,vec3(2.2))*2.; vU2=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\ncentroid varying vec3 vTint; varying vec2 vU2; uniform float uPow;').replace('#include <color_fragment>', `diffuseColor.rgb=vTint*${EMIT[name].toFixed(1)}*uPow;` + (win ? 'diffuseColor.rgb*=(.35+.65*smoothstep(-.1,.9,vU2.y))*(.55+.45*step(.06,abs(vU2.x-.5)));' : '')); }; m.customProgramCacheKey = () => name + 'em';
  } else if (name === 'plain') {
    m = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }), { def, u: o.u, pow: o.pow, key: 'pm', vhead: PTAB(), vert: 'int pi=int(tint.a*255.+.5); vPR=PR[pi]; vTint*=PC[pi];', fhead: '\nflat varying vec2 vPR;', rough0: 'roughnessFactor=vPR.x;', metal: 'metalnessFactor=vPR.y;' });
  } else if (name === 'glass') {
    m = patch(new THREE.MeshStandardMaterial({ color: 0x9fb4b8, roughness: .06, metalness: 0, transparent: true, opacity: .13, depthWrite: false }), { def: ['DYN', ...def.filter(d => d === 'EXT' || d === 'IAMB')], light: 'diffuseColor.a=clamp(.10+.55*pow(1.-nv,4.)+dot(reflectedLight.directSpecular,vec3(.3)),0.,1.);', key: 'gl' });
  } else if (name === 'wire') { m = patch(new THREE.MeshStandardMaterial({ map: maps.wire, alphaTest: .4, roughness: .5, metalness: .4, side: 2 }), { def: ['DYN', 'EXT'], key: 'wr' }); m.alphaToCoverage = o.a2c; m.userData.u.uAmb.value.setRGB(.10, .10, .11); }
  else if (name === 'sign' || name === 'signE' || name === 'signA') { m = patch(new THREE.MeshStandardMaterial({ map: maps.atlas, roughness: .55, metalness: 0, alphaTest: name === 'signA' ? .5 : 0 }), { def, u: o.u, pow: o.pow, key: name, light: name === 'signE' ? 'totalEmissiveRadiance+=diffuseColor.rgb*1.3*uPow;' : name === 'signA' ? 'totalEmissiveRadiance+=diffuseColor.rgb*.10;' : '' }); if (name === 'signA') m.alphaToCoverage = o.a2c; }
  else if (name === 'groundmix') { def.push('GROUND', 'SSR'); m = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), { def, u: { ...o.u, uGC: { value: maps.gc }, uGN: { value: maps.gn }, uMask: { value: maps.mask }, uMask2: { value: maps.mask2 } }, key: 'gm' }); }
  else if (name === 'leaves') { const D = ['TREE', 'EXT']; m = patch(new THREE.MeshStandardMaterial({ map: maps.leaves, alphaTest: .42, roughness: .7, side: 2 }), { def: D, key: 'lv' }); m.alphaToCoverage = o.a2c; }
  else if (name === 'bark' && o.tree) m = patch(new THREE.MeshStandardMaterial({ map: maps.bark.c, normalMap: maps.bark.n, roughnessMap: maps.bark.r, roughness: 1 }), { def: ['TREE', 'EXT'], key: 'bk' });
  else if (maps[name]) { const t = maps[name]; m = new THREE.MeshStandardMaterial({ map: t.c, normalMap: t.n, roughnessMap: t.r, roughness: 1, metalness: METAL[name] || 0 }); if (name === 'paintwall' || name === 'plaster') m.normalScale.setScalar(.55); if (FLOORS.has(name) && kind === 'lm' && !o.ext) def.push('SSR'); patch(m, { def, u: o.u, pow: o.pow, key: 'tx' + (name === 'terrazzo' ? 't' : name === 'gymfloor' ? 'g' : ''), rough: name === 'terrazzo' ? 'roughnessFactor*=.62;' : name === 'gymfloor' ? 'roughnessFactor*=.55;' : '' }); }
  else { const [r, me] = PLAIN[name] || [.6, 0], tl = name === 'glass2' || name === 'winD' ? { color: name === 'winD' ? 0x8090a0 : 0x1a1e22 } : {}; m = patch(new THREE.MeshStandardMaterial({ roughness: r, metalness: me, ...tl }), { def, u: o.u, pow: o.pow, key: 'pl' }); }
  m.name = name; m.userData.kind = kind; cache.set(key, m); return m;
}
