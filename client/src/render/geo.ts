import * as THREE from 'three';
import { L, Layer } from './textures';
export type V3 = [number, number, number];
const tmp = new THREE.Color(), cc = new Map<string, V3>();
export const rgb = (c: string): V3 => { let v = cc.get(c); if (!v) { tmp.set(c); cc.set(c, v = [tmp.r, tmp.g, tmp.b]); } return v; };
export const shade = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];

/** Collects static city geometry into one buffer. info = layer, seed, self-glow, wetness flag. */
export class Buf {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; i: number[] = []; ix: number[] = [];
  ox = 0; oy = 0; oz = 0; cs = 1; sn = 0; seed = 0; glow = 0; wet = 0;
  at(x: number, y: number, z: number, rot = 0) { this.ox = x; this.oy = y; this.oz = z; this.cs = Math.cos(rot); this.sn = Math.sin(rot); return this; }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: V3, l: number) { const k = this.p.length / 3; this.p.push(this.ox + this.cs * x - this.sn * z, this.oy + y, this.oz + this.sn * x + this.cs * z); this.n.push(this.cs * nx - this.sn * nz, ny, this.sn * nx + this.cs * nz); this.uv.push(u, v); this.c.push(c[0], c[1], c[2]); this.i.push(l, this.seed, this.glow, this.wet); return k; }
  /** Quad a,b,c,d counter-clockwise seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3, col: V3, l: Layer = 'plain', uv: [number, number, number, number] = [0, 0, 1, 1], n?: V3) {
    if (!n) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const q = Math.hypot(...n) || 1; n = [n[0] / q, n[1] / q, n[2] / q]; }
    const L0 = L[l], k = this.vert(...a, ...n, uv[0], uv[1], col, L0); this.vert(...b, ...n, uv[2], uv[1], col, L0); this.vert(...c, ...n, uv[2], uv[3], col, L0); this.vert(...d, ...n, uv[0], uv[3], col, L0); this.ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a: V3, b: V3, c: V3, col: V3, l: Layer = 'plain', t = 0.2) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const q = Math.hypot(...n) || 1; n = [n[0] / q, n[1] / q, n[2] / q]; const k = this.vert(...a, ...n, a[0] * t, a[2] * t, col, L[l]); this.vert(...b, ...n, b[0] * t, b[2] * t, col, L[l]); this.vert(...c, ...n, c[0] * t, c[2] * t, col, L[l]); this.ix.push(k, k + 1, k + 2); }
  /** Box centred on x,z standing on y0. tu/tv: metres per texture tile on the walls. */
  box(x: number, z: number, w: number, d: number, y0: number, y1: number, col: V3, l: Layer = 'plain', tu = 14, tv = 14, top: Layer | null = 'plain', topCol?: V3) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, U = (m: number) => Math.max(1, Math.round((m / tu) * 4)) / 4, v = Math.max(0.25, Math.round(((y1 - y0) / tv) * 4) / 4), uw = l === 'plain' ? 1 : U(w), ud = l === 'plain' ? 1 : U(d);
    this.quad([a, y0, e], [b, y0, e], [b, y1, e], [a, y1, e], col, l, [0, 0, uw, v], [0, 0, 1]); this.quad([b, y0, c], [a, y0, c], [a, y1, c], [b, y1, c], col, l, [0, 0, uw, v], [0, 0, -1]);
    this.quad([b, y0, e], [b, y0, c], [b, y1, c], [b, y1, e], col, l, [0, 0, ud, v], [1, 0, 0]); this.quad([a, y0, c], [a, y0, e], [a, y1, e], [a, y1, c], col, l, [0, 0, ud, v], [-1, 0, 0]);
    if (top) this.quad([a, y1, e], [b, y1, e], [b, y1, c], [a, y1, c], topCol || col, top, [0, 0, w / 9, d / 9], [0, 1, 0]);
  }
  cyl(x: number, z: number, r0: number, r1: number, y0: number, y1: number, col: V3, seg = 6, l: Layer = 'plain', cap = false, dx = 0, dz = 0) {
    const L0 = L[l], k = this.p.length / 3, sl = (r0 - r1) / Math.max(0.01, y1 - y0); for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); this.vert(x + c * r0, y0, z + s * r0, c, sl, s, (i / seg) * 2, 0, col, L0); this.vert(x + dx + c * r1, y1, z + dz + s * r1, c, sl, s, (i / seg) * 2, 1, col, L0); }
    for (let i = 0; i < seg; i++) { const q = k + i * 2; this.ix.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    if (cap) { const m = this.vert(x + dx, y1, z + dz, 0, 1, 0, 0.5, 0.5, col, L0), f = this.p.length / 3; for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; this.vert(x + dx + Math.cos(a) * r1, y1, z + dz + Math.sin(a) * r1, 0, 1, 0, 0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2, col, L0); } for (let i = 0; i < seg; i++) this.ix.push(m, f + i + 1, f + i); }
  }
  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: V3, jit: () => number, seg = 7, rings = 4) {
    const k = this.p.length / 3; for (let j = 0; j <= rings; j++) { const p = (j / rings) * Math.PI, sy = Math.cos(p), sr = Math.sin(p); for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, q = i === seg ? 0 : i, m = 1 + Math.sin(q * 2.4 + j * 3.1 + x) * 0.13, c = shade(col, 0.62 + 0.5 * (sy * 0.5 + 0.5) + Math.sin(q * 5.1 + j * 2.3 + z) * 0.1); this.vert(x + Math.cos(a) * sr * rx * m, y + sy * ry * m, z + Math.sin(a) * sr * rz * m, Math.cos(a) * sr, sy * 0.9 + 0.25, Math.sin(a) * sr, 0, 0, c, 0); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = k + j * (seg + 1) + i, b = a + seg + 1; this.ix.push(a, a + 1, b, a + 1, b + 1, b); } void jit;
  }
  build(): THREE.BufferGeometry | null {
    if (!this.ix.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Int8BufferAttribute(Int8Array.from(this.n, v => Math.round(Math.max(-1, Math.min(1, v)) * 127)), 3, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(Uint8Array.from(this.c, v => Math.round(Math.max(0, Math.min(1, v)) * 255)), 3, true)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.i, 4)); g.setIndex(this.ix); g.computeBoundingSphere(); return g;
  }
}

