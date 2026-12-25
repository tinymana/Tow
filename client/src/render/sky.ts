import * as THREE from 'three';
import { clamp, lerp, smooth } from '../../../shared/math';
import { U } from './geo';
type K = { h: number; top: string; mid: string; hor: string; sun: string; si: number; amb: string; gr: string; ai: number; fog: string; exp: number };
// Southern California light through the day: marine morning, hard noon, long orange evening, violet dusk.
const KEYS: K[] = [
  { h: 0, top: '#050a18', mid: '#0c1730', hor: '#2a2f45', sun: '#8fa8e0', si: 0.32, amb: '#4a5f90', gr: '#33343f', ai: 0.8, fog: '#1a2136', exp: 1.12 },
  { h: 4.8, top: '#070d20', mid: '#15213f', hor: '#3a3a54', sun: '#8fa8e0', si: 0.32, amb: '#4d6296', gr: '#363742', ai: 0.82, fog: '#222a42', exp: 1.12 },
  { h: 6.1, top: '#2b3f6e', mid: '#8a7fa0', hor: '#ffb489', sun: '#ffb27a', si: 1.6, amb: '#949bbb', gr: '#776a66', ai: 1.3, fog: '#d9a798', exp: 1.02 },
  { h: 7.6, top: '#3f78bd', mid: '#8db8da', hor: '#f4e2c4', sun: '#ffe0b0', si: 2.9, amb: '#b2c6e0', gr: '#a59884', ai: 1.55, fog: '#d3d9d8', exp: 0.96 },
  { h: 12, top: '#2a6cc0', mid: '#6da9dd', hor: '#cfe3ee', sun: '#fff3dc', si: 3.5, amb: '#c4d6ea', gr: '#b3a58d', ai: 1.75, fog: '#c3d8e4', exp: 0.9 },
  { h: 16, top: '#2f6cb8', mid: '#82b0d8', hor: '#f2dfbd', sun: '#ffe2ad', si: 3.4, amb: '#c0cce0', gr: '#b39f84', ai: 1.65, fog: '#dcd6c6', exp: 0.94 },
  { h: 18, top: '#3a548f', mid: '#b07f95', hor: '#ffab5e', sun: '#ff9d4d', si: 2.9, amb: '#b3a3b8', gr: '#a07a62', ai: 1.5, fog: '#e6a67f', exp: 1.0 },
  { h: 19.2, top: '#232a5c', mid: '#7a4a7e', hor: '#ff7d4d', sun: '#ff6e3a', si: 1.1, amb: '#857aa6', gr: '#66505a', ai: 1.2, fog: '#a86a78', exp: 1.08 },
  { h: 20.4, top: '#0c1330', mid: '#2a2a55', hor: '#6d4a66', sun: '#8fa8e0', si: 0.35, amb: '#5a679a', gr: '#3d3a48', ai: 0.9, fog: '#3a3350', exp: 1.12 },
  { h: 24, top: '#050a18', mid: '#0c1730', hor: '#2a2f45', sun: '#8fa8e0', si: 0.32, amb: '#4a5f90', gr: '#33343f', ai: 0.8, fog: '#1a2136', exp: 1.12 },
];
export class Sky {
  dome: THREE.Mesh; sun = new THREE.DirectionalLight('#fff', 3); hemi = new THREE.HemisphereLight('#fff', '#888', 1); fog = new THREE.Fog('#fff', 60, 900); dir = new THREE.Vector3(0, 1, 0); exposure = 1; night = 0; far = 900;
  private u = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() }, cloud: { value: 0.4 }, t: { value: 0 }, star: { value: 0 } }; private a = new THREE.Color(); private b = new THREE.Color(); private gray = new THREE.Color();
  constructor(scene: THREE.Scene) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: this.u, vertexShader: 'varying vec3 d; void main(){ d=normalize(position); vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,mid,hor,sunC,sunD; uniform float cloud,t,star;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 c=mix(hor,mid,smoothstep(0.,.24,y)); c=mix(c,top,smoothstep(.16,.8,y)); float s=max(dot(v,sunD),0.); c+=sunC*(pow(s,7.)*.17+pow(s,60.)*.34)*(1.-cloud*.6); c+=sunC*smoothstep(.99935,.9997,s)*7.*(1.-cloud);
