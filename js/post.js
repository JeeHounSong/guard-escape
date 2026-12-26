// 화면 합성: HDR 장면 → 절반 해상도 사본(색+거리) → 블룸·안개·등불 산란은 절반 해상도 → 톤매핑·필름 효과. 사본은 다음 프레임의 바닥 반사에도 쓴다.
import * as THREE from 'three';
import { U, NL } from './materials.js';
const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const mat = (fs, un, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: un, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const NS = 4;
export class Post {
  constructor(r, q) {
    this.r = r; this.q = q; this.mesh = new THREE.Mesh(tri, null); this.mesh.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.mesh); this.rt = null; const small = !q.soft && canSmall(r);
    this.mk = (w, h) => new THREE.WebGLRenderTarget(w, h, { ...(small ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType }), samples: q.msaa, generateMipmaps: false, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    // 절반 해상도: rgb 색, a 카메라에서의 깊이(m)
    this.halfM = mat('varying vec2 v; uniform sampler2D t; uniform highp sampler2D z; uniform vec2 nf; void main(){ ivec2 i=ivec2(gl_FragCoord.xy)*2; float d=texelFetch(z,min(i,textureSize(z,0)-1),0).x*2.-1.; gl_FragColor=vec4(min(texture2D(t,v).rgb,vec3(60.)),2.*nf.x*nf.y/(nf.y+nf.x-d*(nf.y-nf.x))); }', { t: { value: null }, z: { value: null }, nf: { value: new THREE.Vector2() } });
    this.down = mat(`varying vec2 v; uniform sampler2D t; uniform vec2 p; uniform float first; void main(){ vec3 a=vec3(0.); float w=0.;
      for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ vec3 c=clamp(texture2D(t,v+vec2(i,j)*p*1.0).rgb,vec3(0.),vec3(40.)); float k=(i==0?2.:1.)*(j==0?2.:1.); if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=max(l-.9,0.)/max(l,1e-3)*.8+.035; k/=1.+l*.25; } a+=c*k; w+=k; } gl_FragColor=vec4(a/w,1.); }`, { t: { value: null }, p: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = mat(`varying vec2 v; uniform sampler2D t; uniform vec2 p; uniform float k; void main(){ vec3 a=texture2D(t,v).rgb*4.; a+=(texture2D(t,v+vec2(p.x,0.)).rgb+texture2D(t,v-vec2(p.x,0.)).rgb+texture2D(t,v+vec2(0.,p.y)).rgb+texture2D(t,v-vec2(0.,p.y)).rgb)*2.; a+=texture2D(t,v+p).rgb+texture2D(t,v-p).rgb+texture2D(t,v+vec2(p.x,-p.y)).rgb+texture2D(t,v+vec2(-p.x,p.y)).rgb; gl_FragColor=vec4(a/16.*k,1.); }`, { t: { value: null }, p: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.C = {
      t: { value: null }, z: { value: null }, b: { value: null }, iP: { value: new THREE.Matrix4() }, iV: { value: new THREE.Matrix4() }, cp: { value: new THREE.Vector3() }, uLw: { value: Array.from({ length: NL }, () => new THREE.Vector4()) }, uLc: U.uLc, uTime: U.uTime, uFlash: U.uFlash,
      uSp: { value: Array.from({ length: NS }, () => new THREE.Vector4()) }, uSd: { value: Array.from({ length: NS }, () => new THREE.Vector4(0, 0, 1, 1)) }, uSc: { value: Array.from({ length: NS }, () => new THREE.Vector3()) },
      uFog: { value: new THREE.Vector4(.010, .05, 0, 1) }, uFogC: { value: new THREE.Color(.020, .026, .045) }, expo: { value: 1 }, bloom: { value: .6 }, fear: { value: 0 }, hurt: { value: 0 }, fade: { value: 0 }, asp: { value: 1 }, hide: { value: 0 }, sat: { value: 1 }, px: { value: new THREE.Vector2() },
    };
    const HEAD = `varying vec2 v; uniform float uTime,uFlash;
      float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }`, FX = !q.msaa;
    // 안개와 빛 산란 (절반 해상도): rgb 더할 빛, a 남는 비율
    this.scat = mat(`${HEAD} uniform highp sampler2D t; uniform mat4 iP,iV; uniform vec3 cp; uniform vec4 uLw[${NL}]; uniform vec3 uLc[${NL}]; uniform vec4 uSp[${NS}],uSd[${NS}]; uniform vec3 uSc[${NS}]; uniform vec4 uFog; uniform vec3 uFogC; uniform float zf;
      uniform sampler2D uN; float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 a=textureLod(uN,(i.xy+i.z*vec2(37.,17.)+f.xy+.5)/256.,0.).rg; return mix(a.x,a.y,f.z); }
      void main(){
        float z=texelFetch(t,ivec2(gl_FragCoord.xy),0).a; vec4 vp=iP*vec4(v*2.-1.,1.,1.); vec3 vd=vp.xyz/vp.w; vd/=-vd.z; vec3 wd=(iV*vec4(vd,0.)).xyz; float T=min(length(wd)*z,260.); wd=normalize(wd); bool sky=z>zf;
        // 높이 안개
        float hf=exp(-max(cp.y+1.,-8.)*.05), k=wd.y*.05, od=uFog.x*hf*(abs(k)<1e-4?T:(1.-exp(-k*T))/k); if(sky) od*=.35; float tr=exp(-max(od,0.)); vec3 sc=uFogC*(1.+uFlash*5.)*(1.-tr);
        // 등불 산란 (닫힌 식)
        float jn=.75+.5*vn(cp*.12+wd*7.+vec3(uTime*.05,0.,uTime*.03));
        for(int i=0;i<${NL};i++){ vec3 q=cp-uLw[i].xyz; float I=uLw[i].w; if(I<=0.) continue; float bb=dot(wd,q), s=1./sqrt(max(dot(q,q)-bb*bb,.012)), l=s*(atan((T+bb)*s)-atan(bb*s)); sc+=uLc[i]*I*l*uFog.y*jn; }
        float jt=fract(52.9829189*fract(dot(gl_FragCoord.xy+fract(uTime*3.7)*vec2(47.,17.),vec2(.06711056,.00583715))));
        for(int i=0;i<${NS};i++){ float I=uSp[i].w; if(I<=0.) continue; vec3 q=uSp[i].xyz-cp; float S=min(T,40.), tc=dot(q,wd), D=sqrt(max(dot(q,q)-tc*tc,.02)), a0=atan(-tc/D), a1=atan((S-tc)/D), a=0.;   // 등각 샘플링
          for(int n=0;n<${q.nl > 6 ? 12 : 7};n++){ float s=tc+D*tan(mix(a0,a1,(float(n)+jt)/${q.nl > 6 ? '12.' : '7.'})); vec3 p=wd*s-q; float l=length(p); a+=smoothstep(uSd[i].w,mix(uSd[i].w,1.,.6),dot(p,uSd[i].xyz)/max(l,1e-3))*exp(-l*.07)*smoothstep(.0,.5,l); } sc+=uSc[i]*I*a*(a1-a0)/(${q.nl > 6 ? '12.' : '7.'}*D)*uFog.z*jn; }
        gl_FragColor=vec4(sc,tr); }`, { ...this.C, zf: { value: 1000 }, uN: U.uN });
    this.comp = mat(`${HEAD} uniform sampler2D t,b,sct; uniform highp sampler2D z,hz; uniform vec2 px,nf; uniform float expo,bloom,fear,hurt,fade,asp,hide,sat;
      vec3 agx(vec3 c){ const mat3 A=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859), B=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405);
        c=A*max(c,1e-7); c=clamp((log2(c)+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=c*c,x4=x2*x2; c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
        float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(1.22)); c=l+(c-l)*1.28; return clamp(B*c,0.,1.); }
      vec4 up(vec2 u){ // 절반 해상도 산란을 깊이가 비슷한 이웃끼리만 섞어 키운다
        float d=texture2D(z,u).x*2.-1., Z=2.*nf.x*nf.y/(nf.y+nf.x-d*(nf.y-nf.x)); ivec2 sz=textureSize(sct,0); vec2 p=u*vec2(sz)-.5, f=fract(p); ivec2 i=ivec2(floor(p)); vec4 a=vec4(0.); float w=0.;
        for(int k=0;k<4;k++){ ivec2 o=ivec2(k&1,k>>1), q=clamp(i+o,ivec2(0),sz-1); vec2 g=mix(1.-f,f,vec2(o)); float hd=texelFetch(hz,q,0).a, e=(g.x*g.y+.002)/(.02+abs(hd-Z)/Z); a+=texelFetch(sct,q,0)*e; w+=e; } return a/w; }
      float lm(vec3 c){ float l=dot(c,vec3(.3,.59,.11)); return l/(l+.35); }
      vec3 aa(vec2 u){ // 계단 현상 줄이기: 밝기 경계를 따라 두 점을 섞는다
        vec3 M=texture2D(t,u).rgb; float m=lm(M), a=lm(textureLodOffset(t,u,0.,ivec2(-1,-1)).rgb), b=lm(textureLodOffset(t,u,0.,ivec2(1,-1)).rgb), c=lm(textureLodOffset(t,u,0.,ivec2(-1,1)).rgb), d=lm(textureLodOffset(t,u,0.,ivec2(1,1)).rgb), lo=min(m,min(min(a,b),min(c,d))), hi=max(m,max(max(a,b),max(c,d)));
        if(hi-lo<max(.03,hi*.12)) return M; vec2 g=vec2(-((a+b)-(c+d)),(a+c)-(b+d)); float k=max((a+b+c+d)*.03,.008); g=clamp(g/(min(abs(g.x),abs(g.y))+k),-6.,6.)*px;
        vec3 A=.5*(texture2D(t,u-g*.1667).rgb+texture2D(t,u+g*.1667).rgb), B=A*.5+.25*(texture2D(t,u-g*.5).rgb+texture2D(t,u+g*.5).rgb); float e=lm(B); return e<lo||e>hi?A:B; }
      void main(){
        vec2 c0=v-.5; float r2=dot(c0,c0); vec2 u=v; u+=c0*sin(r2*30.-uTime*5.)*.004*fear; vec2 ca=c0*r2*(.010+.03*hurt+.012*fear);
        vec3 col=${FX ? 'aa(u)' : 'texture2D(t,u).rgb'}; if(r2>.05){ col.r+=texture2D(t,u+ca).r-texture2D(t,u).r; col.b+=texture2D(t,u-ca).b-texture2D(t,u).b; } vec4 sc=up(u);
        col=col*sc.a+sc.rgb; col+=texture2D(b,u).rgb*bloom;
        col*=expo*(1.-.62*smoothstep(.12,.62,r2*(1.+hide*1.6))); col*=1.-hide*smoothstep(.03,.05,abs(v.y-.5)-.18+.02*step(.5,fract(v.y*22.)))*.93;
        col=agx(col); float g=dot(col,vec3(.3,.59,.11)); col=mix(vec3(g),col,sat*(1.-.55*fear)); col=mix(col,col*vec3(1.02,.99,.94),smoothstep(.4,1.,g)); col+=vec3(.0,.004,.010)*(1.-g); col=mix(col,vec3(g*1.25,g*.10,g*.07),hurt*smoothstep(.02,.4,r2)); col.r+=fear*.05*smoothstep(.12,.45,r2);
        col+=(h(gl_FragCoord.xy+fract(uTime*7.31)*311.)-.5)*(.030+.025*fear)*(1.-g*.6); col*=1.-fade; gl_FragColor=vec4(col,1.); }`, { ...this.C, sct: { value: null }, hz: { value: null }, nf: { value: new THREE.Vector2() } });
    this.mips = [];
  }
  // 그리는 크기를 바꾼다. 한 번 만든 버퍼 묶음은 남겨 두고 다시 쓰므로 단계를 오갈 때 멈추지 않는다
  reset() { for (const s of this.sets || []) this.drop(s); this.sets = []; this.w = 0; this.prev = null; }
  drop(s) { s.rt.depthTexture.dispose(); for (const t of [s.rt, s.half, s.fog, ...s.mips]) t.dispose(); }
  resize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); if (w === this.w && h === this.h) return; this.w = w; this.h = h; const L = this.sets || (this.sets = []); let s = L.find(s => s.w === w && s.h === h);
    if (s) L.splice(L.indexOf(s), 1); else {
      const a = Math.ceil(w / 2), b = Math.ceil(h / 2), ssr = !!this.q.ssr, H = { type: THREE.HalfFloatType, depthBuffer: false }; s = { w, h, rt: this.mk(w, h), half: new THREE.WebGLRenderTarget(a, b, { ...H, minFilter: ssr ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, generateMipmaps: ssr }), fog: new THREE.WebGLRenderTarget(a, b, { ...H, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), mips: [] };
      let c = w >> 1, d = h >> 1; if (!this.q.soft) { c >>= 1; d >>= 1; } for (let i = 0; i < (this.q.soft ? 6 : 5) && Math.min(c, d) > 6; i++) { s.mips.push(new THREE.WebGLRenderTarget(c, d, H)); c >>= 1; d >>= 1; }
      const max = this.q.msaa ? 3 : 9; while (L.length >= max) this.drop(L.shift());
    }
    L.push(s); this.rt = s.rt; this.half = s.half; this.fog = s.fog; this.mips = s.mips; this.C.px.value.set(1 / w, 1 / h);
  }
  pass(m, t) { this.mesh.material = m; this.r.setRenderTarget(t); this.r.render(this.sc, cam); }
  render(scene, camera) {
    const r = this.r, a = this.rt, H = this.half, C = this.C; const pv = this.prev; U.uPrev.value = pv ? pv.texture : null; if (pv) U.uRes.value.set(pv.width, pv.height); U.uSSR.value = this.q.ssr && pv && !this.noSSR ? 1 : 0; U.uFrame.value = (U.uFrame.value + 1) % 64;
    r.autoClear = false; r.setRenderTarget(a); r.clear(); r.render(scene, camera);
    const hu = this.halfM.uniforms; hu.t.value = a.texture; hu.z.value = a.depthTexture; hu.nf.value.set(camera.near, camera.far); this.pass(this.halfM, H);
    let src = H.texture, w = H.width, h = H.height; this.mips.forEach((m, i) => { this.down.uniforms.t.value = src; this.down.uniforms.p.value.set(1 / w, 1 / h); this.down.uniforms.first.value = i ? 0 : 1; this.pass(this.down, m); src = m.texture; w = m.width; h = m.height; });
    for (let i = this.mips.length - 1; i > 0; i--) { const m = this.mips[i]; this.up.uniforms.t.value = m.texture; this.up.uniforms.p.value.set(1 / m.width, 1 / m.height); this.up.uniforms.k.value = .9; this.pass(this.up, this.mips[i - 1]); }
    C.iP.value.copy(camera.projectionMatrixInverse); C.iV.value.copy(camera.matrixWorld); C.cp.value.setFromMatrixPosition(camera.matrixWorld); const S = this.scat.uniforms, O = this.comp.uniforms; S.t.value = H.texture; S.zf.value = camera.far * .8; this.pass(this.scat, this.fog);
    C.t.value = O.t.value = a.texture; O.z.value = a.depthTexture; O.b.value = this.mips[0].texture; O.sct.value = this.fog.texture; O.hz.value = H.texture; O.nf.value.set(camera.near, camera.far); this.pass(this.comp, null); this.prev = H;
    U.uPrevVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  }
}
// 작은 부동소수 형식(픽셀당 4바이트)에 그릴 수 있는가
function canSmall(r) { try { const g = r.getContext(); if (!g.getExtension('EXT_color_buffer_float')) return false; const t = g.createTexture(), f = g.createFramebuffer(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.R11F_G11F_B10F, 4, 4); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); const ok = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE; g.bindFramebuffer(g.FRAMEBUFFER, null); g.deleteFramebuffer(f); g.deleteTexture(t); r.resetState(); return ok; } catch { return false; } }
