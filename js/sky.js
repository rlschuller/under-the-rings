// GLSL for the sky: gas giant weather, rings, nebula, moons, stars, aurora, nacreous and ordinary clouds.
// Slow or soft things are baked: the giant's face (uGiant), ring profile (uRing), nebula (uNeb), and aurora + dream mandala (uVeil).
"use strict";
// ---- Gas giant ----
// The bake is an orthographic view of the hemisphere that faces us, so every texel lands on screen and nothing pinches at the poles.
// Colour comes from tracing each point back through fine eddies, then looking up what the fluid below has carried there. Alpha holds the night-side glow.
const DISC = `
void discBasis(out vec3 R,out vec3 U,out vec3 F){F=-uPl;U=normalize(uRingN-F*dot(uRingN,F));R=cross(U,F);}
`;
// ---- The giant's weather: a slow two-dimensional fluid on a Mercator map (longitude, Y) ----
// Mercator keeps eddies round everywhere on the globe. Vorticity is carried backwards along the flow, pulled gently toward alternating
// jets, stirred by small noise so eddies keep being born, and solved for velocity with an FFT. The same flow carries a band colour
// (uDye) and two sets of "where did this gas come from" offsets (uMapT), which restart in turn so nothing winds up or blurs over hours.
const FLU = `
const float LY=4.712389,TAU=6.2831853;const float JK=17.6,JP=.6;
vec2 fuv(vec2 p){return vec2(p.x/TAU,p.y/LY+.5);}vec2 fpos(vec2 uv){return vec2(uv.x*TAU,(uv.y-.5)*LY);}
float th(float y){float e=exp(2.*clamp(y,-6.,6.));return (e-1.)/(e+1.);}
vec3 sph(vec2 p){float s=th(p.y),c=sqrt(max(1.-s*s,0.));return vec3(sin(p.x)*c,s,cos(p.x)*c);}
float jet(float y){return sin(th(y)*JK+JP);}
uniform float uFt;  // the fluid's own clock
// The great storm keeps to our side of the planet and wanders a little, like something that knows it is being looked at.
vec2 stormAt(){return vec2(.24+.30*sin(uFt*.0041-.9),.10);}
vec2 toStorm(vec2 p){vec2 e=p-stormAt();e.x-=TAU*floor(e.x/TAU+.5);return e*vec2(1.,1.85)/.20;}
vec2 dep(sampler2D fl,vec2 p,float h){vec2 v=textureLod(fl,fuv(p),0.).ba;return p-h*textureLod(fl,fuv(p-v*h*.5),0.).ba;}
`;
const CUBIC = `vec4 cub(sampler2D t,vec2 uv){ivec2 n=textureSize(t,0);vec2 p=uv*vec2(n)-.5,i=floor(p),f=p-i;vec4 r=vec4(0);
 vec2 w[4];w[0]=f*(-.5+f*(1.-.5*f));w[1]=1.+f*f*(-2.5+1.5*f);w[2]=f*(.5+f*(2.-1.5*f));w[3]=f*f*(-.5+.5*f);
 for(int y=0;y<4;y++)for(int x=0;x<4;x++){ivec2 c=ivec2(i)+ivec2(x-1,y-1);c.x=((c.x%n.x)+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);r+=texelFetch(t,c,0)*w[x].x*w[y].y;}return r;}
`;
SH.flVort = FLU + CUBIC + `in vec2 vUv;out vec4 o;uniform sampler2D uZ,uFlow;uniform sampler3D uN3;uniform float uH,uFirst;uniform vec3 uKick;
void main(){vec2 p=fpos(vUv);float e=.02,edge=1.-smoothstep(1.7,2.2,abs(p.y)),U=.0095;
 float zt=-U*(jet(p.y+e)-jet(p.y-e))/(2.*e)*edge;vec3 s=sph(p);
 float n=texture(uN3,s*1.05+uKick).x+.6*texture(uN3,s*1.9+uKick.zxy).x;float z;
 if(uFirst>.5)z=zt+n*.25*edge;
 else{vec2 q=dep(uFlow,p,uH);z=cub(uZ,fuv(q)).x+.20*(q.y-p.y)*edge;z+=(zt-z)*(1.-exp(-uH/300.));z+=n*.029*sqrt(uH)*edge*(.45+.55*cos(th(p.y)*JK+JP)*cos(th(p.y)*JK+JP));z*=exp(-uH/700.);}
 vec2 d=toStorm(p);float r2=dot(d,d);float zs=-.36*(1.-r2*.62)*exp(-r2*.85);z=mix(z,zs,exp(-r2*.9)*(1.-exp(-uH/14.)));
 z=mix(0.,z,1.-smoothstep(2.0,2.3,abs(p.y)));o=vec4(clamp(z,-.8,.8),0.,0.,1.);}`;
SH.flFft = `uniform sampler2D uA;uniform int uN,uNs,uVert;uniform float uDir;out vec4 o;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);int i=uVert==1?c.y:c.x,h=uNs/2,e=(i/uNs)*h+i%h,q=e+uN/2;float a=uDir*6.2831853*float(i%uNs)/float(uNs);vec2 w=vec2(cos(a),sin(a));
 vec2 A=texelFetch(uA,uVert==1?ivec2(c.x,e):ivec2(e,c.y),0).xy,b=texelFetch(uA,uVert==1?ivec2(c.x,q):ivec2(q,c.y),0).xy;o=vec4(A+vec2(w.x*b.x-w.y*b.y,w.x*b.y+w.y*b.x),0.,1.);}`;
// vorticity spectrum -> velocity, packed as one complex field u + iv. Eddies are screened beyond a certain size (as in a real gas giant), so bands survive.
SH.flSolve = `uniform sampler2D uA;out vec4 o;void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=textureSize(uA,0);vec2 m=vec2(c)-vec2(greaterThanEqual(c,n/2))*vec2(n);
 vec2 k=vec2(m.x,m.y*6.2831853/4.712389),z=texelFetch(uA,c,0).xy;float K=dot(k,k);if(K<.5){o=vec4(0,0,0,1);return;}
 float f=exp(-pow(length(m/vec2(n))*2.6,6.))/((K+(abs(m.x)>.5?49.:0.))*float(n.x*n.y));o=vec4((k.x*z.x-k.y*z.y)*f,(k.x*z.y+k.y*z.x)*f,0.,1.);}`;
SH.flTrace = FLU + CUBIC + `in vec2 vUv;layout(location=0)out vec4 D;layout(location=1)out vec4 M;uniform sampler2D uDye,uMapT,uFlow;uniform float uH;uniform vec2 uKeep;
void main(){vec2 p=fpos(vUv),q=dep(uFlow,p,uH),u=fuv(q),s=q-p;D=vec4((cub(uDye,u).x+s.y)*exp(-uH/55.),0.,0.,1.);
 vec4 m=cub(uMapT,u)+s.xyxy;M=vec4(m.xy*uKeep.x,m.zw*uKeep.y);}`;
// Everything the giant needs to know about motion: fine eddies riding the gas (rg, a true curl) and the fluid's own velocity (ba).
SH.flFlow = FLU + `in vec2 vUv;out vec4 o;uniform sampler2D uV,uMapT;uniform sampler3D uN3;uniform vec4 uWave;uniform vec3 uOa,uOb;
vec4 bil(sampler2D t,vec2 uv){ivec2 n=textureSize(t,0);vec2 q=uv*vec2(n)-.5,i=floor(q),f=q-i;ivec4 c=ivec4(ivec2(i),ivec2(i)+1);c.xz=((c.xz%n.x)+n.x)%n.x;c.yw=clamp(c.yw,0,n.y-1); // 32-bit textures are not filterable everywhere
 return mix(mix(texelFetch(t,c.xy,0),texelFetch(t,c.zy,0),f.x),mix(texelFetch(t,c.xw,0),texelFetch(t,c.zw,0),f.x),f.y);}
float psi(vec2 p){vec4 m=bil(uMapT,fuv(p));float a=texture(uN3,sph(p+m.xy)*.86+uOa).x*uWave.x+texture(uN3,sph(p+m.zw)*.86+uOb).x*uWave.y;
 float J=jet(p.y),r2=dot(toStorm(p),toStorm(p));return a*uWave.z*(.0155+.0115*(1.-J*J))*.050*(1.-.94*exp(-r2*.55));}
void main(){vec2 p=fpos(vUv);float e=.0065,b=1.-smoothstep(1.9,2.32,abs(p.y));
 vec2 v=texelFetch(uV,ivec2(gl_FragCoord.xy),0).xy;o=vec4(vec2(psi(p-vec2(0.,e))-psi(p+vec2(0.,e)),psi(p+vec2(e,0.))-psi(p-vec2(e,0.)))/(2.*e),v*b+vec2(-.0024,0.));}`;