/** Shared uniforms that tie weather, time of day and street lighting into every material. */
export const U = { night: { value: 0 }, wet: { value: 0 }, lit: { value: 0 }, lamp: { value: null as THREE.Texture | null }, tex: { value: null as THREE.Texture | null }, time: { value: 0 } };
export const LAMP_AREA = 2000;
const LAMP_GLSL = `uniform sampler2D uLamp; uniform float uNight; uniform float uWet; varying vec3 vWp;
vec3 lampAt(vec3 p){ vec2 q=(p.xz+${LAMP_AREA / 2}.0)/${LAMP_AREA}.0; if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) return vec3(0.); return texture2D(uLamp,q).rgb*uNight*(1.-smoothstep(5.,17.,p.y))*2.3; }`;
export function cityMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.9 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uNight: U.night, uWet: U.wet, uLit: U.lit, uLamp: U.lamp, uTex: U.tex });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aInfo; varying vec4 vInfo; varying vec2 vUvC; varying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo=aInfo; vUvC=uv; vWp=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
precision highp sampler2DArray; uniform sampler2DArray uTex; uniform float uLit; varying vec4 vInfo; varying vec2 vUvC; ${LAMP_GLSL}
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float gGloss; float gPud;`)
      .replace('#include <map_fragment>', `if(vInfo.w<-.5){ float cd=distance(vWp,cameraPosition); if(cd<11.&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.0671,.00584))))>(cd-3.)/8.) discard; } float ly=floor(vInfo.x+.5); vec4 tx=texture(uTex,vec3(vUvC,ly)); diffuseColor.rgb*=tx.rgb; gGloss=tx.a; float wf=max(vInfo.w,0.); gPud=0.;