if(star>.01&&v.y>.03){ vec2 q=v.xz/(v.y+.35)*150.; float r=h(floor(q)); c+=vec3(.9,.95,1.)*step(.9955,r)*smoothstep(.45,.05,length(fract(q)-.5))*star*(1.-cloud)*(.5+.5*sin(t*2.+r*900.)); }
if(v.y>.015){ vec2 p=v.xz/(v.y+.12)*1.15+vec2(t*.006,t*.002); float f=fbm(p+fbm(p*.7)*.6), k=smoothstep(.62-cloud*.42,.92-cloud*.3,f)*smoothstep(.015,.16,v.y); vec3 lit=mix(hor*.9+sunC*.22,mid*.75+vec3(.1),smoothstep(.45,.95,f)); lit=mix(lit,mid*.5,cloud*cloud*.7); c=mix(c,lit,k*(.55+.4*cloud)); }
gl_FragColor=vec4(max(c,0.),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome, this.sun, this.sun.target, this.hemi); scene.fog = this.fog;
  }
  /** hour 0..24, storm 0..1 */
  update(hour: number, storm: number, kind: string, time: number) {
    let i = 0; while (i < KEYS.length - 2 && hour > KEYS[i + 1].h) i++; const A = KEYS[i], B = KEYS[i + 1], t = clamp((hour - A.h) / (B.h - A.h), 0, 1), mix = (o: THREE.Color, k: 'top' | 'mid' | 'hor' | 'sun' | 'amb' | 'gr' | 'fog') => o.copy(this.a.set(A[k])).lerp(this.b.set(B[k]), t);
    mix(this.u.top.value, 'top'); mix(this.u.mid.value, 'mid'); mix(this.u.hor.value, 'hor'); mix(this.u.sunC.value, 'sun'); mix(this.sun.color, 'sun'); mix(this.hemi.color, 'amb'); mix(this.hemi.groundColor, 'gr'); mix(this.fog.color, 'fog');
    const day = smooth(5.2, 7.4, hour) * (1 - smooth(18.4, 20.2, hour)); this.night = 1 - smooth(5.4, 6.7, hour) * (1 - smooth(18.0, 19.5, hour)); const cl = Math.max(storm, kind === 'clouds' ? 0.62 : kind === 'fog' ? 0.75 : kind === 'heat' ? 0.05 : 0.3);
    const g = 0.16 + day * 0.42; this.gray.setRGB(g * 0.92, g * 0.97, g * 1.05); for (const c of [this.u.top.value, this.u.mid.value, this.u.hor.value, this.fog.color]) c.lerp(this.gray, storm * 0.72); this.hemi.color.lerp(this.gray, storm * 0.3);
    this.u.cloud.value += (cl - this.u.cloud.value) * 0.02; this.u.t.value = time; this.u.star.value = smooth(0.55, 1, this.night);
    const up = (hour - 6) / 13 * Math.PI, moon = hour < 5.6 || hour > 19.6; if (moon) this.dir.set(0.42, 0.72, -0.5).normalize(); else this.dir.set(Math.cos(up) * 0.96, Math.max(0.045, Math.sin(up) * 0.86), -0.34 + 0.12 * Math.cos(up)).normalize(); // the sun sets over the ocean, to the west
    this.u.sunD.value.copy(this.dir); this.sun.intensity = lerp(A.si, B.si, t) * (1 - storm * 0.82) * (kind === 'fog' ? 0.5 : 1); this.hemi.intensity = lerp(A.ai, B.ai, t) * (1 + storm * 0.1); this.exposure = lerp(A.exp, B.exp, t); if (moon) this.u.sunD.value.set(0.3, 0.5, -0.8).normalize();
    const f = (kind === 'fog' ? 0.36 : 1) * (1 - storm * 0.45) * (kind === 'heat' ? 0.85 : 1); this.fog.far += (this.far * f * 1.5 - this.fog.far) * 0.03; this.fog.near += (this.far * f * 0.12 - this.fog.near) * 0.03; U.night.value = smooth(0.25, 0.85, Math.max(this.night, storm * 0.45)); U.lit.value = 0.03 + 0.5 * smooth(0.2, 0.9, Math.max(this.night, storm * 0.5)) * (hour < 5 ? 0.45 : 1);
  }
}
/** Pacific with swell, sun glitter and surf. */
export function ocean(sky: Sky) {
  const m = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, sunD: { value: sky.dir }, sunC: { value: sky.sun.color }, si: { value: 1 }, hor: { value: new THREE.Color() }, top: { value: new THREE.Color() }, fogC: { value: new THREE.Color() }, fogF: { value: 900 }, shore: { value: -838 } }, vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w; uniform float t,si,fogF; uniform vec3 sunD,sunC,hor,top,fogC;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float H(vec2 p){ return n(p*.06+vec2(t*.22,0.))*1.6+n(p*.19+vec2(t*.4,t*.12))*.6+n(p*.6-vec2(t*.3,t*.5))*.2; }
void main(){ vec2 p=w.xz; float e=.7, a=H(p), dx=H(p+vec2(e,0.))-a, dz=H(p+vec2(0.,e))-a; float D=distance(w,cameraPosition), k=1./(1.+D*.004); vec3 N=normalize(vec3(-dx*k,e*1.1,-dz*k)), V=normalize(cameraPosition-w); float F=.03+.97*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec3 sk=mix(hor,top,smoothstep(0.,.6,max(R.y,0.)));
vec3 deep=mix(vec3(.01,.09,.13),vec3(.03,.32,.36),smoothstep(-960.,-846.,w.x)); vec3 c=mix(deep*(.25+si*.24),sk,F); c+=sunC*pow(max(dot(R,sunD),0.),180.)*si*1.7; c+=sunC*pow(max(dot(R,sunD),0.),18.)*si*.07;
float s=sin(w.x*.16+t*.8+n(vec2(w.z*.03,t*.05))*7.); float br=smoothstep(-905.,-850.,w.x)*smoothstep(.72,1.,s)*smoothstep(.25,.7,n(p*vec2(.5,.16)+t*.2)); c=mix(c,vec3(.95)*(.2+si*.24),br*.85); c=mix(c,fogC,smoothstep(fogF*.25,fogF*1.7,D)); gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2600, 5200, 1, 1), m); q.rotation.x = -Math.PI / 2; q.position.set(-2125, -1.7, 0); return { mesh: q, m };
}