SH.giant = `in vec2 vUv;out vec4 o;uniform sampler3D uN3;uniform sampler2D uDye,uMapT,uDye0,uMapT0,uFlow,uFlow0;uniform float uBreath,uDream,uAge,uMixF,uStep;uniform vec4 uWave;uniform vec3 uPl,uRingN,uOa,uOb;` + DISC + FLU + CUBIC + `
const float NB=17.;
const vec3 B[17]=vec3[17](vec3(.030,.085,.120),vec3(.060,.180,.215),vec3(.150,.330,.340),vec3(.130,.090,.150),vec3(.420,.150,.170),vec3(.800,.500,.370),
 vec3(.560,.190,.130),vec3(.200,.055,.085),vec3(.780,.420,.260),vec3(.930,.760,.580),vec3(.800,.470,.330),vec3(.380,.120,.140),vec3(.150,.075,.130),vec3(.700,.460,.330),
 vec3(.230,.390,.390),vec3(.070,.200,.240),vec3(.030,.090,.130));
vec3 ramp(float y){float x=clamp(y*.5+.5,0.,.9999)*(NB-1.);int i=int(x);float f=fract(x);f=f*f*(3.-2.*f);return mix(B[i],B[i+1],f);}
void main(){vec2 q=(vUv*2.-1.)*1.02;float r2=dot(q,q);if(r2>1.045){o=vec4(0);return;}if(r2>.998)q*=sqrt(.998/r2);
 vec3 R,U,F;discBasis(R,U,F);float so=dot(uRingN,F),co=sqrt(max(1.-so*so,0.)),z=sqrt(max(1.-dot(q,q),0.));
 vec3 m=vec3(q.x,q.y*co+z*so,z*co-q.y*so);float mu=clamp(m.y,-.9998,.9998);vec2 p=vec2(atan(m.x,m.z),.5*log((1.+mu)/(1.-mu)));
 vec2 e=toStorm(p);float sd=length(e),hold=1.-.92*exp(-sd*sd*.55);
 // the storm winds the gas around it into arms: a fixed, area-preserving twist that dies away with distance
 {float tw=2.4*exp(-sd*sd*.24),cs=cos(tw),sn=sin(tw);p+=(vec2(cs*e.x-sn*e.y,sn*e.x+cs*e.y)-e)*.20/vec2(1.,1.85);}vec2 p0=p;
 for(int i=0;i<15;i++){vec2 u=fuv(p);p-=mix(textureLod(uFlow0,u,0.).xy,textureLod(uFlow,u,0.).xy,uMixF)+vec2(jet(p.y)*.021*hold,0.);}
 // gas that has been thrown far is pulled back a little: very long throws fold the colours into sand
 float J0=length(p-p0);p=p0+(p-p0)*mix(1.,.62,smoothstep(.10,.28,J0));
 // Two neighbouring states of the fluid, each carried on to this very moment and faded into one another, so a step never shows
 vec2 p1=dep(uFlow,p,uAge),p2=dep(uFlow0,p1,uStep);vec4 M1=cub(uMapT,fuv(p1))+(p1-p).xyxy,M2=cub(uMapT0,fuv(p2))+(p2-p).xyxy,M=mix(M2,M1,uMixF);
 float dy=mix(cub(uDye0,fuv(p2)).x*exp(-(uAge+uStep)/55.)+p2.y-p.y,cub(uDye,fuv(p1)).x*exp(-uAge/55.)+p1.y-p.y,uMixF);
 vec3 sa=sph(p+M.xy),sb=sph(p+M.zw);
 #define TWO(k,o) ((texture(uN3,sa*k+o+uOa).x*uWave.x+texture(uN3,sb*k+o+uOb).x*uWave.y)*uWave.z)
 float n=TWO(1.1,0.),f1=TWO(vec3(1.4,7.,1.4),.3),f2=TWO(vec3(2.,17.,2.),.7);
 float y=th(p.y+dy)+n*.026+f1*.018;vec3 c=ramp(y);
 c=mix(c,ramp(y+.11)*1.08,smoothstep(.0,.55,f1)*.55);           // fine streaks borrowed from the next band
 c*=1.+f2*.55+n*.30;
 float lace=1.-smoothstep(.0,.26,abs(f1+n*.5));c=mix(c,c*vec3(1.22,1.12,1.02)+.025,lace*.35*(1.-smoothstep(.3,.9,abs(mu))));
 // the great storm: collar, iris, pupil
 float ang=atan(e.y,e.x),fib=sin(ang*3.+log(sd+.05)*7.-uFt*.035)*.5+.5,fib2=sin(ang*7.-log(sd+.05)*11.-uFt*.05+n*5.)*.5+.5;
 float w=n*.10+f1*.05,d=sd+w;vec3 iris=mix(vec3(.50,.13,.085),vec3(.86,.40,.22),fib*.6+fib2*.3);iris=mix(iris,vec3(.92,.66,.45),smoothstep(.50,.80,d));
 float pu=.20+.05*uBreath*uDream;iris=mix(vec3(.060,.085,.105),iris,smoothstep(pu-.09,pu+.17,d));
 c=mix(c,iris,(1.-smoothstep(.60,1.15,d))*.86);c=mix(c,vec3(.90,.72,.55),exp(-pow(abs(d-1.10)/.20,2.))*(.42+.25*fib));{float arm=sin(ang*2.+log(sd+.05)*6.-uFt*.03+n*3.)*.5+.5;c=mix(c,mix(vec3(.42,.13,.11),vec3(.90,.70,.52),arm),smoothstep(1.05,1.35,d)*(1.-smoothstep(1.5,2.5,d))*.42);}
 // slow embers under the night clouds: each patch swells and fades over many seconds
 float gl=texture(uN3,m*1.3+vec3(0.,uFt*.004,.4)).x*.6+texture(uN3,sa*3.1+vec3(.2,uFt*.0065,0.)).x*.5;
 float em=smoothstep(.16,.42,gl)*(.35+.65*smoothstep(-.1,.35,f1+.1));
 o=vec4(max(c,0.),em);}`;