if(wf>0.){ float mac=vn(vWp.xz*.045)*.6+vn(vWp.xz*.21)*.4; diffuseColor.rgb*=.86+.28*mac; gPud=smoothstep(.42,.66,vn(vWp.xz*.16)*.65+vn(vWp.xz*.6)*.35)*wf*uWet; diffuseColor.rgb*=mix(1.,.5,uWet*wf); }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=mix(roughness,.09,gGloss); roughnessFactor=mix(roughnessFactor,mix(.4,.04,gPud),uWet*wf);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gGloss*.8;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec2 cell=floor(vUvC*4.); float sd=floor(vInfo.y+.5); float r=h21(cell*.37+sd*.173+.5), r2=h21(cell.yx*.53+sd*.117+3.); float on=step(r,uLit*(ly>10.5&&ly<11.5?1.7:1.)); vec3 warm=mix(vec3(1.,.66,.34),vec3(.78,.88,1.),step(.8,r2)); totalEmissiveRadiance+=warm*on*gGloss*(.35+.65*r2)*.85*smoothstep(.02,.3,uLit);
totalEmissiveRadiance+=diffuseColor.rgb*(lampAt(vWp)+vInfo.z*(.25+1.9*uNight)); }`);
  };
  return m;
}
/** Car and truck paint shop. aPart picks what each triangle is made of. */
export const PART = { paint: 0, glass: 1, flat: 2, chrome: 3, head: 4, tail: 5, amber: 6, accent: 7, rubber: 8 };
export function vehicleMaterial(opts: { instanced: boolean; paint?: THREE.Color; accent?: THREE.Color; fx?: { value: THREE.Vector4 } }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMapIntensity: 1.15 }); const paint = { value: opts.paint || new THREE.Color('#fff') }, accent = { value: opts.accent || new THREE.Color('#222') }, fx = opts.fx || { value: new THREE.Vector4() };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uNight: U.night, uWet: U.wet, uLamp: U.lamp, uPaint: paint, uAccent: accent, uFx: fx });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float aPart; varying float vPart; varying vec3 vWp; varying vec4 vFx; varying vec3 vPaint; uniform vec3 uPaint; uniform vec4 uFx; ${opts.instanced ? 'attribute vec3 iPaint; attribute vec4 iFx;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPart=aPart; ${opts.instanced ? 'vWp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz; vFx=iFx; vPaint=iPaint;' : 'vWp=(modelMatrix*vec4(position,1.)).xyz; vFx=uFx; vPaint=uPaint;'}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vPart; varying vec4 vFx; varying vec3 vPaint; uniform vec3 uAccent; float gP; ${LAMP_GLSL}`)
      .replace('#include <map_fragment>', 'gP=floor(vPart+.5); if(gP<.5) diffuseColor.rgb*=vPaint; else if(gP>6.5&&gP<7.5) diffuseColor.rgb*=uAccent;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=(gP<.5||(gP>6.5&&gP<7.5))?.24:gP<1.5?.06:gP<2.5?.62:gP<3.5?.14:gP<6.5?.2:.88;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=(gP<.5||(gP>6.5&&gP<7.5))?.28:(gP>.5&&gP<1.5)?.35:(gP>2.5&&gP<3.5)?.96:.05;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 e=vec3(0.); if(gP>3.5&&gP<4.5) e=vec3(1.,.95,.84)*(.12+2.6*vFx.x); else if(gP>4.5&&gP<5.5) e=vec3(1.,.05,.03)*(.05+.65*vFx.x+2.1*vFx.y); else if(gP>5.5&&gP<6.5) e=vec3(1.,.5,.05)*(.1+3.*vFx.z); totalEmissiveRadiance+=e+diffuseColor.rgb*lampAt(vWp)*.8; }`);
  };
  return m;
}