// Runs the fluid. One step covers half a second of world time and is cut into about fifty small jobs spread over the frames.
class Weather {
  constructor(n3) {
    const gl = GLX.gl, R = gl.REPEAT, W = this.W = 1024, H = this.H = 512, f32 = { fmt: gl.RG32F, nearest: true }, t = (k, o) => Array.from({ length: k }, o);
    this.n3 = n3; this.t = 0; this.h = .65; this.per = .5;   // fluid seconds per step, world seconds per step
    this.jobs = []; this.n = 1; this.seed = 5;
    this.pr = {}; for (const k of ["flVort", "flFft", "flSolve", "flTrace", "flFlow"]) this.pr[k] = GLX.program(k, SH.full, SH[k]);
    this.z = t(2, () => GLX.target(GLX.tex(W, H, f32))); this.f = t(2, () => GLX.target(GLX.tex(W, H, f32)));
    this.d = t(3, () => { const x = GLX.target([GLX.tex(W, H, f32), GLX.tex(W, H, { fmt: gl.RGBA32F, nearest: true })]); GLX.bind(x); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return x; });
    this.v = t(3, () => { const x = GLX.target(GLX.tex(W, H, { wrapS: R })); GLX.bind(x); gl.clear(gl.COLOR_BUFFER_BIT); return x; });
    this.run(1); for (let i = 0; i < 260; i++) { this.run(i < 200 ? 1.6 : 1.1); if (i % 8 === 7) GLX.gl.flush(); }         // a few minutes of weather before anyone looks
    this.run(this.h); this.plan(this.h);
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  clock(t) { const T = 72, a = t / T, b = a + .5, pa = a % 1, wa = 1 - Math.abs(2 * pa - 1), wb = 1 - wa, o = (k, s) => [s, (k * .37 + s) % 1, (k * .23) % 1];
    return { ea: Math.floor(a), eb: Math.floor(b), uWave: [wa, wb, 1 / Math.sqrt(wa * wa + wb * wb), 0], uOa: o(Math.floor(a), 0), uOb: o(Math.floor(b), .5) }; }
  // Lay out the jobs that turn state n into state n+1. Nothing on show changes until they are all done.
  plan(h) {
    const gl = GLX.gl, p = this.pr, J = this.jobs = [], [Z0, Z1] = this.z, [, D0, D1] = this.d, [V0, V1, V2] = this.v, t1 = this.t + h, c0 = this.clock(this.t), c1 = this.clock(t1);
    const draw = (to, pr, u) => { GLX.bind(to); GLX.use(pr, u); GLX.tri(); }, strips = (k, to, pr, u) => { for (let i = 0; i < k; i++) J.push(() => {
      const q = this.H / k; gl.enable(gl.SCISSOR_TEST); GLX.bind(to); gl.scissor(0, i * q, this.W, q); GLX.use(pr, u); GLX.tri(); gl.disable(gl.SCISSOR_TEST); }); };
    const uKick = [this.rnd(), this.rnd(), this.rnd()]; let src = Z1.texs[0];
    const fft = dir => { for (const [uVert, uN] of [[0, this.W], [1, this.H]]) for (let uNs = 2; uNs <= uN; uNs *= 2) { const s = src, to = this.f[0].texs[0] === s ? this.f[1] : this.f[0]; J.push(() => draw(to, p.flFft, { uA: s, uN, uNs, uVert, uDir: dir })); src = to.texs[0]; } };
    J.push(() => draw(Z1, p.flVort, { uZ: Z0, uFlow: V1, uN3: this.n3, uH: h, uFt: t1, uFirst: this.t ? 0 : 1, uKick }));
    fft(-1); { const s = src, to = this.f[0].texs[0] === s ? this.f[1] : this.f[0]; J.push(() => draw(to, p.flSolve, { uA: s })); src = to.texs[0]; } fft(1);
    strips(4, D1, p.flTrace, { uDye: D0.texs[0], uMapT: D0.texs[1], uFlow: V1, uFt: t1, uH: h, uKeep: [c0.ea === c1.ea ? 1 : 0, c0.eb === c1.eb ? 1 : 0] });
    strips(4, V2, p.flFlow, { uV: src, uMapT: D1.texs[1], uN3: this.n3, uFt: t1, ...c1 });
    this.n = J.length; this.hNow = h; this.done = 0;
  }
  swap() { this.z.reverse(); this.d.push(this.d.shift()); this.v.push(this.v.shift()); this.t += this.hNow; }
  run(h) { this.plan(h); this.jobs.forEach(j => j()); this.at = 0; this.swap(); }
  step(dt) {
    this.at += Math.min(dt / this.per, 1) * this.n;                    // a slow machine or a hidden tab just loses a little weather
    if (this.at >= this.n) { while (this.done < this.n) this.jobs[this.done++](); this.at = Math.min(this.at - this.n, this.n * .9); this.swap(); this.plan(this.h); }
    while (this.done < Math.floor(this.at)) this.jobs[this.done++]();
  }
  get env() { const f = this.at / this.n, c = this.clock(this.t), c2 = this.clock(this.t + f * this.h); if (c2.ea === c.ea && c2.eb === c.eb) c.uWave = c2.uWave; return { uDye0: this.d[0].texs[0], uMapT0: this.d[0].texs[1], uDye: this.d[1].texs[0], uMapT: this.d[1].texs[1], uStep: this.h, uFlow0: this.v[0], uFlow: this.v[1], uMixF: f, uAge: f * this.h, uFt: this.t + f * this.h, ...c }; }
}

// ---- Ring profile: radius 1.2 to 2.7 planet radii along x; colour in rgb, opacity in alpha ----
SH.rings = HASH + `in vec2 vUv;out vec4 o;
float n1(float x,int s){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h3(ivec3(int(i),s,3)).x,h3(ivec3(int(i)+1,s,3)).x,f);}
float gap(float r,float c,float w,float k){return 1.-k*(1.-smoothstep(w*.55,w,abs(r-c)));}
float g2(float x){return exp(-x*x);}
void main(){float r=1.2+vUv.x*1.5;
 float g=n1(r*23.,1)*.30+n1(r*61.,2)*.26+n1(r*140.,3)*.24+n1(r*310.,4)*.20;
 float hf=mix(n1(r*140.,5),n1(r*330.,6),.5),br=n1(r*9.,7);
 float D=smoothstep(1.25,1.34,r)*(1.-smoothstep(1.42,1.47,r))*(.04+.16*smoothstep(.45,.75,g));
 float C=smoothstep(1.43,1.46,r)*(1.-smoothstep(1.655,1.67,r))*(.14+.55*smoothstep(.48,.66,g)*br+.20*hf);
 float Bz=smoothstep(1.655,1.675,r)*(1.-smoothstep(2.028,2.035,r))*(.52+.62*smoothstep(.34,.62,g)-.55*smoothstep(.55,.8,hf)*(1.-smoothstep(.35,.75,br)));
 float Z=smoothstep(2.03,2.04,r)*(1.-smoothstep(2.11,2.12,r))*(.025+.35*smoothstep(.70,.82,n1(r*90.,8)));
 float A=smoothstep(2.108,2.116,r)*(1.-smoothstep(2.468,2.475,r))*(.32+.50*smoothstep(.36,.64,g)-.16*hf);
 A*=gap(r,2.39,.012,.96)*gap(r,2.447,.004,.9);
 float E=g2((r-2.565)/.0065)*.62+smoothstep(2.47,2.52,r)*(1.-smoothstep(2.56,2.69,r))*.07*(.4+g)+g2((r-2.528)/.003)*.25;
 float a=clamp(D+C+Bz*gap(r,1.79,.006,.75)*gap(r,1.915,.010,.6)+Z+A+E,0.,.97);
 vec3 c=mix(vec3(.50,.27,.23),vec3(.86,.60,.44),smoothstep(1.35,1.72,r));c=mix(c,vec3(.92,.78,.63),smoothstep(1.68,1.9,r));
 c=mix(c,vec3(.62,.66,.65),smoothstep(1.96,2.2,r));c=mix(c,vec3(.44,.62,.70),smoothstep(2.25,2.6,r));
 c=mix(c,c*vec3(1.12,.80,.76),smoothstep(.45,.8,n1(r*17.,9))*.8);c=mix(c,c*vec3(.72,.98,1.06),smoothstep(.55,.85,n1(r*31.,10))*.6);
 c*=.62+.37*n1(r*200.,11)+.38*g;o=vec4(c,a);}`;

// ---- Travelling waves in the ice ----
// Angle in the gap moon's frame, radius in planet radii. R,G are the outgoing/incoming
// characteristics of a damped radial wave. In one step each travels exactly one row
// (no radial diffusion); all four fields are also carried round at the local orbital rate.
// B is excess ice in temporary aggregates, A is the radial deflection of the grooves.
const ORBITS = `uniform vec4 uOrbit; // angles of the two moons and two embedded shepherds
const float RM=2.075,RO=2.80,TURN=6.2831853;
`;
SH.ringStep = ORBITS + `in vec2 vUv;out vec4 o;uniform sampler2D uPrev;uniform sampler3D uN3;
uniform float uStep,uSeed;
float bell(float x){return exp(-x*x);}
// Two displaced lobes: the inner stream overtakes the shepherd, the outer falls behind.
float prop(float x,float a){float y=sin(a)*17.;return (bell(x+1.)*bell(y-1.)-bell(x-1.)*bell(y+1.))*smoothstep(.8,1.,cos(a));}
// Localised forcing at orbital commensurabilities. The rhythm is an overtone of the
// moons' synodic beat, exaggerated relative to orbit for readable radial propagation.
float launch(float x,float phase){return bell(x/.007)*(.24*cos(phase)+.045*cos(phase*2.));}
void main(){vec2 cell=1./vec2(textureSize(uPrev,0));float r=1.2+1.5*vUv.y,a=(vUv.x-.5)*TURN;
 float b=a+uOrbit.x-uOrbit.y,beat=uOrbit.x-uOrbit.y;
 float omega=.0068*pow(RM/r,1.5);vec2 q=vUv-vec2((omega-.0068)*uStep/TURN,0.);
 vec2 s=textureLod(uPrev,q,0.).ba;
 float outW=textureLod(uPrev,q-vec2(0.,cell.y),0.).r*.982;
 float inW=textureLod(uPrev,q+vec2(0.,cell.y),0.).g*.976;
 // Inner resonances 2:1, 3:2, 4:3; outer 4:3 and 7:6. Both spirals trail.
 float m=.81+.26*cos(2.*b-a),n2=.82+.24*sin(3.*a-b);
 outW+=m*(launch(r-RM*.62996,8.*a-49.*beat+sin(b))+launch(r-RM*.76314,6.*a-39.*beat+.9*sin(3.*a)));
 outW+=n2*(launch(r-RO*.62996,8.*b-54.*beat+.7*cos(2.*a))+launch(r-RO*.76314,9.*b-43.*beat+.6*sin(5.*b))
          +launch(r-RO*.82548,12.*b-61.*beat+cos(4.*a)));
 inW+=m*(launch(r-RM*1.21141,8.*a+42.*beat+sin(3.*b))+launch(r-RM*1.10823,7.*a+66.*beat+.8*sin(b)));
 float x=r-RM,y=a*sign(-x),edge=bell((abs(x)-.043)/.028);
 float wake=edge*sign(x)*sin(y*43.+.7+(abs(x)-.043)*59.)*bell(y/.36)*smoothstep(-.03,.07,y);
 float lobes=prop((r-1.79)/.014,a+uOrbit.x-uOrbit.z)+prop((r-2.39)/.016,a+uOrbit.x-uOrbit.w);
 float bend=mix(s.y,wake+.48*lobes,.19);
 // Collisions in a compression feed clumps; shear stretches them as they disperse.
 vec3 p=vec3(cos(a),sin(a),r*6.);float n=texture(uN3,p*1.25+vec3(.23,.1,uSeed)).x;
 float ice=mix(s.x,smoothstep(.22,.62,n+.23*(outW+inW)+.38*abs(bend))-.12,.052);
 float rim=smoothstep(0.,.05,min(vUv.y,1.-vUv.y));
 o=vec4(outW*rim,inW*rim,ice,bend);}`;

class RingIce {
  constructor(n3, time) {
    const gl = GLX.gl;
    this.pr = GLX.program("ringStep", SH.full, SH.ringStep); this.n3 = n3;
    this.layers = [0, 1].map(() => GLX.target(GLX.tex(512, 512, { wrapS: gl.REPEAT, mips: true })));
    // 2.25 s per row: ~0.0013 planet radii/s. Pre-roll six minutes; mip only the two states on show.
    const pre = 160;
    this.h = 2.25; this.t = time - pre * this.h;
    GLX.bind(this.layers[0]); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    for (let i = 0; i <= pre; i++) this.advance(i >= pre - 1);
  }
  orbits(t) {
    // Reduce in double precision. All phase multipliers in the forcing are integers.
    const turn = 2 * Math.PI, rate = r => .0068 * (2.075 / r) ** 1.5;
    return [(2.2 + t * .0068) % turn, (1.2 + t * .0041) % turn, (4.1 + t * rate(1.79)) % turn, (3.4 + t * rate(2.39)) % turn];
  }
  advance(mip) {
    const [src, dst] = this.layers; this.t += this.h;
    GLX.bind(dst); GLX.use(this.pr, { uPrev: src, uN3: this.n3, uOrbit: this.orbits(this.t), uStep: this.h, uSeed: (this.t * .0019) % 1 }); GLX.tri();
    if (mip) GLX.mips(dst);
    this.layers.reverse();
  }
  step(time) {
    // Interpolate two completed states. No catch-up loop after a sleep or seek:
    // keep the ice in the moon's frame and let it relax to the new forcing.
    if (time < this.t - this.h || time >= this.t + this.h) this.t = time + this.h;
    if (time >= this.t) this.advance(true);
    return { uIce0: this.layers[1], uIce1: this.layers[0], uIceMix: 1 + (time - this.t) / this.h, uOrbit: this.orbits(time) };
  }
}

// ---- Nebula, the whole sphere in the frame of the stars; alpha is star density ----
SH.nebula = `in vec2 vUv;out vec4 o;uniform sampler3D uN3;
float f(vec3 p){float r=0.,a=.5;for(int i=0;i<6;i++){r+=a*texture(uN3,p).x;p=p*2.03+.17;a*=.55;}return r;}
float rg(vec3 p){float r=0.,a=.5;for(int i=0;i<6;i++){r+=a*(1.-min(abs(texture(uN3,p).x)*4.2,1.));p=p*2.07+.31;a*=.52;}return r;}
void main(){float la=(vUv.y-.5)*3.1415927,lo=vUv.x*6.2831853;vec3 d=vec3(cos(la)*sin(lo),sin(la),-cos(la)*cos(lo));
 vec3 w=vec3(f(d*.33),f(d*.33+4.1),f(d*.33+7.7));float a=f(d*.45+w*.55),b=f(d*.75+w*.9+2.),c=f(d*1.5+w*.7+5.);
 vec3 ax=normalize(vec3(.50,.66,.30));float x=dot(d,ax)+a*.42+.05;float band=exp(-x*x*11.),core=exp(-x*x*60.);
 float lane=smoothstep(.38,.80,rg(d*.42+w*.55+1.3))*(1.-smoothstep(.0,.45,abs(x+.03+b*.25)));  // dark filaments along the band
 float dust=smoothstep(-.05,.38,c+a*.7);
 vec3 teal=vec3(.045,.20,.26),rose=vec3(.50,.10,.17),gold=vec3(1.,.60,.36),vio=vec3(.17,.10,.34);
 vec3 col=teal*smoothstep(-.10,.45,b)*1.1+rose*smoothstep(.02,.48,a+c*.45)*1.1+vio*smoothstep(-.05,.4,c-b*.4)*.55;
 col*=band*(.45+.9*smoothstep(-.2,.4,c));col+=gold*(core*.20*smoothstep(-.25,.3,c)+pow(smoothstep(.02,.52,b+a*.6),4.)*band*.9);
 float dark=(1.-.86*lane)*mix(1.,.35,dust);col*=dark;col+=mix(vec3(.004,.011,.018),teal*.20,smoothstep(-.1,.5,b+w.y*.5));
 o=vec4(max(col,0.),clamp((band*.55+core*.6)*dark+.10,0.,1.));}`;

// ---- Veil: aurora curtains and the dream mandala, in the same panorama mapping as uPano ----
SH.veil = HASH + ENV + `in vec2 vUv;out vec4 o;uniform sampler2D uN2;
float mandala(float an,float rho,float t){vec2 a=vec2(cos(an*6.),cos(an*12.)*.5);
 vec2 q=vec2(a.x*.055+rho*.09,rho*.30-t*.0016);vec2 w=texture(uN2,q*.8+vec2(a.y*.03,t*.0005)).rg-.5;
 float l=texture(uN2,q+w*.12).b,m=texture(uN2,q*2.1+w*.2+vec2(a.y*.05,-t*.0007)).b;return smoothstep(.56,.86,l)+.5*smoothstep(.56,.88,m);}
vec3 aurora(vec3 d){if(d.y<.01||uAur<.004)return vec3(0);vec3 s=vec3(0);float t=uTime,j=fract(h3(ivec3(int(gl_FragCoord.x),7,5)).x+gl_FragCoord.y*.25),sl=log2(length(d.xz)/(d.y+.17)*2.17)-2.6; // detail finer than one step is left out
 for(int i=0;i<42;i++){float k=(float(i)+j)/42.,h=1.+k*1.25;vec2 q=d.xz*h/(d.y+.17)*.078+vec2(.31,.12);  // a column of air keeps its q at every height, so rays stand upright
  float m=smoothstep(.40,.58,textureLod(uN2,q*.31+vec2(t*.0005,.4),2.).r);if(m<.01)continue;
  vec2 w=textureLod(uN2,q*.42+vec2(t*.0008,-t*.0005),2.).rg-.5;vec2 qq=q*.52+w*.55+vec2(-t*.0006,t*.0009);float v=textureLod(uN2,qq,1.5).g-.5,v2=textureLod(uN2,qq*.8+.37,1.5).r-.52;
  if(min(abs(v),abs(v2))>.16)continue;
  vec2 fo=textureLod(uN2,q*2.1+w*.8+vec2(t*.0011,-t*.0007),1.).rg-.5;v+=fo.x*.10;v2+=fo.y*.10;float cut=exp(-abs(v)*(46.+20.*k))+.40*exp(-abs(v2)*56.);if(cut<.02||k-.07-fo.y*.22<0.)continue;                 // folds
  float gap=smoothstep(.30,.52,textureLod(uN2,q*1.3-w*.6+vec2(.2,t*.0006),1.5).g);                            // breaks along the curtain
  if(gap<.01)continue;
  float ra=textureLod(uN2,q*4.6+w*1.4+t*.0010,max(sl+2.2,1.)).r*.45+textureLod(uN2,q*12.+w*2.-t*.0013,max(sl+3.6,.5)).g*.35+textureLod(uN2,q*27.+t*.0009,max(sl+4.75,.5)).r*.20;ra=smoothstep(.37,.63,ra);
  float z=k-.10-fo.y*.22-.05*ra;if(z<0.)continue;                                                            // the hem wanders with the folds
  float top=.16+.84*ra*ra;
  float c=cut*m*gap*mix(.22,1.5,ra)*(exp(-z*z*4.2/(top*top))+.35*exp(-z*9.))*smoothstep(0.,.13,z);
  vec3 col=mix(vec3(.10,.66,.50),vec3(.12,.42,.62),smoothstep(.08,.42,z));col=mix(col,vec3(.52,.20,.48),smoothstep(.32,.85,z));col=mix(col,col*iri(v*3.+k*.6)*1.7,.22*uDream);
  s+=col*c;}s*=uAur*.36*smoothstep(.01,.20,d.y);return s/(1.+1.6*max(s.g,s.b));}
void main(){float az=(vUv.x-.5)*6.2831853,el=vUv.y*vUv.y*1.5707963;vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));vec3 c=aurora(d)*(1.-.6*smoothstep(.70,.93,dot(d,uPl))); // quieter around the giant
 float dk=clamp(uNight*uNight+uEcl*.35,0.,1.)*smoothstep(.50,.95,uDream);
 if(dk>.003){vec3 X=normalize(cross(vec3(0,1,0),uPl)),Y=cross(uPl,X);float rh=acos(clamp(dot(d,uPl),-1.,1.)),an=atan(dot(d,Y),dot(d,X)+1e-6);
  float m=mandala(an+uTime*.0021,rh*1.3-.02*uBreath,uTime)*smoothstep(.23,.36,rh)*(1.-smoothstep(.50,1.25,rh));
  float zr=1.5707963-el;m+=mandala(az-uTime*.0017,zr*1.1+3.7,uTime)*(1.-smoothstep(.35,1.0,zr))*smoothstep(.0,.10,zr);
  c+=iri(rh*1.1+m*.25)*m*dk*.042;}
 o=vec4(c,1.);}`;

SH.sky = HASH + ENV + ORBITS + `uniform sampler2D uN2,uGiant,uNeb,uRing,uVeil,uIce0,uIce1;uniform float uIceMix;uniform sampler3D uN3;uniform vec4 uMetA[3],uMetB[3];uniform vec3 uMid,uStX,uStY,uStZ;uniform float uTwi,uCloud;` + DISC + `
const float PR=2.36,PD=10.,PA=.238266;
float sq(float x){return x*x;}float t0(float r){return uTime*r;}
vec3 air(vec3 d){float y=max(d.y,0.),s=dot(d,uSun),f=s*.5+.5;
 float toSun=dot(normalize(d.xz+1e-5),normalize(uSun.xz+1e-5))*.5+.5;
 vec3 h=mix(uAnti,uHor,smoothstep(.05,1.,toSun));if(uCloud>.001){vec2 sh=d.xz/(length(d.xz)+1e-4);float b=textureLod(uN2,sh*.13+vec2(t0(.00085),t0(.0004)),1.).r*.65+textureLod(uN2,sh*.37+vec2(-t0(.0011),y*.5),1.).g*.35; // light and cloud shadow wander through the haze
  h*=1.+uCloud*(smoothstep(.36,.64,b)-.55)*.42;}
 vec3 c=mix(h,uMid,1.-exp(-y*(8.-2.5*toSun+9.*uEcl)));c=mix(c,uZen,1.-exp(-y*y*5.-y*1.1));
 // opposite the sun at twilight: the planet's own shadow rising, with a rose belt above it
 float an=sq(1.-toSun)*uTwi;c*=1.-an*.35*exp(-sq(y/.07));c+=vec3(.30,.105,.135)*an*exp(-sq((y-.17)/.085))*.55+vec3(.02,.15,.16)*an*exp(-sq((y-.36)/.13))*.55;
 c+=uGlow*(pow(f,10.)*.34*exp(-y*(3.4+3.*uTwi))+pow(f,80.)*.62*exp(-y*1.1));
 c+=uSunCol*uSunVis*(pow(max(s,0.),60.)*.035+pow(max(s,0.),420.)*.12+pow(max(s,0.),3200.)*.6);return c;}
// One star per cell of a cube map; pw sets how rare the bright ones are.
vec3 stars(vec3 d,float n,float dens,float k,float pw){vec3 a=abs(d);int f=a.x>a.y&&a.x>a.z?0:a.y>a.z?1:2;vec2 p=(f==0?d.yz/a.x:f==1?d.zx/a.y:d.xy/a.z)*n,ip=floor(p);
 int sd=int(n)*8+f*2+(d[f]>0.?1:0);vec3 h=h3(ivec3(ivec2(ip),sd));if(h.x>dens)return vec3(0);k*=smoothstep(0.,.3,1.-h.x/dens); // a star fades in and out as the density around it drifts, never pops

 vec3 q=h3(ivec3(ivec2(ip),sd+4001));vec2 g=(ip+.5+(q.yz-.5)*.66)/n;vec3 s=normalize(f==0?vec3(sign(d.x),g):f==1?vec3(g.y,sign(d.y),g.x):vec3(g,sign(d.z)));
 float px=max(uPx,.0006);vec3 e=d-s;float r2=dot(e,e)/(px*px);if(r2>60.)return vec3(0);
 float m=pow(q.x,pw)*10.+.16,tw=.94+.06*sin(uTime*(.2+h.z*.3)+h.y*90.);
 vec3 c=mix(vec3(1.,.80,.66),vec3(.76,.87,1.),smoothstep(.15,.8,h.z));return c*m*k*tw*.60*(exp(-r2*.62)+.03*smoothstep(2.,8.,m)*exp(-r2*.12));}
// A far spiral galaxy. The arms are a density wave turning as one; the stars run through them on their own rigid annuli, brightening as they pass, so nothing winds up.
vec3 galaxy(vec3 d,vec3 c,float R,float inc,float pa,float seed,float detail){vec3 e=d-c;if(dot(e,e)>R*R)return vec3(0);vec3 X=normalize(cross(vec3(.13,.9,.41),c)),Y=cross(c,X);X=X*cos(pa)+Y*sin(pa);Y=cross(c,X);
 vec2 q=vec2(dot(e,X),dot(e,Y)/inc)/R;float r=length(q);if(r>1.)return vec3(0);float th=atan(q.y,q.x),t=uTime,wv=th+log(r+.05)*2.35+t*.0042,arm=.5+.5*cos(2.*wv);
 float ca=cos(t*.0042),sa=sin(t*.0042);vec2 qr=vec2(ca*q.x-sa*q.y,sa*q.x+ca*q.y);float gl=log2(uPx/R*164.),cl=textureLod(uN2,qr*.16+seed,max(gl,0.)).g,fi=textureLod(uN2,qr*.42+seed*1.7,max(gl+1.4,0.)).r;
 float a=pow(arm,2.4)*(.35+1.5*smoothstep(.34,.68,cl)),lane=smoothstep(.55,1.,.5+.5*cos(2.*wv+1.1))*smoothstep(.08,.25,r),ed=1.-smoothstep(.5,1.,r);
 vec3 o=vec3(1.,.74,.50)*(exp(-r*r*190.)*.95+exp(-r*11.)*.42)+mix(vec3(.70,.50,.42),vec3(.32,.52,.66),smoothstep(.08,.5,r))*(a*.50*exp(-r*2.6)*smoothstep(.02,.16,r)+.10*exp(-r*3.4))+vec3(.75,.28,.36)*a*smoothstep(.56,.76,fi)*.22*exp(-r*2.);
 o*=1.-.55*lane*(.5+fi);
 if(detail>.5&&r>.12){float n=13.,an=floor(r*n),cells=5.+an*3.,w=.0024/(.18+an/n),x=fract(th/6.2831853+.5+t*w)*cells;vec3 h=h3(ivec3(int(an),int(x),int(seed*97.)+31));
  float t0=((floor(x)+.5+(h.x-.5)*.7)/cells-t*w-.5)*6.2831853,r0=(an+.5+(h.y-.5)*.7)/n;vec2 g=(q-vec2(cos(t0),sin(t0))*r0)*vec2(1.,inc)*R/max(uPx,.0006);o+=mix(vec3(1.,.8,.62),vec3(.6,.8,1.),h.z)*exp(-dot(g,g)*.6)*.34*pow(h.z,3.)*(.15+a);}
 return o*ed;}
vec4 ringS(float r,float w){return textureLod(uRing,vec2((r-1.2)/1.5,.5),clamp(log2(max(w,1e-6)*2048./1.5)-.35,0.,10.));}
vec4 moon(vec3 d,vec3 c,float r,vec3 tint){float a=length(d-c);if(a>r*1.1)return vec4(0);vec3 u=normalize(cross(vec3(0,1,0),c)),v=cross(c,u);
 vec2 q=vec2(dot(d-c,u),dot(d-c,v))/r;float l=dot(q,q),z=sqrt(max(0.,1.-l));vec3 n=u*q.x+v*q.y-c*z;
 float m=texture(uN3,n*.45+c).x,t=texture(uN3,n*1.3+m*.2).x,cr=1.-smoothstep(0.,.10,abs(texture(uN3,n*.9+c*2.).x-.05));
 float li=smoothstep(-.03,.9,dot(n,uSun));vec3 al=tint*(.62+m*.9+t*.6+cr*.10);
 return vec4(al*(li*1.15+uShine*.5*max(dot(n,uPl),0.)+.006)+tint*vec3(.25,.6,.75)*pow(1.-z,4.)*li*.5,1.-smoothstep(1.-uPx*2.2/r,1.,sqrt(l)));}
// Small moons that travel in the ring plane; w is the radius. The first one keeps a gap in the rings clear.
vec4 moonlet(float R,float w,float a){vec3 X=normalize(cross(uRingN,vec3(0,0,1))),Z=cross(uRingN,X);return vec4((X*cos(a)+Z*sin(a))*R,w);}
// The wave map and the etched 1-D profile have separate pixel footprints. Only a
// shepherd's wake moves the etching itself; thin lines elsewhere stay perfectly still.
vec4 ringD(vec3 h,float r,float w,float da,vec3 axis){
 float a=atan(dot(h,cross(uRingN,axis)),dot(h,axis));vec2 uv=vec2(.5+a/TURN,(r-1.2)/1.5);
 float lod=max(0.,log2(float(textureSize(uIce0,0).x)*max(w/1.5,da/TURN)));
 vec4 f=mix(textureLod(uIce0,uv,lod),textureLod(uIce1,uv,lod),uIceMix);
 // Leave room for the local steepening of the profile where it is bent.
 float u=r-.007*f.a;w*=1.+.32*smoothstep(.01,.4,abs(f.a));
 vec4 T=.5*(ringS(u-.25*w,.76*w)+ringS(u+.25*w,.76*w));
 float d=clamp(.21*f.r+.115*f.g+.26*f.b+.17*f.a,-.46,.46);
 // Pearly flanks and small pools of scattered light where the ice gathers.
 float gl=smoothstep(.18,.76,f.b+.42*d);
 T.a*=1.+d*(1.-T.a);T.rgb*=1.+vec3(.57,.76,.9)*d+vec3(.16,.19,.21)*gl;return T;}
float moonShade(vec3 n,vec4 M){vec3 e=M.xyz-n;float s=dot(e,uSun);if(s<0.)return 1.;return .10+.90*smoothstep(M.w*.55,M.w*1.25,length(e-uSun*s));}
// rgb is premultiplied light, a is coverage; body is how much of that is the planet rather than ring.
vec4 giant(vec3 d,float dark,out float body){body=0.;float cd=dot(d,uPl);if(cd<.70)return vec4(0);vec3 C=uPl*PD;float b=dot(d,C),q=b*b-(PD*PD-PR*PR);
 float off=acos(clamp(cd,-1.,1.))-PA;vec3 pc=vec3(0);float pa=0.,tp=1e9,dn=dot(d,uRingN);dn=abs(dn)<1e-4?1e-4:dn;float tr=dot(C,uRingN)/dn;
 vec4 M1=moonlet(RM,.020,uOrbit.x),M2=moonlet(RO,.034,uOrbit.y);float sN=dot(uRingN,uSun);
 vec4 ring=vec4(0);
 if(tr>0.){vec3 h=(d*tr-C)/PR;float r=length(h);if(r>1.2&&r<2.7){vec3 hh=h/r;vec3 gr=(hh-uRingN*(dot(hh,d)/dn));gr-=d*dot(gr,d);float w=length(gr)*tr/PR*uPx;
  vec3 gt=cross(uRingN,hh);gt-=uRingN*(dot(gt,d)/dn);
  vec4 T=ringD(hh,r,w,length(gt)*tr/PR*uPx/r,M1.xyz);float el=abs(sN),A=T.a;
  float X=dot(h,uSun),pd=sqrt(max(dot(h,h)-X*X,0.)),bk=max(-X,0.),pn=.02+.085*bk*bk,ux=1.-.045*bk*bk;float sh=X>0.?1.:smoothstep(ux-pn,ux+pn*.8,pd); // the shadow narrows and softens with distance, so its edge bends
  vec3 shc=mix(vec3(sh),vec3(sh,sh*sh,sh*sh*sh),.7); // sunset light through the planet's air tints the shadow's edge
  float lit=smoothstep(-.02,.02,-sN*dn);float fw=max(dot(d,uSun),0.),phs=pow(fw,8.)*.8+pow(fw,60.)*.9;
  float side=dot(hh,normalize(cross(uRingN,uPl)));
  float dif=A*(.40+.60*smoothstep(.0,.30,el)),tra=A*(1.12-A)*1.25;
  float I=mix(tra*(.5+.5*smoothstep(0.,.3,el)),dif,lit)*.68+tra*phs*.60;I*=.94;
  vec3 rc=mix(T.rgb,T.rgb*iri(r*.9-uTime*.004+side*.25)*1.75,.05+.16*uDream);
  vec3 c=rc*I*shc;c+=rc*A*(vec3(.010,.022,.030)+uShine*.10);
  ring=vec4(c,clamp(A*1.02,0.,1.));}}
 if(q>0.&&b>0.){tp=b-sqrt(q);vec3 n=(d*tp-C)/PR,R,U,F;discBasis(R,U,F);
  vec2 uv=vec2(dot(n,R),dot(n,U))/1.02*.5+.5;float ts=float(textureSize(uGiant,0).x);vec4 t=textureLod(uGiant,uv,clamp(log2(uPx*2.06*ts)-.25,0.,5.));
  float nl=dot(n,uSun),mu=max(dot(n,-d),0.);float li=smoothstep(-.10,1.,nl);li=li*(.55+.45*li)*.52;
  float st=-dot(n,uRingN)/(abs(sN)<2e-3?(sN<0.?-2e-3:2e-3):sN);if(st>0.){float r=length(n+uSun*st);if(r>1.2&&r<2.7)li*=1.-.80*ringD(n+uSun*st,r,.012+.02*(1.-mu),.015,M1.xyz).a*smoothstep(.01,.08,abs(sN));}
  li*=moonShade(n,M1)*moonShade(n,M2);
  vec3 al=t.rgb;vec3 c=al*li*mix(vec3(1.10,.42,.26),vec3(1.),smoothstep(-.04,.42,nl));c*=.30+.70*pow(mu,.55);
  float fr=pow(1.-min(mu,1.),3.2);c+=mix(vec3(.10,.34,.42),vec3(.30,.62,.70),li)*fr*smoothstep(-.22,.55,nl)*.62;
  float nt=1.-smoothstep(-.18,.16,nl);                               // night side
  vec3 ec=mix(vec3(.95,.26,.09),vec3(.24,.52,.80),smoothstep(-.35,.25,n.y+.35*sin(uv.x*9.)));
  c+=al*vec3(.030,.058,.080)*(.35+.65*mu)*(1.+.25*uBreath)+ec*t.a*nt*(.095+.03*uPulse)*(.3+.7*mu);
  float cs=max(dot(d,uSun),0.);c+=mix(vec3(1.,.30,.13),vec3(1.,.74,.50),pow(cs,12.))*(pow(1.-min(mu,1.),7.)*1.5+pow(1.-min(mu,1.),2.6)*.42*smoothstep(-.75,.35,nl)*(1.-uEcl))*pow(cs,7.); // light bent round the limb
  vec3 e1=normalize(cross(uRingN,F)),e2=cross(e1,uRingN);float ph=atan(dot(n,e1),dot(n,e2))/6.2831853,co=acos(clamp(dot(n,uRingN),-1.,1.));
  float cn=textureLod(uN2,vec2(ph,uTime*.0006),1.).r-.5,rays=textureLod(uN2,vec2(ph*3.,.3+uTime*.0011),1.).g;float ov=exp(-sq((co-.33-cn*.22)/.034))+.30*exp(-sq((co-.27-cn*.3)/.09));
  c+=mix(vec3(.06,.75,.62),vec3(.45,.20,.75),smoothstep(.40,.62,rays))*ov*(.35+1.3*smoothstep(.35,.7,rays))*nt*.15*dark;
  pc=c;pa=smoothstep(0.,uPx*1.5,-off);}
 float ta=1.-(1.-pa)*(1.-ring.a);vec4 res=tr<tp?vec4(ring.rgb+pc*pa*(1.-ring.a),ta):vec4(ring.rgb*(1.-pa)+pc*pa,ta);
 body=pa*(tr<tp?1.-ring.a:1.);
 for(int i=0;i<2;i++){vec4 M=i==0?M1:M2;vec3 P=C+M.xyz*PR;float L=length(P);P/=L;float rr=M.w*PR/L,a=length(d-P);if(a<rr*1.3){float A=1.-smoothstep(rr-uPx*.8,rr+uPx*.8,a);if(tp<L)A*=1.-pa;A*=smoothstep(.05,.24,d.y); // low ones dissolve in the haze
  vec3 n=normalize((d-P)/rr-d*sqrt(max(1.-a*a/(rr*rr),0.)));res=mix(res,vec4(vec3(.78,.66,.56)*(smoothstep(-.05,.9,dot(n,uSun))*.9+.075)+uMid*.72*(1.-dark),1.),A);}}
 return res;}
// Pixel footprint in cloud-plane units, without derivatives so the panorama and the view behave alike.
float cloudPx(vec3 d){float y=d.y+.14;return uPx*(1./y+length(d.xz)/(y*y));}
// Horizon-hugging banks, a mid-level veil with lit edges, and high mother-of-pearl wave clouds. Premultiplied.
vec4 clouds(vec3 d,float dark){if(d.y<.002)return vec4(0);float t=uTime,s=max(dot(d,uSun),0.);vec4 r=vec4(0);
 vec2 sx=normalize(uSun.xz+1e-4);float az=dot(normalize(d.xz+1e-5),sx)*.5+.5;
 // mid-level veil: its density is found first, because the mother-of-pearl film only lives on its thin edges
 vec2 vq=d.xz/(d.y+.085),va=vq*vec2(.050,.080)+vec2(t*.00072,t*.00029),vw=texture(uN2,va*.55).rg-.5;
 float vn=texture(uN2,va+vw*.36).r*.62+texture(uN2,va*2.7+vw*.9-t*.0003).g*.26+texture(uN2,va*7.3+vw*1.7+t*.0002).r*.12,cov=.545+.035*sin(t*.011)-uCloud*.058;
 float film=smoothstep(cov-.15,cov+.05,vn);film*=film;
 // nacreous
 {vec2 q=d.xz/(d.y+.14);vec2 a=q*.050+vec2(t*.00022,-t*.00013);vec2 w=texture(uN2,a*.7+.2).rg-.5;float m=texture(uN2,a*.8+w*.25+vec2(.05,.90)).r;m=smoothstep(.38,.74,m)*film*mix(.22,1.,1.-smoothstep(.925,.972,dot(d,uPl)));
  if(m>0.){float ph=dot(q,vec2(.80,.60))*8.5+w.x*26.+w.y*12.;float wv=.5+.5*sin(ph);wv=mix(wv,.5,smoothstep(.6,2.5,cloudPx(d)*8.5));
   float rip=.5+.5*sin(dot(q,vec2(.80,.60))*46.+w.x*95.+w.y*60.);rip=mix(rip,.5,smoothstep(.5,2.2,cloudPx(d)*46.));float fine=texture(uN2,vec2(ph*.045,dot(q,vec2(-.60,.80))*.040)+w*.1).g;float th=m*(.30+.70*wv)*(.40+1.2*fine)*(.72+.42*rip);
   float ed=th*(1.-.35*th);vec3 ir=iri(th*1.15+s*.9+w.y*.8);ir=mix(vec3(.66),ir,.32*smoothstep(.10,.45,th)*(.22+.78*s)); // colour only toward the sun, and never in the faint rim
   vec3 L=(uSunCol*uSunVis*(.075+.30*pow(s,5.))+uGlow*(.24+.35*az)+uHor*.18*uTwi)*(1.-.9*uEcl)+vec3(.55,.24,.13)*uEcl*.10+uShine*.55+vec3(.004,.010,.013)*uNight;L=mix(L,vec3(dot(L,vec3(.4,.45,.15))),.65);L/=1.+1.1*max(L.r,L.b);
   float al=ed*smoothstep(.03,.24,d.y);r=vec4(ir*L*.80*al,al*.32);}}
 // mid-level veil
 {vec2 a=va,w=vw;float n=vn,D=smoothstep(cov,cov+.20,n);
  if(D>0.){vec2 b=a+sx*.030;float n2=texture(uN2,b+w*.36).r*.68+texture(uN2,b*2.7+w*.9-t*.0003).g*.32;float lit=clamp(.45+(n-n2)*4.2,0.,1.);float thin=exp(-D*1.6);
   vec3 c=mix(uAmb*.62,uMid*.7,.35)+(uGlow*(.30+.7*az)*.62+uSunCol*uSunVis*(.055+.75*pow(s,18.)))*lit*(.35+.9*thin)+uShine*vec3(.55,.8,1.)*(.3+lit)*.55;
   float al=D*(.72-.36*uNight)*mix(.45-.27*uCloud,1.,1.-smoothstep(.925,.972,dot(d,uPl)))*smoothstep(.004,.12,d.y);r=vec4(r.rgb*(1.-al)+c*al,1.-(1.-r.a)*(1.-al));}}
 // far banks
 {float A=atan(d.x,-d.z)/6.2831853,e=d.y;vec2 w=textureLod(uN2,vec2(A*3.+t*.00012,e*1.1),2.).rg-.5;float lb=clamp(log2(uPx*12000.),0.,6.),n=textureLod(uN2,vec2(A*4.+t*.00018,e*4.6+.3)+w*vec2(.10,.16),max(lb-1.9,0.)).r*.7+textureLod(uN2,vec2(A*13.-t*.0002,e*17.)+w*.3,lb).g*.3;
  float dayl=smoothstep(.25,.6,uSun.y)*(1.-uEcl);float D=smoothstep(.50-.04*dayl,.66-.06*dayl,n)*smoothstep(.003,.03,e)*(1.-smoothstep(.05,.26,e));
  if(D>0.){float f=e-.018;float n2=textureLod(uN2,vec2(A*4.+t*.00018,f*4.6+.3)+w*vec2(.10,.16),max(lb-1.9,0.)).r*.7+textureLod(uN2,vec2(A*13.-t*.0002,f*17.)+w*.3,lb).g*.3;float under=clamp(.35+(n-n2)*mix(5.,-5.,dayl),0.,1.);
   vec3 h=mix(uAnti,uHor,az);vec3 c=mix(h*vec3(.50,.40,.44),uMid*.50,.45)+(uGlow*az*az*.42+uSunCol*uSunVis*.03*az)*under+h*.25*under;
   c=mix(c,mix(mix(h,uMid,.55)*.86,vec3(.78,.72,.63),under*under),dayl*.70);float al=D*mix(.55,.60,dayl);r=vec4(r.rgb*(1.-al)+c*al,1.-(1.-r.a)*(1.-al));}}
 return r;}
vec3 sky(vec3 d,float detail){vec3 base=air(d);float ext=exp(-.05/(max(d.y,0.)+.028)),dark=clamp(uNight+uEcl*.60,0.,1.),cs=dot(d,uSun);
 vec3 far=vec3(0),st=vec3(0);if(dark>.01){vec3 s=vec3(dot(uStX,d),dot(uStY,d),dot(uStZ,d)); // the star field wheels slowly round a pole
  vec3 wp=texture(uN3,s*.45+vec3(0.,fract(uTime*.0009),.2)).yzw,g=normalize(s+wp*.038);           // and the gas drifts through it
  vec4 N=textureLod(uNeb,vec2(atan(g.x,-g.z)/6.2831853,asin(clamp(g.y,-1.,1.))/3.1415927+.5),0.);float gr=texture(uN3,g*1.7+vec3(.3,0.,fract(uTime*.0013))).x;far=N.rgb*.40*(1.+.9*gr);
  if(detail>.5){float k=N.a*min(1.,.0011/uPx),cl=smoothstep(.02,.30,texture(uN3,s*1.15+.4).x);k*=.45+.9*cl; // gathered into loose clusters along the band
   st=(stars(s,20.,.05+.07*k,.55,16.)+stars(s,57.,.010+.12*k,.17,9.)+stars(s,141.,.30*k*k,.085,4.))*dark*dark*ext;}
  far+=galaxy(s,vec3(.4422,.4176,-.7938),.050,.52,.6,.13,detail)*.34+galaxy(s,vec3(.5723,.5312,.6248),.036,.34,2.1,.57,detail)*.24;far*=dark*dark*ext;}
 float off=acos(clamp(dot(d,uPl),-1.,1.))-PA;vec3 X=normalize(cross(vec3(0,1,0),uPl)),Y=cross(uPl,X);
 float open=uSunVis,ec=uEcl;
 if(ec>.002&&off>-.02){ // corona: long pearly streamers, combed by slow noise
  float an=atan(dot(d,Y),dot(d,X))/6.2831853,o=max(off,0.);float s1=textureLod(uN2,vec2(an*2.,uTime*.0007+o*.10),1.).r,s2=textureLod(uN2,vec2(an*7.+o*.12,.4-uTime*.0009),1.).g;
  float st=smoothstep(.30,.72,s1*.65+s2*.35);float g=exp(-o*(17.-11.*st))*(.08+.92*st*st)*.38+exp(-o*46.)*.28;
  vec3 cc=mix(vec3(1.,.80,.62),vec3(.50,.40,.52),smoothstep(0.,.30,o));cc=mix(cc,cc*iri(o*2.6+st*.4)*1.6,.12+.18*uDream);far+=cc*g*ec*ext*.78;}
 far+=uSunCol*smoothstep(.99984,.99991,cs)*24.*ext;
 vec4 ma=moon(d,uMoonA,.030,vec3(.60,.72,.72)),mb=moon(d,uMoonB,.0125,vec3(.92,.52,.36));float veil=mix(.42,.9,dark);
 far=mix(far,ma.rgb*veil,ma.a);far=mix(far,mb.rgb*veil,mb.a);
 float body;vec4 g=giant(d,dark,body);float hz=exp(-.045/(max(d.y,0.)+.04));
 far+=st*(1.-max(ma.a,mb.a))*(1.-smoothstep(.0,.40,g.a));far*=(1.-g.a)*(1.-.55*g.a);far+=g.rgb*mix(.62,1.,dark)*ext;
 // refracted light: a hair-thin hot ring with a coloured skirt while the sun is hidden
 float ao=off>0.?off:-off*1.9,rs=pow(max(cs,0.),9.);far+=(mix(vec3(1.,.42,.20),vec3(1.,.86,.70),rs)*exp(-ao*300.)*1.25+vec3(1.,.36,.17)*exp(-ao*60.)*.34+vec3(.30,.22,.30)*exp(-ao*17.)*.16)*rs*ec*ext;
 // the thin lit air above the day-side limb
 vec3 ln=normalize(d-uPl*dot(d,uPl)+1e-6);if(off>-.004)far+=vec3(.22,.56,.66)*exp(-max(off,0.)*260.)*smoothstep(-.15,.8,dot(ln,uSun))*.30*ext*(1.-g.a);
 // diamond ring
 float bead=4.*open*(1.-open);if(bead>.001){vec3 sp=normalize(uSun-uPl*dot(uSun,uPl)+1e-6);vec3 P=uPl*cos(PA)+sp*sin(PA);float a=length(d-P);far+=vec3(1.,.90,.76)*bead*(exp(-a*a*9000.)*9.+exp(-a*34.)*.8+exp(-a*10.)*.09);}
 float oc=mix(.16*body+.34*(g.a-body),.90*body+.78*(g.a-body),dark)*hz;vec3 bb=base;
 if(body>.0&&dark<.99){ // by day the planet is a ghost that tints the air in front of it, bands and all
  float b=dot(d,uPl)*PD,q=b*b-(PD*PD-PR*PR);vec3 n=(d*(b-sqrt(max(q,0.)))-uPl*PD)/PR,R,U,F;discBasis(R,U,F);vec3 t=textureLod(uGiant,vec2(dot(n,R),dot(n,U))/2.04+.5,clamp(log2(uPx*2.06*float(textureSize(uGiant,0).x))-.25,0.,5.)).rgb;
  float mu=max(dot(n,-d),0.);bb*=mix(vec3(1),.30+1.38*t*vec3(1.06,.98,.94),body*hz*(1.-dark)*(.45+.5*mu));}
 vec3 col=far+bb*(1.-clamp(oc,0.,.92));
 for(int i=0;i<3;i++){float k=uMetA[i].w;if(k<=0.||k>=1.)continue;vec3 A=uMetA[i].xyz,B=uMetB[i].xyz;float h=k*1.25,l=max(h-.38,0.);
  vec3 P=mix(A,B,h),Q=mix(A,B,l),e=P-Q;float u=clamp(dot(d-Q,e)/max(dot(e,e),1e-6),0.,1.);float r=length(d-Q-e*u);float w=max(uPx*.8,.0007);
  col+=mix(vec3(.2,.75,.8),vec3(1.,.9,.75),u)*exp(-r*r/(w*w*(.3+u)))*u*u*u*uMetB[i].w*7.*sin(k*3.14159)*(.2+.8*dark);}
 {vec2 vu=panoUv(d);float vy=1./float(textureSize(uVeil,0).y);col+=(textureLod(uVeil,vu-vec2(0.,vy),0.).rgb+textureLod(uVeil,vu+vec2(0.,vy),0.).rgb)*.5*(1.-.72*g.a)*ext;} // four rows together cancel the march's jitter
 vec4 c=clouds(d,dark);col=col*(1.-c.a)+c.rgb;return max(col,0.);}
`;
SH.skyView = SH.sky + `in vec3 vDir;out vec4 o;void main(){vec3 d=normalize(vDir);
 vec3 e=normalize(vec3(d.x,max(d.y,.0005),d.z));o=vec4(sky(e,1.),1.);}`;
SH.skyPano = SH.sky + `in vec2 vUv;out vec4 o;void main(){float az=(vUv.x-.5)*6.2831853,el=vUv.y*vUv.y*1.5707963;
 vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));o=vec4(min(sky(d,0.),vec3(9.)),1.);}`;
