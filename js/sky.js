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
// The eddies of the two states on show, side by side: the giant's face reads both fifteen times a pixel, and so needs one look-up for the pair.
SH.flPair = `uniform sampler2D uFlow0,uFlow;out vec4 o;void main(){ivec2 c=ivec2(gl_FragCoord.xy);o=vec4(texelFetch(uFlow0,c,0).xy,texelFetch(uFlow,c,0).xy);}`;
// First half of the giant: where on the globe the gas in each pixel came from, by the two offset maps, and (in w) the latitude whose colour it has.
SH.giantF = `in vec2 vUv;layout(location=0) out vec4 o;layout(location=1) out vec4 oy;uniform sampler2D uDye,uMapT,uDye0,uMapT0,uFlow,uFlow0,uFlows;uniform float uAge,uMixF,uStep;uniform vec3 uPl,uRingN;` + DISC + FLU + CUBIC + `
void main(){vec2 q=(vUv*2.-1.)*1.02;float r2=dot(q,q);if(r2>1.045){o=oy=vec4(0);return;}if(r2>.998)q*=sqrt(.998/r2);
 vec3 R,U,F;discBasis(R,U,F);float so=dot(uRingN,F),co=sqrt(max(1.-so*so,0.)),z=sqrt(max(1.-dot(q,q),0.));
 vec3 m=vec3(q.x,q.y*co+z*so,z*co-q.y*so);float mu=clamp(m.y,-.9998,.9998);vec2 p=vec2(atan(m.x,m.z),.5*log((1.+mu)/(1.-mu)));
 vec2 e=toStorm(p);float sd=length(e),hold=1.-.92*exp(-sd*sd*.55);
 // the storm winds the gas around it into arms: a fixed, area-preserving twist that dies away with distance
 {float tw=2.4*exp(-sd*sd*.24),cs=cos(tw),sn=sin(tw);p+=(vec2(cs*e.x-sn*e.y,sn*e.x+cs*e.y)-e)*.20/vec2(1.,1.85);}vec2 p0=p;
 for(int i=0;i<15;i++){vec2 u=fuv(p);vec4 f=textureLod(uFlows,u,0.);p-=mix(f.xy,f.zw,uMixF)+vec2(jet(p.y)*.021*hold,0.);}
 // gas that has been thrown far is pulled back a little: very long throws fold the colours into sand
 float J0=length(p-p0);p=p0+(p-p0)*mix(1.,.62,smoothstep(.10,.28,J0));
 // Two neighbouring states of the fluid, each carried on to this very moment and faded into one another, so a step never shows
 vec2 p1=dep(uFlow,p,uAge),p2=dep(uFlow0,p1,uStep);vec4 M1=cub(uMapT,fuv(p1))+(p1-p).xyxy,M2=cub(uMapT0,fuv(p2))+(p2-p).xyxy,M=mix(M2,M1,uMixF);
 float dy=mix(cub(uDye0,fuv(p2)).x*exp(-(uAge+uStep)/55.)+p2.y-p.y,cub(uDye,fuv(p1)).x*exp(-uAge/55.)+p1.y-p.y,uMixF);
 o=vec4(sph(p+M.xy),th(p.y+dy));oy=vec4(sph(p+M.zw),0.);}`;
SH.giant = `in vec2 vUv;out vec4 o;uniform sampler3D uN3x;uniform highp sampler2D uFa,uFb;uniform float uBreath,uDream;uniform vec4 uWave;uniform vec3 uPl,uRingN,uOa,uOb;` + DISC + FLU + `
const float NB=17.;const float STEEP=.02;
const vec3 B[17]=vec3[17](vec3(.030,.085,.120),vec3(.060,.180,.215),vec3(.150,.330,.340),vec3(.130,.090,.150),vec3(.420,.150,.170),vec3(.800,.500,.370),
 vec3(.560,.190,.130),vec3(.200,.055,.085),vec3(.780,.420,.260),vec3(.930,.760,.580),vec3(.800,.470,.330),vec3(.380,.120,.140),vec3(.150,.075,.130),vec3(.700,.460,.330),
 vec3(.230,.390,.390),vec3(.070,.200,.240),vec3(.030,.090,.130));
vec3 ramp(float y){float x=clamp(y*.5+.5,0.,.9999)*(NB-1.);int i=int(x);float f=fract(x);f=f*f*(3.-2.*f);return mix(B[i],B[i+1],f);}
void main(){vec2 q=(vUv*2.-1.)*1.02;float r2=dot(q,q);if(r2>1.045){o=vec4(0);return;}if(r2>.998)q*=sqrt(.998/r2);
 vec3 R,U,F;discBasis(R,U,F);float so=dot(uRingN,F),co=sqrt(max(1.-so*so,0.)),z=sqrt(max(1.-dot(q,q),0.));
 vec3 m=vec3(q.x,q.y*co+z*so,z*co-q.y*so);float mu=clamp(m.y,-.9998,.9998);vec2 p=vec2(atan(m.x,m.z),.5*log((1.+mu)/(1.-mu)));
 vec2 e=toStorm(p);float sd=length(e),hold=1.-.92*exp(-sd*sd*.55);
 #define TWO(k,o) ((texture(uN3x,sa*k+o+uOa).x*uWave.x+texture(uN3x,sb*k+o+uOb).x*uWave.y)*uWave.z)
 // Folded gas is finer than a pixel in places. Each pixel is the mean of a few points spread over its own area, so that filaments thin out instead of sparkling.
 // Between pixels everything is read from the neighbour on that side. (The card's own derivatives are shared by blocks of 2x2 pixels, and left beads along every sharp edge.)
 ivec2 ip=ivec2(gl_FragCoord.xy);
 #define FA(I,J) texelFetch(uFa,ip+ivec2(I,J),0)
 #define FB(I,J) texelFetch(uFb,ip+ivec2(I,J),0).xyz
 vec4 A0=FA(0,0),A=A0,da[4]=vec4[4](FA(1,0)-A0,A0-FA(-1,0),FA(0,1)-A0,A0-FA(0,-1));vec3 B0=FB(0,0),sa=A0.xyz,sb=B0,db[4]=vec3[4](FB(1,0)-B0,B0-FB(-1,0),FB(0,1)-B0,B0-FB(0,-1)),c=vec3(0);
 float n=0.,f1=0.,big=.5*length(vec2(da[0].w+da[1].w,da[2].w+da[3].w)),far=1./(1.+max(big-.10,0.)*9.),fray=smoothstep(.004,.030,big)*far,steep=0.;   // fray: where bands slide past each other their border breaks into small curls
 for(int i=0;i<4;i++){float la=length(da[i].xyz),lb=length(db[i]);steep=max(steep,max(max(la,lb),abs(da[i].w)));da[i]=vec4(da[i].xyz*min(1.,.22/max(la,1e-4)),clamp(da[i].w,-.30,.30));db[i]*=min(1.,.22/max(lb,1e-4));}
 int N=steep>STEEP?4:2;                                               // smooth gas needs only two points
 for(int k=0;k<N;k++){vec2 o=(k<2?vec2(.169,.506):vec2(.506,-.169))*((k&1)==0?1.:-1.);int X=o.x>0.?0:1,Z=o.y>0.?2:3;A=A0+da[X]*o.x+da[Z]*o.y;sa=A.xyz;sb=B0+db[X]*o.x+db[Z]*o.y;
  float n_=TWO(1.1,0.),f_=TWO(vec3(1.4,7.,1.4),.3)*far,g_=TWO(vec3(2.,17.,2.),.7)*far,y=A.w+n_*(.026+.006*fray)+f_*(.018+.018*fray)+g_*.010*fray;vec3 e_=ramp(y);
  e_=mix(e_,ramp(y+.11)*1.08,smoothstep(.0,.55,f_)*.55);           // fine streaks borrowed from the next band
  e_*=1.+g_*.55+n_*.30;
  float lace=1.-smoothstep(.0,.26,abs(f_+n_*.5));e_=mix(e_,e_*vec3(1.22,1.12,1.02)+.025,lace*.35*far*(1.-smoothstep(.3,.9,abs(mu))));c+=e_;n+=n_;f1+=f_;}
 c/=float(N);n/=float(N);f1/=float(N);sa=A0.xyz;sb=B0;
 // the great storm: collar, iris, pupil
 float ang=atan(e.y,e.x),fib=sin(ang*3.+log(sd+.05)*7.-uFt*.035)*.5+.5,fib2=sin(ang*7.-log(sd+.05)*11.-uFt*.05+n*5.)*.5+.5;
 float w=n*.10+f1*.05,d=sd+w;vec3 iris=mix(vec3(.50,.13,.085),vec3(.86,.40,.22),fib*.6+fib2*.3);iris=mix(iris,vec3(.92,.66,.45),smoothstep(.50,.80,d));
 float pu=.20+.05*uBreath*uDream;iris=mix(vec3(.060,.085,.105),iris,smoothstep(pu-.09,pu+.17,d));
 c=mix(c,iris,(1.-smoothstep(.70,1.70,d))*.86);c=mix(c,vec3(.90,.72,.55),exp(-pow(abs(d-1.10)/.20,2.))*(.42+.25*fib));{float arm=sin(ang*2.+log(sd+.05)*6.-uFt*.03+n*3.)*.5+.5;c=mix(c,mix(vec3(.42,.13,.11),vec3(.90,.70,.52),arm),smoothstep(1.05,1.35,d)*(1.-smoothstep(1.5,2.5,d))*.42);}
 // slow embers under the night clouds: each patch swells and fades over many seconds
 float gl=texture(uN3x,m*1.3+vec3(0.,uFt*.004,.4)).x*.6+texture(uN3x,sa*3.1+vec3(.2,uFt*.0065,0.)).x*.5;
 float em=smoothstep(.16,.42,gl)*(.35+.65*smoothstep(-.1,.35,f1+.1));
 o=vec4(max(c,0.),em);}`;
// Runs the fluid. One step covers half a second of world time and is cut into about fifty small jobs spread over the frames.
class Weather {
  constructor(n3) {
    const gl = GLX.gl, R = gl.REPEAT, W = this.W = 1024, H = this.H = 512, f32 = { fmt: gl.RG32F, nearest: true }, t = (k, o) => Array.from({ length: k }, o);
    this.n3 = n3; this.t = 0; this.h = .65; this.per = .5;   // fluid seconds per step, world seconds per step
    this.jobs = []; this.n = 1; this.seed = 5;
    this.pr = {}; for (const k of ["flVort", "flFft", "flSolve", "flTrace", "flFlow", "flPair"]) this.pr[k] = GLX.program(k, SH.full, SH[k]);
    this.z = t(2, () => GLX.target(GLX.tex(W, H, f32))); this.f = t(2, () => GLX.target(GLX.tex(W, H, f32)));
    this.d = t(3, () => { const x = GLX.target([GLX.tex(W, H, f32), GLX.tex(W, H, { fmt: gl.RGBA32F, nearest: true })]); GLX.bind(x); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return x; });
    this.v = t(3, () => { const x = GLX.target(GLX.tex(W, H, { wrapS: R })); GLX.bind(x); gl.clear(gl.COLOR_BUFFER_BIT); return x; });
    this.vv = GLX.target(GLX.tex(W, H, { wrapS: R }));
    this.run(1); for (let i = 0; i < 260; i++) { this.run(i < 200 ? 1.6 : 1.1); if (i % 8 === 7) GLX.gl.flush(); }         // a few minutes of weather before anyone looks
    this.run(this.h); this.plan(this.h); this.pair();
  }
  pair() { GLX.bind(this.vv); GLX.use(this.pr.flPair, { uFlow0: this.v[0], uFlow: this.v[1] }); GLX.tri(); }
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
    if (this.at >= this.n) { while (this.done < this.n) this.jobs[this.done++](); this.at = Math.min(this.at - this.n, this.n * .9); this.swap(); this.plan(this.h); this.pair(); }
    while (this.done < Math.floor(this.at)) this.jobs[this.done++]();
  }
  get env() { const f = this.at / this.n, c = this.clock(this.t), c2 = this.clock(this.t + f * this.h); if (c2.ea === c.ea && c2.eb === c.eb) c.uWave = c2.uWave; return { uDye0: this.d[0].texs[0], uMapT0: this.d[0].texs[1], uDye: this.d[1].texs[0], uMapT: this.d[1].texs[1], uStep: this.h, uFlow0: this.v[0], uFlow: this.v[1], uFlows: this.vv, uMixF: f, uAge: f * this.h, uFt: this.t + f * this.h, ...c }; }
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
const BAND = `const vec3 AX=vec3(.183,.824,.536);`;   // pole of the nebula band: it arches low behind the rings and through the far galaxy
SH.nebula = HASH + BAND + `in vec2 vUv;out vec4 o;uniform sampler3D uN3,uN3x;uniform vec3 uX,uY,uZ; // one face of a cube at a time
float N(vec3 p){return texture(uN3x,p).x;}vec3 G(vec3 p){return texture(uN3,p).yzw;}
const mat3 R=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);                                               // each octave lies askew to the last, so that the grid of the noise never shows
// Each look-up of the noise already holds three octaves, so three of them reach from half the sky down to a pixel. The fine ones (q) follow the large bends only half way, or they would be drawn out to threads.
float fb(vec3 p,vec3 q){return N(R*p)+.42*N(R*(R*q)*3.7+.31)+.31*N(q*R*13.1+.73);}
float puff(vec3 p,vec3 q){return .50-abs(N(p*R))*1.5-.44*abs(N(R*q*3.1+.57))-.38*abs(N(R*(R*q)*9.7+.19));}      // billows: round tops with dark seams between
vec3 fold(vec3 d,float s,float a,float b){vec3 p=d+a*G(d*.09+s);p+=b*G(p*.33+s*1.7);return p+b*.13*G(p*2.3+s);}    // large slow bends, and small curls riding on them
// Cold dust: shoals with frayed shores, and long lanes that branch out of them, gathered toward the middle of the band
float dust(vec3 d,vec3 p,float s){float x=dot(d,AX)+N(d*.33+5.2)*.40,m=N(d*.40+8.1+s);vec3 q=p*vec3(.50,.80,.50)*R+s,f=R*mix(d,p,.6)+s;
 float fine=.34*N(f*2.9+.7)+.28*N(f*9.3+.2)+.13*N(f*R*23.+.6);float r=1.-min(abs(N(q+3.3)+fine*.30)*6.,1.),r2=1.-min(abs(N(q*2.3+1.7)+fine*.35)*4.6,1.),r3=1.-min(abs(N(f*5.1+4.2)+fine*.3)*3.6,1.);
 float shoal=smoothstep(.10,.62,N(p*.55+1.9+s)+fine+m*.75+.16*exp(-x*x*60.)),lane=smoothstep(.15,.95,r)*(.45+.55*shoal)+.62*r2*r2*smoothstep(-.12,.30,m+.2*r)+.30*r3*r3*shoal;
 return clamp(.58*shoal+.66*lane,0.,1.)*exp(-x*x*2.6);}
// Hearts: where young stars light the gas from within. xyz: where, w: how wide. They only tint and kindle the gas that is there, so they have its shape and no outline of their own.
const int HN=11;const vec4 HP[HN]=vec4[](vec4(-.515,.640,-.570,.170),vec4(-.150,.720,-.678,.150),vec4(.420,.620,-.663,.185),vec4(-.690,.330,-.645,.120),vec4(.120,.830,-.540,.110),
 vec4(-.930,.330,-.160,.150),vec4(-.800,.080,.590,.170),vec4(.840,.120,-.530,.160),vec4(.930,-.330,.170,.170),vec4(.300,-.560,.770,.180),vec4(-.330,-.330,.880,.150));
const vec3 HC[HN]=vec3[](vec3(.030,.200,.270),vec3(.400,.125,.215),vec3(.390,.205,.140),vec3(.200,.115,.330),vec3(.030,.200,.270),vec3(.400,.125,.215),vec3(.030,.200,.270),vec3(.030,.200,.270),vec3(.390,.205,.140),vec3(.400,.125,.215),vec3(.030,.200,.270));
// Stars too far and too many to tell apart: a fine powder, here and there a grain that just catches the eye.
float powder(vec2 u,float n,int s){u=u*n;vec2 i=floor(u);vec3 h=h3(ivec3(ivec2(i),s));vec2 e=u-i-.32-.36*h.xy;return pow(h.z,7.)*exp(-dot(e,e)*11.);}
void main(){vec2 q=vUv*2.-1.;vec3 d=normalize(uZ+uX*q.x+uY*q.y);
 float w0=N(d*.30),x=dot(d,AX)+w0*.50+.02;vec3 up=normalize(AX-d*dot(AX,d)),L=normalize(up*(-x/sqrt(x*x+.03))+cross(up,d)*.75);  // light comes slantwise from the heart of the band
 vec3 c=vec3(.0014,.0042,.0076),ind=vec3(.034,.056,.150),pet=vec3(.020,.120,.165),lav=vec3(.185,.140,.310),rose=vec3(.32,.160,.260);
 float big=N(d*.34+2.6)+.35*N(d*.9+4.7),band=exp(-x*x*4.2)*(.16+.84*smoothstep(-.34,.24,big)),core=exp(-x*x*30.)*smoothstep(-.02,.34,big);
 vec3 hc=vec3(0);float hs=0.;{vec3 b=d+.16*G(d*.33+2.2)+.05*G(d*1.1+.4);for(int i=0;i<HN;i++){vec3 e=b-HP[i].xyz;float r=dot(e,e)/(HP[i].w*HP[i].w),k=exp(-r*1.1)+.22*exp(-r*.28);hc+=HC[i]*k;hs+=k;}hc/=hs+1e-4;hs=min(hs,1.);}
 float gas=0.;
 // From far to near: each sheet has its own folds, its own hue, and hides a part of what lies behind it.
 for(int i=0;i<4;i++){float k=float(i),near=k/3.;
  if(i==3){float t=dust(d,fold(d,4.6,.10,.030),.37);vec3 dl=normalize(d+L*.009);float t1=dust(dl,fold(dl,4.6,.10,.030),.37);                                             // a bank of cold dust hangs before the last sheet,
   c*=exp(-t*vec3(2.62,2.65,2.68));c+=mix(mix(pet,mix(lav,rose,.4),smoothstep(.1,.7,band)),hc,hs*.8)*.46*clamp((t-t1)*2.6,0.,1.)*(.12+.88*band);gas*=1.-.7*t;}                      // and the light behind catches its shores
  vec3 p=fold(d,k*2.37+.4,.17-.01*k,.036),q=mix(d,p,.5);
  float f=.44+.17*k;vec3 A=vec3(f,f*1.35,f),P=p*A+k*2.63,Q=q*A+k*2.63;float n=fb(P,Q),n1=fb(P+L*.040*f,Q+L*.012*f),b=puff(P*1.6+k,Q*1.6+k),b1=puff((P+L*.018*f)*1.6+k,(Q+L*.007*f)*1.6+k);
  float lo=.07+.04*k-.36*band-.09*hs,h=n+.46*b;                                              // the band is thick with gas; away from it only shreds are left
  float a=smoothstep(lo-.06,lo+.54,h),edge=a*(1.-smoothstep(lo+.12,lo+.50,h)),lit=clamp(.42+((n-n1)+(b-b1))*(1.3+.7*near),0.,3.);lit=1.75*(1.-exp(-lit*.80));
  float warm=clamp(band*1.25-.30,0.,1.)*(.30+.60*lit)*(.40+.60*near);
  vec3 col=mix(mix(ind,pet,smoothstep(0.,.6,near)),mix(lav,rose,smoothstep(-.12,.22,N(d*.55+k+4.4))),min(warm,1.));
 float env=.12+1.04*band;col=mix(col*env,hc*(.55+.45*env),hs*(.42+.11*k));col=mix(col,mix(vec3(dot(col,vec3(.42)))*vec3(1.10,1.,1.08),col*1.25,.45),.38*hs*smoothstep(.75,1.35,lit));float g=.20+.98*lit*lit+.50*edge*lit;c*=1.-.50*a;c+=col*(1.+.30*hs)*a*g*(.80-.10*k);gas+=a*(.4+lit)*.4;
 }
 c+=vec3(.95,.60,.42)*pow(core,1.8)*.08;
 c+=mix(vec3(.95,.80,.74),vec3(.70,.86,1.),smoothstep(-.3,.3,w0))*(powder(vUv,512.,7+int(dot(uZ,vec3(1,2,3))*9.))+.55*powder(vUv+.37,331.,57+int(dot(uZ,vec3(1,2,3))*9.)))*band*band*min(gas,1.6)*.33;
 vec3 p=fold(d,9.1,.17,.042);float t=dust(d,p,0.);
 {float Y=dot(max(c,0.),vec3(.30,.50,.20));c=mix(vec3(Y)*vec3(.92,1.,1.14),c,.92)*mix(1.,.74,smoothstep(.015,.20,Y));}   // quiet gas: a little less colour, and the bright hearts held back, so that planet and medusae lead
 {float y=x+.16*N(d*1.3+5.2),O=smoothstep(.10,.80,exp(-y*y*7.5)*(1.+.55*N(d*1.05+3.1))+.22*hs);c=mix(vec3(.0014,.0042,.0076),c,mix(.17,1.,O));t*=mix(.30,1.,O);}   // one river of gas, thinning into faint veils; on both sides of it the stars have the dark to themselves
 o=vec4(max(c,0.)*1.16,t);o.rgb+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)*.0085*sqrt(o.rgb);}`;

// ---- Veil: aurora curtains and the dream mandala, in the same panorama mapping as uPano ----
SH.veil = HASH + ENV + `in vec2 vUv;out vec4 o;uniform sampler2D uN2;
float mandala(float an,float rho,float t){vec2 a=vec2(cos(an*6.),cos(an*12.)*.5);
 vec2 q=vec2(a.x*.055+rho*.09,rho*.30-t*.0016);vec2 w=texture(uN2,q*.8+vec2(a.y*.03,t*.0005)).rg-.5;
 float l=texture(uN2,q+w*.12).b,m=texture(uN2,q*2.1+w*.2+vec2(a.y*.05,-t*.0007)).b;return smoothstep(.56,.86,l)+.5*smoothstep(.56,.88,m);}
void main(){float az=(vUv.x-.5)*6.2831853,el=vUv.y*vUv.y*1.5707963;vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));vec3 c=vec3(0);
 float dk=clamp(uNight*uNight+uEcl*.35,0.,1.)*smoothstep(.50,.95,uDream);
 if(dk>.003){vec3 X=normalize(cross(vec3(0,1,0),uPl)),Y=cross(uPl,X);float rh=acos(clamp(dot(d,uPl),-1.,1.)),an=atan(dot(d,Y),dot(d,X)+1e-6);
  float m=0.;if(rh>.20&&rh<1.28)m=mandala(an+uTime*.0021,rh*1.3-.02*uBreath,uTime)*smoothstep(.23,.36,rh)*(1.-smoothstep(.50,1.25,rh)); // not worked out where it has no weight
  float zr=1.5707963-el;if(zr<1.03)m+=mandala(az-uTime*.0017,zr*1.1+3.7,uTime)*(1.-smoothstep(.35,1.0,zr))*smoothstep(.0,.10,zr);
  c+=mix(vec3(.16,.55,.62),vec3(.52,.38,.70),.5+.5*sin(rh*5.+m*1.2-uTime*.011))*m*dk*.030;}      // only petrol and violet: no other hue belongs in this night
 o=vec4(c,1.);}`;

// ---- Aurora: curtains of light, seen from below ----
// Each curtain is a line drawn across the sky far overhead and carried for a while by a slowly turning flow, so it folds, curls and lets go
// again without ever winding up. The line lives in a small texture; ribbons are raised on it and drawn into the veil with their rays.
const AUR = { N: 640, C: 4, L: 3, R: 6, X: "-.40", W: "2.10", E: "1.10", w: 1536, h: 512 }; // X, W, E: middle (from the arch), width and height of the great curtain's own map, in radians
SH.aurLine = `in vec2 vUv;out vec4 o;uniform sampler2D uN2;uniform float uTime,uMomT,uNight;uniform vec2 uArch;
// a divergence-free flow of five slowly turning waves; computed, not looked up, so that the folds move without the least tremor
vec2 wv(vec2 P,float a,float k,float ph){vec2 n=vec2(cos(a),sin(a));return vec2(-n.y,n.x)*cos(dot(P,n)*k+ph);}
vec2 drift(vec2 P,float t,float i){float j=i*2.1;return wv(P,.4+.05*sin(t*.007),1.1,t*.016+j)*.55+wv(P,2.1,1.6,1.3-t*.021+j*1.7)*.50+wv(P,3.7+.1*sin(t*.005),2.2,t*.027+j*2.3)*.40+wv(P,5.2,3.0,4.1-t*.024+j)*.30+wv(P,1.2,4.1,t*.031+j*3.1)*.18;}
// The great curtain over the arch is drawn by hand, (azimuth from the arch, distance) along a smooth spline, so that it is never left to the clock.
// uMomT is its own clock in seconds. It begins as a thin far arc (A) along which the light runs; the arc comes toward us and opens its folds (K).
const vec2 A[10]=vec2[10](vec2(0.6,2.98),vec2(0.36,2.95),vec2(0.13,2.9),vec2(-0.09,2.84),vec2(-0.29,2.75),vec2(-0.47,2.64),vec2(-0.64,2.48),vec2(-0.83,2.32),vec2(-1.03,2.18),vec2(-1.28,2.08));
const vec2 K[10]=vec2[10](vec2(0.62,3.05),vec2(0.36,3),vec2(0.12,2.92),vec2(-0.1,2.82),vec2(-0.28,2.68),vec2(-0.44,2.5),vec2(-0.58,2.28),vec2(-0.76,2.06),vec2(-0.98,1.92),vec2(-1.25,1.82));   // it never turns back on itself in the large: folds that do end in hard edges and close into dark holes
vec2 kp(int j){float f=float(j);return mix(A[j],K[j],smoothstep(-2.,58.,uMomT-f*.8))+vec2(.022,.10)*sin(uMomT*.035+f*vec2(1.9,2.7)+uTime*.004);}
vec2 great(float u){float x=clamp(u,0.,.9999)*7.,f=fract(x),g=1.-f;int j=int(x);vec2 p=(kp(j)*g*g*g+kp(j+1)*(3.*f*f*f-6.*f*f+4.)+kp(j+2)*(3.*g*g*g-6.*g*g+4.)+kp(j+3)*f*f*f)/6.;
 p.y*=(1.+.030*sin(u*19.-uTime*.17)+.012*sin(u*37.+uTime*.13))*uArch.y/2.7;{float q=u*43.+1.6*sin(u*9.+uTime*.013)-uTime*.045,am=smoothstep(4.,44.,uMomT-u*6.)*(.62+.38*sin(u*15.+2.+uTime*.021));p.y+=.085*am*cos(q);p.x+=.013*am*sin(q);} // drapery: small folds that turn back on themselves
 p.x+=uArch.x+.16+.018*sin(u*12.-uTime*.15+1.);return p.y*vec2(sin(p.x),-cos(p.x));}
float sq(float x){return x*x;}
// a few slow waves running along the curtain, about -1 to 1
float run(float u,float t,float i){return (sin(u*7.3-t*.085+i*2.1)+.8*sin(u*12.1-t*.061+i*4.3+1.)+.6*sin(u*19.7+t*.071+i*1.7))/1.9;}
void main(){float u=vUv.x,row=floor(gl_FragCoord.y),i=mod(row,4.),t=uTime,v=(u-.5)*2.;float a=2.62+.16*i+v*(2.05-.12*i),r=(2.05+.75*i)*(1.+.22*v*v);bool G=i>2.5;
 vec2 P=r*vec2(sin(a),-cos(a));
 if(G)P=great(u);else for(int k=0;k<14;k++)P+=drift(P,t*1.7,i)*.105;
 float s=u*(7.+3.*mod(i,3.));float gap=smoothstep(G?.10:.34,G?.45:.58,textureLod(uN2,vec2(s*.045+t*.0004,.13+i*.31+t*.0007),2.).r);if(G)gap=.65+.35*gap;
 float hem=(textureLod(uN2,vec2(s*.10-t*.0007,.61+i*.23+t*.0005),1.).g-.5)*.42;
 // How bright (b), how tall (h) and how far gone to shreds (d) the curtain is, place by place: nothing here ever rises or falls everywhere at once.
 float b,h,d=0.,w=run(u,t,i);
 if(G){float T=uMomT;                                                                              // it brightens and dims as one, only a breath later at the near end; the rays rise out of the glow and sink back into it (rays(), in class Aurora)
  b=smoothstep(2.,42.,T-6.*u)*(1.-smoothstep(64.,94.,T));h=mix(.45,1.,smoothstep(4.,44.,T-7.*u))*(1.-.25*smoothstep(60.,90.,T));
  float p=sq((u-(T*.017-.12))/.13),q=sq((u-(T*.015-.62))/.14);float l=exp(-p)+exp(-q);b*=.86+.14*w+.38*l;h*=1.+.10*w+.12*l;}          // two brighter waves follow it
 else{float o=mod(i,2.)<.5?u:1.-u,g=uNight*1.42-.06-.86*o-.12*i*.5;                                    // dusk lets them in from one side, dawn takes them back the same way
  b=smoothstep(0.,.36,g);d=.8*(1.-smoothstep(.05,.5,g));h=mix(.25,1.,smoothstep(.02,.42,g));float l=smoothstep(-.75,.95,w);b*=.30+1.15*l;h*=.68+.42*smoothstep(-.9,1.,run(u+.03,t-3.,i));}
 vec2 Q=round(P*8.)/8.;o=row<3.5?vec4(Q,b*gap*smoothstep(G?.08:0.,G?.36:.24,u)*(1.-smoothstep(G?.60:.76,1.,u)),hem):vec4(P-Q,h,d);} // coarse and fine part apart, so that half floats are exact enough`;
SH.aurV = `uniform sampler2D uLine;uniform vec2 uArch;uniform float uOwn; // uOwn: the great curtain, into its own sharper map
out vec4 vA;out float vI,vD;const int N=${AUR.N};
vec4 L(int k,int i){k=clamp(k,0,N-1);return texelFetch(uLine,ivec2(k,i),0)+vec4(texelFetch(uLine,ivec2(k,i+4),0).xy,0.,0.);}
void main(){int k=gl_VertexID>>1,j=gl_InstanceID,wrap=j&1;j>>=1;int row=j%${AUR.R};j/=${AUR.R};int lay=j%${AUR.L};int i=j/${AUR.L};bool G=uOwn>.5;if(G){j=gl_InstanceID;row=j%${AUR.R};lay=j/${AUR.R};wrap=0;i=3;}

 float z=pow(float(row+(gl_VertexID&1))/${AUR.R}.,1.25);vec4 A=L(k,i);vec2 hd=texelFetch(uLine,ivec2(k,i+4),0).zw;vD=hd.y;vec2 e=(L(k+3,i).xy-L(k-3,i).xy)*.45+(L(k+7,i).xy-L(k-7,i).xy)*.093;float st=length(e)+1e-5;vec2 n=vec2(-e.y,e.x)/st,P=A.xy;
 vec2 bend=(L(k+12,i).xy-2.*A.xy+L(k-12,i).xy)/(9.*st*st);                                      // how tightly the curtain turns here
 float sl=7.+3.*float(i%3),rest=sl*4./float(N),c=abs(dot(n,normalize(P))),fold=c*c/(2.*length(bend)*length(P)+.02);                      // roughly the angle left before it folds back on itself

 // between two close folds the curtain is a short square tile: look a little way along both sides, and let it go where it is about to turn back
 if(i<3){float d0=dot(n,normalize(P)),nb=0.;for(int q=-1;q<2;q+=2){vec2 a=L(k+q*55,i).xy,b=L(k+q*63,i).xy,m=(b-a)*float(q);nb+=dot(vec2(-m.y,m.x),a)/(length(m)*length(a)+1e-5);}A.z*=smoothstep(-.04,.42,(d0*.5+nb*.25)*sign(d0));}
 if(G&&lay==1){float q=.09+.05*sin(float(k)*.011);P=mat2(cos(q),sin(q),-sin(q),cos(q))*P*(.79+.05*sin(float(k)*.017+1.));}   // a second, fainter sheet hangs nearer to us
 P+=n*(G?0.:(float(lay)-1.)*.012)+vec2(.13,.09)*z;                                                 // a little thickness; the rays lean along the planet's field
 float r=length(P),cz=i==3?uArch.x:2.62,h=1.+A.w+z*hd.x*(i==3?1.10:.95+.20*float(i)),el=atan(h-r*r/26.,r);
 float az=atan(P.x,-P.y)-cz;az-=6.2831853*floor(az/6.2831853+.5);float x=(az+cz)/6.2831853+.5-float(wrap);
 float y=sign(el)*sqrt(abs(el)/1.5707963);float ds=az+cz+2.5;ds-=6.2831853*floor(ds/6.2831853+.5);float calm=1.-.72*exp(-ds*ds*3.2);                 // quiet behind the sleeper
 vA=vec4(float(k)/float(N)*sl,z,A.z*calm*smoothstep(.0,i==3?.17:.12,fold)*(i==3?1.12:1.30)*(lay==1?.50:.25)*clamp(rest/st,.30,1.8)*smoothstep(.06,.62,c)/(c+.30)*smoothstep(.02,.16,el),r);vI=float(i);
 if(G){vA.x+=float(lay)*11.3;vA.z=A.z*(lay==1?.62*smoothstep(.20,.48,float(k)/float(N)):.95)*mix(.45,1.,smoothstep(.0,.06,fold))*clamp(rest/st,.55,1.35)*1./(c+.45)*smoothstep(.02,.13,el);
  float q=P.x==0.?0.:atan(P.x,-P.y)-uArch.x-(${AUR.X});q-=6.2831853*floor(q/6.2831853+.5);x=q/${AUR.W}+.5;y=el/${AUR.E};}
 gl_Position=vec4(x*2.-1.,y*2.-1.,0.,1.);} // a sheet seen edge-on dissolves instead of ending in a line`;
SH.aurF = `in vec4 vA;in float vI,vD;out vec4 o;uniform sampler2D uN2;uniform float uTime,uAur;
void main(){float s=vA.x,z=max(vA.y,0.),t=uTime,fw=log2(max(fwidth(s),1e-6)*1024.);bool G=vI>2.5;
 float a=textureLod(uN2,vec2(s*.085+t*.0021,t*.0027+vI*.37),max(fw-3.0,1.5)).r,b=textureLod(uN2,vec2(s*.27-t*.0026,.3+t*.0020+vI*.21),max(fw-1.5,1.5)).g;
 float c=textureLod(uN2,vec2(s*.80+t*.0030,.7+t*.0012),max(fw,2.)).r,f=textureLod(uN2,vec2(s*1.7-t*.0040,.2+t*.0014+vI*.13),max(fw+1.,2.)).g;
 // Rays: fine ones (f, c) stand in bundles (a, b). Bright ones reach high; between them the sheet stays low and dim.
 float w=a*.55+b*.45,ra=smoothstep(.33+.14*vD,.66,w),fi=smoothstep(-.14,.16,(c-.5)*.75+(f-.5)*.65),ry=ra*mix(.42,1.25,fi),len=.13+.80*ra*(.55+.45*fi);
 float up=exp(-pow(z/len,1.35)*2.1)*(1.-smoothstep(.70,1.,z)),hs=.030+.075*b*b+.05*(1.-ra);                 // a clear lower edge, soft upward
 float e=smoothstep(0.,hs,z)*(up*(.16+1.25*ry)+(G?.34:.46)*(.55+.45*fi)*exp(-z*11.));
 vec3 k=mix(vec3(.10,.66,.46),vec3(.10,.42,.60),smoothstep(.08,.36,z));k=mix(k,vec3(.40,.20,.52),smoothstep(.28,.72,z));k=mix(k,vec3(.62,.24,.40),(1.-smoothstep(.0,.055,z))*.45);
 o=vec4(k*e*max(vA.z,0.)*(G?1.122:uAur*0.680)*mix(1.,.25+1.1*ra,vD),0.);}`;
// The great curtain close up: thin sheets, a crisp lower border with a rose hem, and fine rays of many heights that drift along the folds.
SH.aurG = `in vec4 vA;in float vI,vD;out vec4 o;uniform float uTime;
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n1(float x,float k,float w){float i=floor(x),f=x-i;f=f*f*(3.-2.*f);return mix(.5,mix(h2(vec2(i,k)),h2(vec2(i+1.,k)),f),1.-smoothstep(.30,.95,w));}   // rays too fine for the map melt into their mean
float n2(float x,float y,float w){float j=floor(y),f=y-j;f=f*f*(3.-2.*f);return mix(n1(x,j,w),n1(x,j+1.,w),f);}
void main(){float s=vA.x,z=max(vA.y,0.),t=uTime,w=fwidth(s);
 float B=n2(s*2.6-t*.130,t*.040,w*2.6),M=n2(s*11.-t*.52,t*.055+40.,w*11.),F=n1(s*31.-t*1.15,7.,w*31.),H=n1(s*73.-t*1.9,9.,w*73.);
 float b=smoothstep(.16,.86,B*.72+M*.28),m=smoothstep(.18,.86,M*.50+F*.50),f=.55*F+.45*H,ry=mix(.42,1.,b)*mix(.52,1.12,m)*mix(.74,1.26,f),len=.32+(.18+.58*b)*(.45+.55*M)*(.76+.38*F)*mix(1.10,.62,smoothstep(2.2,2.9,vA.w));   // the far folds stay lower than the near ones
 // The lower edge is light running out, nowhere a line: here within a few pixels, there over a degree. Rose is only a breath inside it, where the curtain is bright.
 float so=n2(s*1.3+t*.03,t*.03+80.,w),lo=smoothstep(0.,max(.05+.17*so*so+.03*M,4.*fwidth(z)),z);
 float up=exp(-pow(z/len,1.20)*1.8)*(1.-smoothstep(.70,1.,z)),e=lo*lo*(up*ry+.30*b*exp(-z*8.));
 vec3 k=mix(vec3(.12,.70,.42),vec3(.08,.47,.54),smoothstep(.10,.34,z));k=mix(k,vec3(.13,.26,.62),smoothstep(.20,.46,z));k=mix(k,vec3(.40,.18,.60),smoothstep(.32,.68,z));k=mix(k,vec3(.44,.24,.42),(1.-smoothstep(.02,.10,z))*.42*b);
 o=vec4(k*e*max(vA.z,0.)*1.292,0.);}`;
class Aurora {
  constructor() {
    const gl = GLX.gl; this.line = GLX.target(GLX.tex(AUR.N, AUR.C * 2, { nearest: true })); this.own = GLX.target(GLX.tex(AUR.w, AUR.h, { mips: true }));
    this.p1 = GLX.program("aurLine", SH.full, SH.aurLine); this.p2 = GLX.program("aurora", SH.aurV, SH.aurF); this.p3 = GLX.program("aurG", SH.aurV, SH.aurG);
  }
  bend(env) { if (env.uAur > .004) { GLX.bind(this.line); GLX.use(this.p1, env); GLX.tri(); } }
  great(env) { // the great curtain, while it hangs: only its own piece of sky, at about the resolution of the screen
    const T = env.uMomT, st = (a, b) => { const v = Math.min(1, Math.max(0, (T - a) / (b - a))); return v * v * (3 - 2 * v); };
    if (!(env.uOwn = env.uAur > .004 && T > 0 && T < 94 && env.uNight > 0 ? .01 + .99 * st(8, 38) * (1 - st(58, 84)) : 0)) return; const gl = GLX.gl; // how far the rays stand out of the glow
    GLX.bind(this.own); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    GLX.use(this.p3, env, { uLine: this.line, uOwn: 1 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, AUR.N * 2, AUR.R * 2); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.own.tex); gl.generateMipmap(gl.TEXTURE_2D); // the sea's panorama is much coarser and reads a small level
  }
  draw(env) { // the other curtains, into whatever strip of the veil is bound
    if (env.uAur <= .004) return; const gl = GLX.gl; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    GLX.use(this.p2, env, { uLine: this.line, uOwn: 0 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, AUR.N * 2, 3 * AUR.L * AUR.R * 2); gl.disable(gl.BLEND);
  }
}

// ---- Cloud banks at sunset: a small volume, lit from behind and the side by the low sun ----
// x runs along the sky, y up, z away from us, in tenths of a radian. Heaps of round puffs, with folded noise for the smaller heads and the creases.
SH.bank = HASH + ENV + `in vec2 vUv;out vec4 o;uniform sampler3D uN3;uniform vec3 uMid;uniform float uBank,uBankL,uFair;uniform vec2 uHang; // uHang: where the great medusa hangs at rest
float H(float x){float t=uTime;
 if(uFair>0.){x-=5.*sin(t*.0012);vec4 a=(x-vec4(-17.,-3.4,4.2,17.5))/vec4(3.8,2.3,5.2,3.6);a=exp(-a*a);return uFair*max(0.,dot(a,vec4(1.35,1.75,.92,1.55))*(1.+.34*sin(x*1.9+t*.0017))-.05);}  // by day: a few small fair-weather heaps, low over the sea, drifting
 vec3 a=(x-vec3(-13.6+.5*sin(t*.004),10.6+.6*sin(t*.0031),-8.2))/vec3(4.3,5.8,5.0);a*=a;a*=a;a.y*=a.y;a=exp(-a);float d=x-uHang.x,l=(d+.40)/.95;l*=l;   // under the bell a valley: a lower tower on its sunward side, a saddle below the arms, and the great tower beside it
 a.y=max(a.y*1.06*smoothstep(.60,1.85,d),max(.40*exp(-l*l),.20*smoothstep(-1.4,-.5,d)*step(d,4.)));
 return max(dot(a.xy,vec2(2.5,3.2)),a.z*.74);} // left, right, and a low shelf that runs on behind the whole arch

float sq(float x){return x*x;}
float dens(vec3 p,int n){float f=-3.,t=uTime,g0=p.x>0.&&uHang.x>0.?uHang.x-4.95:0.;   // the heaps at the right keep their places under the bell in every window
 for(int j=-1;j<2;j++){float c=floor((p.x-g0)/1.5)+float(j);vec3 h=h3(ivec3(int(c),7,91)),g=h3(ivec3(int(c),8,92));float x=(c+.5+(h.x-.5)*.7)*1.5+g0,e=H(x)*(.62+.62*h.y);if(e<.15)continue;
  for(int k=0;k<3;k++){float u=float(k),R=(e*(.36-.075*u)+.26)*smoothstep(.15,.8,e)*(1.+.05*sin(t*.013+c*2.+u*1.7));vec3 q=p-vec3(x+(fract(h.z*7.+u*.37)-.5)*.8,.95+u*e*.27,(fract(g.x*5.+u*.61)-.5)*1.3);
   float d=R-length(q*mix(vec3(.42,1.30,.8),vec3(.88,1.,.8),smoothstep(.25,1.15,e))),m=clamp(.5+(d-f)*1.8,0.,1.);f=mix(f,d,m)+m*(1.-m)*.14;}}
 if(f<-.9)return f+.25;
 vec3 r=vec3(dot(p,vec3(.80,.36,.48)),dot(p,vec3(-.48,.86,.15)),dot(p,vec3(-.36,-.35,.86)))+vec3(0.,-t*.0016,t*.0011);
 vec4 w=texture(uN3,r*.17);r+=w.yzw*.10;float b=(abs(w.x)-.12)*2.1+(abs(texture(uN3,r*.41+.3).x)-.12)*1.1;if(n>2)b+=(abs(texture(uN3,r*1.03+.7).x)-.12)*.48;return f+b*mix(.25,1.,smoothstep(-.42,-.04,f));}   // heads swell on the body, and no crumbs float free of it; the slow noise bends the finer one, so edges curl like the giant's bands
void main(){float az=vUv.x*4.-2.1,sc=uFair>0.?1.8:1.,y=vUv.y*.55*sc,x=az*10.*sc;o=vec4(0);float hm=max(H(x),max(H(x-1.6),H(x+1.6)));if(y<.02||hm<.1||y*10.>1.95+hm*.94)return;   // nothing but open sky here
 float sa=atan(uSun.x,-uSun.z)-az;vec3 L=normalize(vec3(sin(sa),max(uSun.y,0.)+.20,cos(sa)*.66));
 float T=1.,z=-2.4;vec3 c=vec3(0);
 for(int i=0;i<44&&z<2.6;i++){vec3 p=vec3(x,y*10.,z);float f=dens(p,3);if(f<=0.){z+=clamp(-f*.55,.05,.7);continue;}
  float dz=.09+.10*(1.-T),base=smoothstep(.30,1.25,p.y+.8*texture(uN3,vec3(x*.05,.2,uTime*.0004)).x);          // a thinning foot that hangs clear of the sea
  float a=1.-exp(-min(f*9.,3.)*base*dz*4.),sh=0.;
  for(int m=0;m<4;m++){float r=.12+.20*float(m*m);sh+=clamp(dens(p+L*r,2)*2.2,0.,1.)*(.16+.22*float(m));}
  float li=exp(-sh*2.7)+.10*exp(-sh*.8),ao=clamp(1.-f*.9,0.,1.);float w=.45+.60*ao,h=clamp(p.y*.33,0.,1.);vec3 v=vec3(li,(1.-h)*w,h*w);
  c+=v*a*T;T*=1.-a;z+=dz;if(T<.02)break;}
 o=vec4(c,1.-T)*.97;}`;   // sunlit, shadowed from below, shadowed from above, cover: the colours are laid on in the sky, so they always match the moment

SH.sky = HASH + ENV + ORBITS + BAND + `uniform highp samplerCube uNeb;uniform float uOwn;uniform vec2 uArch;uniform sampler2D uN2,uGiant,uRing,uVeil,uGreat,uBankT,uBankS,uIce0,uIce1;uniform float uIceMix,uBankM;uniform sampler3D uN3;uniform vec4 uMetA[3],uMetB[3];uniform vec3 uMid,uStX,uStY,uStZ,uStP;uniform vec4 uStA;uniform vec2 uStB;uniform float uTwi,uAft,uCloud,uBank,uBankL,uFair,uAtm,uMoment;uniform vec2 uNt;uniform float uDayl,uLit,uDawnL;uniform vec3 uDawnD;uniform vec3 uKey;uniform vec4 uClr[2];` + DISC + `
const float PR=2.36,PD=10.,PA=.238266;
float sq(float x){return x*x;}float t0(float r){return uTime*r;}
vec3 air(vec3 d){float y=max(d.y,0.),s=dot(d,uSun),f=s*.5+.5;
 float toSun=dot(normalize(d.xz+1e-5),normalize(uSun.xz+1e-5))*.5+.5;
 vec3 h=mix(uAnti,uHor,smoothstep(.05,1.,toSun));if(uCloud>.001){vec2 sh=d.xz/(length(d.xz)+1e-4);float b=textureLod(uN2,sh*.13+vec2(t0(.00085),t0(.0004)),1.).r*.65+textureLod(uN2,sh*.37+vec2(-t0(.0011),y*.5),1.).g*.35; // light and cloud shadow wander through the haze
  h*=1.+uCloud*(smoothstep(.36,.64,b)-.55)*.42;}
 h*=mix(vec3(1),vec3(1.05,.92,.98),uNoon); // a rosier haze at midday
 vec3 c=mix(h,uMid,1.-exp(-y*(8.-2.5*toSun+9.*uEcl+5.*uNoon+3.5*uDawnL)));c=mix(c,uZen,1.-exp(-y*y*5.-y*1.1));
 c+=vec3(.070,.024,.082)*exp(-sq((y-.135)/.085))*uNoon; // a breath of lilac where the rose of the horizon meets the deep teal
 // opposite the sun at twilight: the planet's own shadow rising, with a rose belt above it
 float an=sq(1.-toSun)*uTwi;c*=1.-an*.35*exp(-sq(y/.07));c+=vec3(.30,.105,.135)*an*exp(-sq((y-mix(.17,.115,uDawnL))/mix(.085,.060,uDawnL)))*.55*(1.-.35*uDawnL)+vec3(.02,.15,.16)*an*exp(-sq((y-.36)/.13))*.55;
 c+=uGlow*(pow(f,10.)*.34*exp(-y*(3.4+3.*uTwi))+pow(f,80.)*.62*exp(-y*1.1));
 c+=uSunCol*uSunVis*(pow(max(s,0.),60.)*.035+pow(max(s,0.),420.)*.12+pow(max(s,0.),3200.)*.6);
 // Morning and day: a soft glow on the side of the light (uKey), strongest low over the sea and above the planet's lit limb; behind the great medusa the sky keeps its depth.
 if(uLit+uDawnL>0.){float k=dot(normalize(d.xz+1e-5),normalize(uKey.xz))*.5+.5,a=1.-dot(d,uKey);vec3 e=d-normalize(uPl+vec3(.07,.27,0.)),m=d-uClr[0].xyz;float k2=k*k,k5=k2*k2*k;
  c*=1.-uLit*.16*exp(-dot(m,m)*16.);
  c+=uLit*(vec3(.115,.048,.030)*k5*exp(-y*8.)+vec3(.036,.018,.021)*exp(-dot(e,e)*22.)+vec3(.050,.024,.026)*exp(-a*5.));
  // First light: apricot close to the sea on that side, rose above it, and nothing of it on the far side.
  if(uDawnL>0.){float q=k5*k2,h1=exp(-y*8.5);c+=uDawnL*(vec3(.60,.275,.070)*q*h1*h1+vec3(.120,.036,.040)*k5*h1);}}
 return c;}
const vec3 CL[6]=vec3[](vec3(-0.424,0.829,-0.364),vec3(0.972,0.188,-0.143),vec3(0.059,-0.505,-0.861),vec3(-0.057,0.865,-0.499),vec3(0.941,0.135,-0.312),vec3(0.074,-0.544,-0.836));   // loose clusters of young stars: three among the middling ones, three among the faint
// One star per cell of a cube map; pw sets how rare the bright ones are.
vec3 turn(vec3 v,vec3 p,vec2 a){return v*a.x+cross(p,v)*a.y+p*dot(p,v)*(1.-a.x);}
// Its light falls off as a point's does: a core as small as the pixels allow, tinted, and only the few bright ones have a soft glow of their own colour round it.
vec3 star(vec3 d,vec2 id,int f,int sd,float n,float dens,float pw,float jit,float px){vec3 h=h3(ivec3(ivec2(id),sd));if(h.x>dens)return vec3(0);
 vec3 q=h3(ivec3(ivec2(id),sd+4001));vec2 g=(id+.5+(q.yz-.5)*jit)/n;if(max(abs(g.x),abs(g.y))>.996)return vec3(0);    // none across the seams of the cube
 float lim=clamp(sq(.15/(n*px)),16.,40.);vec3 e=d-normalize(f==0?vec3(sign(d.x),g):f==1?vec3(g.y,sign(d.y),g.x):vec3(g,sign(d.z)));float r2=dot(e,e)/(px*px);if(r2>lim)return vec3(0);
 // As in a real sky, each step fainter holds many more stars: most are fine points at the edge of sight, a few are bright, and only those glow.
 float m=min(pw*pow(1.-q.x*.996,-.8),8.),big=smoothstep(.75,3.6,m),tw=1.+(.03+.08*big)*sin(uTime*(.32+.38*h.z)+h.y*90.);   // each breathes in its own time, 9 to 20 seconds
 vec3 tint=h.z<.5?mix(vec3(1.,.58,.58),vec3(1.,.78,.48),smoothstep(.08,.40,h.z)):mix(vec3(1.,.93,.84),vec3(.55,.76,1.),smoothstep(.50,.80,h.z));                                         // rose, gold, white, blue
 vec3 c=mix(tint,vec3(1),.10+.55*big)*(1.0*m/(1.+.46*m))*exp(-r2*1.7);if(big>0.){float r1=sqrt(r2);c+=mix(tint*tint,tint,.6)*big*(.9+.35*m)*(.13*exp(-r1*.95)+.030*exp(-r1*.45))*smoothstep(lim,lim*.15,r2);}
 return c*(tw*smoothstep(0.,.3,1.-h.x/dens));} // fades in and out as the density around it drifts, never pops
// wide: a star may lie anywhere in its cell, so that crowded ones show no rows or columns; hence the look into the three nearest neighbours.
vec3 stars(vec3 d,float n,float dens,float k,float pw,bool wide){vec3 a=abs(d);int f=a.x>a.y&&a.x>a.z?0:a.y>a.z?1:2;vec2 p=(f==0?d.yz/a.x:f==1?d.zx/a.y:d.xy/a.z)*n,ip=floor(p),c=p-ip,o=vec2(c.x<.5?-1.:1.,c.y<.5?-1.:1.);
 int sd=int(n)*8+f*2+(d[f]>0.?1:0);float px=max(uPx,.0006);if(!wide){c=min(c,1.-c);return star(d,ip,f,sd,n,dens,pw,.60,px)*k*smoothstep(0.,.35*px*n,min(c.x,c.y));}
 return k*(star(d,ip,f,sd,n,dens,pw,1.,px)+star(d,ip+vec2(o.x,0.),f,sd,n,dens,pw,1.,px)+star(d,ip+vec2(0.,o.y),f,sd,n,dens,pw,1.,px)+star(d,ip+o,f,sd,n,dens,pw,1.,px));}
// A far spiral galaxy, tipped well over. The arms are a density wave turning as one; the stars run through them on their own rigid annuli, so nothing winds up.
vec3 galaxy(vec3 d,vec3 c,float R,float inc,float pa,float seed,float detail){vec3 e=d-c;float ee=dot(e,e)/(R*R);if(ee>9.)return vec3(0);vec3 X=normalize(cross(vec3(.13,.9,.41),c)),Y=cross(c,X);X=X*cos(pa)+Y*sin(pa);Y=cross(c,X);
 vec2 v=vec2(dot(e,X),dot(e,Y))/R,q=vec2(v.x,v.y/inc);float r=length(q),hr=length(v*vec2(1.,1./(inc*.45+.55)));
 vec3 o=vec3(.62,.44,.40)*(.085*exp(-hr*2.3)+.02*exp(-ee*.9))*(1.-smoothstep(4.,9.,ee));                          // a halo of old stars, fading into the band
 float bg=length(vec2(v.x,v.y/mix(inc,1.,.62)));o+=vec3(1.,.66,.38)*(exp(-bg*bg*160.)*.80+exp(-bg*13.)*.55);      // round warm heart
 if(r<1.7){float th=atan(q.y,q.x),t=uTime,wv=th+log(r+.05)*2.35+t*.0042,arm=.5+.5*cos(2.*wv),ca=cos(t*.0042),sa=sin(t*.0042);vec2 qr=vec2(ca*q.x-sa*q.y,sa*q.x+ca*q.y);
  float gl=log2(uPx/(R*inc)*164.),cl=textureLod(uN2,qr*.16+seed,max(gl,0.)).g,fi=textureLod(uN2,qr*.42+seed*1.7,max(gl+1.4,0.)).r;
  float fade=1.-smoothstep(.55,1.7,r),a=pow(arm,1.7)*(.30+1.3*smoothstep(.34,.70,cl));
  vec3 k=mix(vec3(.74,.50,.40),vec3(.30,.44,.58),smoothstep(.10,.75,r))*(a*.42*exp(-r*2.3)*smoothstep(.03,.24,r)+.13*exp(-r*3.));k+=vec3(.70,.27,.34)*a*smoothstep(.56,.78,fi)*.16*exp(-r*2.);
  float lane=pow(.5+.5*cos(2.*wv+1.25),3.)*smoothstep(.07,.22,r)*(.5+fi)*(1.-smoothstep(.7,1.3,r)),near=smoothstep(.0,-.10,v.y)*exp(-sq((r-.30)/.13));    // dust along the inner arms, and across the near side of the heart
  o=o*(1.-.62*near)*(1.-.35*lane)+k*fade*(1.-.70*lane)*(1.-.45*near);
  if(detail>.5&&r>.16&&r<1.2){float n=13.,an=floor(r*n),cells=5.+an*3.,w=.0024/(.18+an/n),x=fract(th/6.2831853+.5+t*w)*cells;vec3 h=h3(ivec3(int(an),int(x),int(seed*97.)+31));
   float t0=((floor(x)+.5+(h.x-.5)*.7)/cells-t*w-.5)*6.2831853,r0=(an+.5+(h.y-.5)*.7)/n;vec2 g=(q-vec2(cos(t0),sin(t0))*r0)*vec2(1.,inc)*R/max(uPx,.0006);o+=mix(vec3(1.,.8,.66),vec3(.66,.82,1.),h.z)*exp(-dot(g,g)*.6)*.13*pow(h.z,3.)*a*fade;}}
 return o;}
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
// How far a point n of the limb lies on our side of the ring plane (1) or below it, where the near rings pass in front (-1). It knows nothing of ringlets, so what follows it stays whole.
float above(vec3 n){return dot(n,uRingN)*(dot(uPl,uRingN)<0.?1.:-1.);}
vec3 gasT;                                                              // the gas under this ray, kept for the tint of the day air
vec4 giant(vec3 d,float dark,out float body){body=0.;float cd=dot(d,uPl);if(cd<.70)return vec4(0);vec3 C=uPl*PD;float b=dot(d,C),q=b*b-(PD*PD-PR*PR);
 float off=acos(clamp(cd,-1.,1.))-PA;vec3 pc=vec3(0);float pa=0.,tp=1e9,dn=dot(d,uRingN);dn=abs(dn)<1e-4?1e-4:dn;float tr=dot(C,uRingN)/dn;
 vec4 M1=moonlet(RM,.020,uOrbit.x),M2=moonlet(RO,.021,uOrbit.y);M2.xyz=normalize(M2.xyz+uRingN*RO*.25*cos(uOrbit.y-4.189))*RO; /* the outer moon's path is tipped: near us it crosses the giant's face, well clear of the arch */float sN=dot(uRingN,uSun);
 vec4 ring=vec4(0);
 if(tr>0.){vec3 h=(d*tr-C)/PR;float r=length(h);if(r>1.2&&r<2.7){vec3 hh=h/r;vec3 gr=(hh-uRingN*(dot(hh,d)/dn));gr-=d*dot(gr,d);float w=length(gr)*tr/PR*uPx;
  vec3 gt=cross(uRingN,hh);gt-=uRingN*(dot(gt,d)/dn);
  vec4 T=ringD(hh,r,w,length(gt)*tr/PR*uPx/r,M1.xyz);float el=abs(sN),A=T.a;
  float X=dot(h,uSun),pd=sqrt(max(dot(h,h)-X*X,0.)),bk=max(-X,0.),pn=.02+.085*bk*bk,ux=1.-.045*bk*bk;float sh=X>0.?1.:smoothstep(ux-pn,ux+pn*.8,pd); sh=mix(sh,1.,.60*uAft); // the shadow narrows and softens with distance, so its edge bends; faint in the bright afternoon
  vec3 shc=mix(vec3(sh),vec3(sh,sh*sh,sh*sh*sh),.7); // sunset light through the planet's air tints the shadow's edge
  float lit=smoothstep(-.02,.02,-sN*dn);float fw=max(dot(d,uSun),0.),phs=pow(fw,8.)*.8+pow(fw,60.)*.9;
  float side=dot(hh,normalize(cross(uRingN,uPl)));
  float dif=A*(.40+.60*smoothstep(.0,.30,el)),tra=A*(1.12-A)*1.25;
  float I=mix(tra*(.5+.5*smoothstep(0.,.3,el)),dif,lit)*.68+tra*phs*.60;I*=.94;
  vec3 rc=mix(T.rgb,T.rgb*iri(r*.9-uTime*.004+side*.25)*1.75,.05+.16*uDream);
  vec3 c=rc*I*shc;c+=rc*A*(vec3(.010,.022,.030)+uShine*.10);
  float thin=1.-.42*clamp(uNight,0.,1.)*(1.-uEcl)*(1.-.45*A*A);ring=vec4(c,clamp(A*1.02,0.,1.))*thin;}}   // by night the rings are thin ice: gas and stars glimmer through them
 if(q>0.&&b>0.){tp=b-sqrt(q);vec3 n=(d*tp-C)/PR,R,U,F;discBasis(R,U,F);float ab=above(n),rim=mix(smoothstep(-.30,.34,ab),1.,uEcl),low=smoothstep(-.10,-.62,ab)*(1.-uEcl);
  vec2 uv=vec2(dot(n,R),dot(n,U))/1.02*.5+.5;float ts=float(textureSize(uGiant,0).x);vec4 t=textureLod(uGiant,uv,clamp(log2(uPx*2.06*ts)-.25,0.,5.));
  float nl=dot(n,uSun),mu=max(dot(n,-d),0.);float li=smoothstep(-.10,1.,nl);li=li*(.55+.45*li)*.52;
  float st=-dot(n,uRingN)/(abs(sN)<2e-3?(sN<0.?-2e-3:2e-3):sN);if(st>0.){float r=length(n+uSun*st);if(r>1.2&&r<2.7){float sa=ringD(n+uSun*st,r,.020+.035*(1.-mu),.015,M1.xyz).a;li*=1.-mix(.34,.94,smoothstep(.05,.62,mu))*(1.-pow(1.-min(sa,1.),1.8))*smoothstep(.01,.08,abs(sN));}}
  li*=moonShade(n,M1)*moonShade(n,M2);
  if(uDawnL>0.)li*=mix(1.,.34+.92*smoothstep(-.42,.72,dot(n,uDawnD)),uDawnL); // at dawn the light comes from the right: a real shaded side
  vec3 al=t.rgb;
  // Depth: pale gas rides high and drops a soft shadow, longer as the sun gets lower; dark gas lies deep, seen through more air
  const vec3 K=vec3(.30,.50,.20);float day=smoothstep(-.06,.22,nl),lb=max(log2(ts*.0085),0.);vec4 B=textureLod(uGiant,uv,lb);vec2 Ls=vec2(dot(uSun,R),dot(uSun,U));
  float hB=dot(B.rgb,K),h0=dot(al,K),hU=dot(textureLod(uGiant,uv+Ls*mix(.028,.014,smoothstep(.05,.75,nl)),lb-.7).rgb,K),deep=1.-smoothstep(.08,.46,h0),high=smoothstep(.40,.72,hB);
  al=max(al+(al-B.rgb)*.12*high,0.)/(1.+.05*high);
  al*=1.-vec3(.74,.92,.94)*clamp((hU-hB)*1.6,0.,.40)*day;al*=1.+clamp((hB-hU)*.60,0.,.14)*day;
  al=mix(al,B.rgb*vec3(.86,.96,1.06)+vec3(.010,.026,.034),deep*.22+.08);
  al=max(mix(vec3(dot(al,K)),al,1.14+.24*uNoon),0.)*1.02;
  vec3 c=al*li*mix(vec3(1.10,.42,.26),vec3(1.),smoothstep(-.04,.42,nl));c*=.30+.70*pow(mu,.55);
  float hb=pow(1.-min(mu,1.),1.7);c=mix(c,(vec3(.40,.54,.60)+al*.35)*li,hb*mix(.03,.36,rim));            // a veil of haze over everything, thicker toward the limb
  float fr=pow(1.-min(mu,1.),3.2);c+=mix(vec3(.10,.34,.42),vec3(.30,.62,.70),li)*fr*smoothstep(-.22,.55,nl)*.62*rim;
  c+=vec3(.60,.20,.14)*(.25+hB)*exp(-sq((nl-.02)/.13))*(.3+.7*mu)*.044*(1.-uEcl)*(1.-uNoon);              // and a rose line where day ends
  {vec3 am=uAmb*vec3(.50,.45,.50);c+=al*(mix(am,vec3(dot(am,K))*vec3(1.22,.98,.99),.60)*1.38+uAnti*.10*max(-n.y,0.))*uNoon*(.35+.65*mu);} // the bright day sky fills its shaded side
  float nt=1.-smoothstep(-.18,.16,nl);                               // night side
  vec3 ec=mix(vec3(.95,.26,.09),vec3(.24,.52,.80),smoothstep(-.35,.25,n.y+.35*sin(uv.x*9.)));
  // By night: blue-green depths, a little light from the curtains overhead, and silent warmth far down that swells and fades over many seconds
  vec3 na=mix(vec3(dot(al,K)),al,.66);
  c+=na*mix(vec3(.027,.062,.086),vec3(.072,.036,.052),.85*uEcl)*(.35+.65*mu)*(1.+.25*uBreath)+(vec3(.0008,.0026,.0056)*mu+na*vec3(.006,.040,.042)*uAur*(.25+.75*smoothstep(-.5,.9,n.y)))*nt*dark*(1.-uEcl);
  if(uMoment>.002){float sl=smoothstep(.05,1.,dot(n,normalize(U*.62-R*.66+F*.42))),lm=dot(na,K);c+=(na+lm)*mix(vec3(.022,.092,.096),vec3(.056,.050,.128),smoothstep(-.1,.85,dot(n,U)))*sl*(.55+.9*fr)*nt*uMoment;} // the great curtain lies as a soft sheen on the side that faces it
  c+=ec*vec3(1.05,1.20,1.10)*mix(t.a,B.a,.65)*(.55+1.5*hB)*nt*(.095+.03*uPulse)*(.3+.7*mu);
  float cs=max(dot(d,uSun),0.);if(cs>.15)c+=mix(vec3(1.,.30,.13),vec3(1.,.74,.50),pow(cs,12.))*(pow(1.-min(mu,1.),7.)*1.5+pow(1.-min(mu,1.),2.6)*.42*smoothstep(-.75,.35,nl)*(1.-uEcl))*pow(cs,7.); // light bent round the limb
  float co=acos(clamp(dot(n,uRingN),-1.,1.));if(co<.78&&nt*dark>.001){vec3 e1=normalize(cross(uRingN,F)),e2=cross(e1,uRingN);float ph=atan(dot(n,e1),dot(n,e2))/6.2831853; // only round the pole
  float cn=textureLod(uN2,vec2(ph,uTime*.0006),3.).r-.5,l=log2(uPx*PD/PR*float(textureSize(uN2,0).x)/(6.2831853*max(sin(co),.05)*max(mu,.3))),x=co-.36-cn*.16; // a crown: crisp foot, fine rays leaning toward the pole
  float ra=textureLod(uN2,vec2(ph*3.,.3+uTime*.0008),max(l+1.6,0.)).g*.55+textureLod(uN2,vec2(ph*8.,.7-uTime*.0011),max(l+3.,0.)).g*.45,part=.30+.70*smoothstep(.36,.62,textureLod(uN2,vec2(ph*2.,.1+uTime*.0009),3.).g);ra=smoothstep(.34,.66,ra);
  float foot=exp(-sq(x/(x>0.?.012:.022))),tail=x<0.?exp(x/(.035+.075*ra))*(1.-exp(x/.010)):0.;
  c+=(vec3(.07,.80,.62)*foot*(.55+.6*ra)+mix(vec3(.10,.62,.66),vec3(.42,.22,.78),smoothstep(0.,.07,-x))*tail*(.16+1.5*ra)+al*vec3(.05,.50,.46)*exp(-sq(x/.18))*.35)*part*nt*.19*dark;}
  float ns=uNight*(1.-uEcl);c=mix(c*(1.-0.10*ns)/(1.+0.70*ns*max(dot(c,K),0.)),vec3(.008,.018,.028),0.07*ns); // by night it lies behind more air: the pale gas shines less, the deep gas is less black
  gasT=t.rgb;pc=c;pa=smoothstep(0.,uPx*1.5+.022*low,-off)*(1.-.30*low);} // the bright air lies thicker over its foot: there the edge is soft and pale

 float ta=1.-(1.-pa)*(1.-ring.a);vec4 res=tr<tp?vec4(ring.rgb+pc*pa*(1.-ring.a),ta):vec4(ring.rgb*(1.-pa)+pc*pa,ta);
 body=pa*(tr<tp?1.-ring.a:1.);
 for(int i=0;i<2;i++){vec4 M=i==0?M1:M2;vec3 P=C+M.xyz*PR;float L=length(P);P/=L;float rr=M.w*PR/L,a=length(d-P);if(a<rr*1.3){float A=1.-smoothstep(rr-uPx*.8,rr+uPx*.8,a);if(tp<L)A*=1.-pa;if(i==1&&tr>0.&&tr<L)A*=1.-ring.a;A*=smoothstep(.05,.24,d.y); // low ones dissolve in the haze
  vec3 n=normalize((d-P)/rr-d*sqrt(max(1.-a*a/(rr*rr),0.)));res=mix(res,vec4(vec3(.78,.66,.56)*(1.-vec3(.50,.44,.36)*uNight*(1.-uEcl))*(smoothstep(-.05,.9,dot(n,uSun))*.9+.075)+uMid*(i==1?.42:.72)*(1.-dark),1.),A);}}
 return res;}
// Pixel footprint in cloud-plane units, without derivatives so the panorama and the view behave alike.
float cloudPx(vec3 d){float y=d.y+.14;return uPx*(1./y+length(d.xz)/(y*y));}
// Horizon-hugging banks, a mid-level veil with lit edges, and high mother-of-pearl wave clouds. Premultiplied.
vec4 clouds(vec3 d,float dark){if(d.y<.002)return vec4(0);float t=uTime*1.5-75.,s=max(dot(d,uSun),0.);vec4 r=vec4(0);
 vec2 sx=normalize(uSun.xz+1e-4);float az=dot(normalize(d.xz+1e-5),sx)*.5+.5;
 // mid-level veil: its density is found first, because the mother-of-pearl film only lives on its thin edges
 vec2 vq=d.xz/(d.y+.085+.075*uLit),va=vq*vec2(.070,.058)+vec2(t*.00072,t*.00029),vw=texture(uN2,va*.55).rg-.5;
 float vn=texture(uN2,va+vw*.20).r*.58+texture(uN2,va*2.7+vw*.45-t*.0003).g*.28+texture(uN2,va*7.3+vw*.9+t*.0002).r*.14,cov=.545+.035*sin(t*.011)-uCloud*.058+.035*uNight*(1.-uNt.x-uNt.y)-.030*uNt.y;
 float clr=1.;for(int i=0;i<2;i++)clr*=1.-uClr[i].w*exp(-dot(d-uClr[i].xyz,d-uClr[i].xyz)*32.); // thinner round the whale and the great medusa
 clr*=1.-uLit*.60*exp(-dot(d-uClr[0].xyz,d-uClr[0].xyz)*18.);   // and by day it hangs in clear air
 float film=smoothstep(cov-.15,cov+.05,vn);film*=film*clr;
 // nacreous
 {vec2 q=d.xz/(d.y+.14);vec2 a=q*.050+vec2(t*.00022,-t*.00013);vec2 w=texture(uN2,a*.7+.2).rg-.5;float m=texture(uN2,a*.8+w*.25+vec2(.05,.90)).r;m=smoothstep(.38,.74,m)*film*mix(.22,1.,1.-smoothstep(.925,.972,dot(d,uPl)));
  if(m>0.){float ph=dot(q,vec2(.80,.60))*8.5+w.x*26.+w.y*12.;float wv=.5+.5*sin(ph);wv=mix(wv,.5,smoothstep(.6,2.5,cloudPx(d)*8.5));
   float rip=.5+.5*sin(dot(q,vec2(.80,.60))*46.+w.x*95.+w.y*60.);rip=mix(rip,.5,smoothstep(.5,2.2,cloudPx(d)*46.));float fine=texture(uN2,vec2(ph*.045,dot(q,vec2(-.60,.80))*.040)+w*.1).g;float th=m*(.30+.28*uLit+(.70-.42*uLit)*wv)*(.40+1.2*fine)*(.72+.21*uLit+(.42-.42*uLit)*rip);
   float ed=th*(1.-.35*th);vec3 ir=iri(th*1.15+s*.9+w.y*.8);ir=mix(vec3(.66),ir,.32*smoothstep(.10,.45,th)*(.22+.78*s)); // colour only toward the sun, and never in the faint rim
   vec3 L=(uSunCol*uSunVis*(.075+.30*pow(s,5.))+uGlow*(.24+.35*az)+uHor*.18*uTwi)*(1.-.9*uEcl)+vec3(.55,.24,.13)*uEcl*.10+uShine*.55+vec3(.004,.010,.013)*uNight;L=mix(L,vec3(dot(L,vec3(.4,.45,.15))),.65);L/=1.+1.1*max(L.r,L.b);
   float al=ed*smoothstep(.03,.24,d.y);r=vec4(ir*L*.80*al,al*.32);}}
 // mid-level veil
 {vec2 a=va,w=vw;float n=vn;if(uDayl>0.&&vn>cov-.05){vec2 f=va+vw*(.34+.42*uLit);n+=uDayl*((texture(uN2,vec2(f.x*5.+f.y*3.,f.y*17.-f.x*10.)+vw*.7+t*.0002).r-.5)*(.105-.022*uLit)-.004);} // by day finer feathers, combed one way
  float D=smoothstep(cov,cov+.20,n);
  if(D>0.){vec2 b=a+mix(sx,normalize(uKey.xz+1e-4),uLit)*.030;float n2=texture(uN2,b+w*.20).r*.66+texture(uN2,b*2.7+w*.45-t*.0003).g*.34;float lit=clamp(.45+(n-n2)*(4.2+2.*uLit),0.,1.);float thin=exp(-D*1.6);
   vec3 c=mix(uAmb*.62,uMid*.7,.35)+(uGlow*(.30+.7*az)*.62+uSunCol*uSunVis*(.055+(.75-.60*uAft)*pow(s,18.)))*lit*(.35+.9*thin)+uShine*vec3(.55,.8,1.)*(.3+lit)*.55;
   c*=mix(vec3(1),mix(vec3(.90,.92,1.22),vec3(1.12,.955,1.02),smoothstep(.15,.75,lit)*(.45+.55*az)),uDayl);if(uLit>0.){float k=dot(d,uKey)*.5+.5;c=mix(c,max(mix(vec3(dot(c,vec3(.33))),c,1.25),0.)*mix(vec3(.88,.92,1.06),vec3(1.18,.93,.95),lit*(.4+.6*k)),uLit);} // lilac in the shade, rose and pearl on the side of the sun
   float al=clr*D*(.72-.36*uNight)*mix(.45-.27*uCloud,1.,1.-smoothstep(.925,.972,dot(d,uPl)))*smoothstep(.004,.12,d.y);r=vec4(r.rgb*(1.-al)+c*al,1.-(1.-r.a)*(1.-al));}}
 // far banks
 if(uDayl<1.&&d.y<.26){float A=atan(d.x,-d.z)/6.2831853,e=d.y;vec2 w=textureLod(uN2,vec2(A*3.+t*.00027,e*1.1),2.).rg-.5;float lb=clamp(log2(uPx*12000.),0.,6.),n=textureLod(uN2,vec2(A*4.+t*.00038,e*4.6+.3)+w*vec2(.10,.16),max(lb-1.9,0.)).r*.7+textureLod(uN2,vec2(A*13.-t*.0002,e*17.)+w*.3,lb).g*.3;
  float dayl=smoothstep(.25,.6,uSun.y)*(1.-uEcl);float D=smoothstep(.50-.04*dayl,.66-.06*dayl,n)*smoothstep(.003,.03,e)*(1.-smoothstep(.05,.26,e));
  if(D>0.){float f=e-.018;float n2=textureLod(uN2,vec2(A*4.+t*.00038,f*4.6+.3)+w*vec2(.10,.16),max(lb-1.9,0.)).r*.7+textureLod(uN2,vec2(A*13.-t*.0002,f*17.)+w*.3,lb).g*.3;float under=clamp(.35+(n-n2)*mix(5.,-5.,dayl),0.,1.);
   vec3 h=mix(uAnti,uHor,az);vec3 c=mix(h*vec3(.50,.40,.44),uMid*.50,.45)+(uGlow*az*az*.42+uSunCol*uSunVis*.03*az)*under+h*.25*under;
   c=mix(c,mix(mix(h,uMid,.55)*.86,vec3(.78,.72,.63),under*under),dayl*.70);float al=D*mix(.55,.60,dayl)*(1.-uDayl);r=vec4(r.rgb*(1.-al)+c*al,1.-(1.-r.a)*(1.-al));}}
 // by day, low over the sea: long clean sheets, lit along the top and dissolving downward
 if(uDayl>0.&&d.y<.30){float A=atan(d.x,-d.z)/6.2831853,e=d.y,ox=t*.00012;float w=textureLod(uN2,vec2(A*2.+ox,e*.7+.6),2.).r-.5,lb=clamp(log2(uPx*12000.),0.,6.);
  float n=textureLod(uN2,vec2(A*2.+ox*2.+.13,e*5.2+w*.22),max(lb-1.7,0.)).r*.72+mix(textureLod(uN2,vec2(A*7.+ox*3.,e*17.+w*.5),lb).g,.5,.62*uLit)*.28;
  float D=smoothstep(.50-.05*uLit,.66+.10*uLit,n)*(1.-uLit*(1.-clr))*smoothstep(.004,.05,e)*(1.-smoothstep(.08,.27,e));if(D>0.){float up=clamp(.40+(n-.14-textureLod(uN2,vec2(A*2.+ox*2.+.13,(e+.014)*5.2+w*.22),max(lb-1.7,0.)).r*.72)*5.,0.,1.);
   vec3 c=mix(mix(uMid,mix(uAnti,uHor,az),.45)*vec3(1.02,.86,1.18),mix(vec3(dot(uGlow,vec3(.40,.42,.18))),uGlow,.4)*vec3(1.22,.94,.96)*mix(vec3(1.),vec3(.88,.75,.78),uLit),up*up);float al=D*.50*uDayl*(1.-.55*uLit*smoothstep(.5,.1,uSun.y));r=vec4(r.rgb*(1.-al)+c*al,1.-(1.-r.a)*(1.-al));}}
 // two layers of mist with uneven tops in front of them, so horizon, arch and planet stand one behind the other
 if(uLit>0.&&d.y<.26){float A=atan(d.x,-d.z)/6.2831853,y=d.y;vec3 h=mix(uAnti,uHor,az);for(int i=0;i<2;i++){float f=float(i),m=textureLod(uN2,vec2(A*(3.-f)+t*(.00016+.00012*f)+.37*f,.21+.33*f+y*(.9+.5*f)),1.5).r-.5,e=y/max(mix(.105,.045,f)*(1.+2.6*m)*(1.-.58*uDawnL),.015),D=exp(-e*e*1.3)*mix(.20,.30,f)*uLit;
  vec3 c=mix(mix(h,uMid,.45)*vec3(1.10,.94,1.12),h*vec3(1.08,1.,1.02),f)*(.92+.16*az+.5*m);r=vec4(r.rgb*(1.-D)+c*D,1.-(1.-r.a)*(1.-D));}}
 return r;}
// Two great banks of cloud at either side of the low sun; they are marched into their own map (SH.bank) and only looked up here.
vec4 bank(vec3 d){if(uBank<.004||d.y>.54||d.y<.02)return vec4(0);float x=(atan(d.x,-d.z)+2.1+.028*sin(uTime*.0628))/4.;if(x<0.||x>1.)return vec4(0);vec4 b=mix(textureLod(uBankS,vec2(x,d.y/.55),0.),textureLod(uBankT,vec2(x,d.y/.55),0.),uBankM);if(b.a<.001)return vec4(0);
 float az=x*4.-2.1,s=cos(atan(uSun.x,-uSun.z)-az),near=exp(-(1.-s)*2.2),am=dot(uAmb+uMid,vec3(.17));
 vec3 lt=(uGlow*(.46+.62*near)+uSunCol*uSunVis*.04+uHor*.10)*(.10+.90*uBankL)*mix(.62,1.,smoothstep(-.7,0.,az));   // dimmer behind the arch, so its outline holds
 vec3 up=vec3(.70,.55,1.08)*am*.80+uMid*.10,dn=vec3(1.12,.54,.84)*am*.62+uHor*.08;up=mix(uMid*vec3(.62,.46,.74)+vec3(.003,.002,.007),up,uBankL);dn=mix(uMid*vec3(.70,.40,.62)+vec3(.004,.002,.006),dn,uBankL);  // shadow: violet from above, rose from below; violet silhouettes at dusk
 vec2 q=vec2(az-atan(uClr[0].x,-uClr[0].z)-.008,d.y-uClr[0].y+.14)/vec2(.062,.105);float ho=exp(-dot(q,q))*(1.-uFair);b.gb+=vec2(.06,.40)*ho*b.r;b.r*=1.-.85*ho;   // only soft violet shade behind the great medusa's arms
 float hz=exp(-d.y*14.)*.62;if(uFair>0.){lt=mix(vec3(.66,.61,.56),vec3(.70,.50,.34),uAft)*(.62+.38*uSunVis);up=mix(uMid,uAmb,.35)*.44;dn=mix(uMid,uHor,.30)*.38;hz=.12+.66*exp(-d.y*12.);b.r*=mix(.50,1.12,smoothstep(.15,.85,b.r/b.a));}
 vec3 c=lt*b.r+dn*b.g+up*b.b;c=mix(c,mix(uAnti,uHor,s*.5+.5)*.95*b.a,hz);return vec4(c,b.a)*smoothstep(0.,.45,uBank);}
vec3 own(vec3 d,float l){float x=atan(d.x,-d.z)-uArch.x-(${AUR.X});x-=6.2831853*floor(x/6.2831853+.5);return textureLod(uGreat,vec2(x/${AUR.W}+.5,asin(clamp(d.y,-1.,1.))/${AUR.E}),l).rgb*step(abs(x),${AUR.W}*.5);}
vec3 glow(vec3 d,float s){float x=atan(d.x,-d.z)-uArch.x-(${AUR.X});x-=6.2831853*floor(x/6.2831853+.5);if(abs(x)>${AUR.W}*.5)return vec3(0);vec2 q=vec2(x/${AUR.W}+.5,asin(clamp(d.y,-1.,1.))/${AUR.E});vec3 c=vec3(0);   // the curtain's own light, spread wide: the body between and behind the rays
 for(int i=0;i<4;i++)c+=.25*textureLod(uGreat,q+vec2((i&1)==0?.75:-.75,i<2?.75:-.75)*s/vec2(${AUR.w}.,${AUR.h}.),log2(s)).rgb;return c;}
vec3 sky(vec3 d,float detail){vec3 base=air(d);float ext=exp(-.05/(max(d.y,0.)+.028)),dark=clamp(uNight+uEcl*.60,0.,1.),cs=dot(d,uSun);
 vec3 far=vec3(0),st=vec3(0);bool hid=dot(d,uPl)>cos(PA-.006);if(dark>.01&&!hid){ // nothing of this shows through the planet
  vec3 s=vec3(dot(uStX,d),dot(uStY,d),dot(uStZ,d)); // the star field wheels slowly round a pole
  // Glowing gas, and in front of it cold dust on its own slower course: the two slide over each other for minutes on end. The dust is no black hole: it takes a dim, soft light from the gas around it
  vec3 g=s+texture(uN3,s*.07+vec3(0.,fract(uTime*.0009),.2)).yzw*.085,g2=s+texture(uN3,s*.09+vec3(.4,.1,fract(-uTime*.0013))).yzw*.075;
  float nl=max(log2(uPx*float(textureSize(uNeb,0).x)*.5)+.05,0.);
  #define NEB(v) textureLod(uNeb,v,nl)
  float du=NEB(g2).a,sw=texture(uN3,g*.8+vec3(.3,0.,fract(uTime*.0012))).x;vec3 hide=exp(-du*vec3(2.45,2.50,2.52));far=(NEB(g).rgb*hide+textureLod(uNeb,g,nl+4.5).rgb*vec3(.34,.30,.33)*(1.-hide))*(.62+.75*smoothstep(-.3,.45,sw))*.70*smoothstep(.10,.40,d.y)*mix(vec3(1.),vec3(.45,.62,.95),uNt.x)*mix(vec3(1.),vec3(1.10,1.02,.88),uNt.y);
  far*=(1.-.38*uMoment)*mix(.52,1.,smoothstep(.02,.52,acos(clamp(dot(d,uPl),-1.,1.))-PA));   // it makes room for the great curtain, and keeps a quiet dark around the planet and its rings
  if(detail>.5){float x=dot(s,AX)+texture(uN3,s*.45).x*.35+.02,k=exp(-x*x*15.-du*2.9)*smoothstep(.06,.34,d.y)*min(1.,.0011/uPx),cl=smoothstep(.02,.30,texture(uN3,s*1.15+.4).x);k*=.45+.9*cl; // stars gather into loose clusters along the band
   float clr=exp(-du*1.5)*(.25+.75*smoothstep(.04,.30,d.y))*mix(.30,1.,smoothstep(.0,.42,acos(clamp(dot(d,uPl),-1.,1.))-PA))*(1.-.85*exp(-dot(d-uClr[0].xyz,d-uClr[0].xyz)*45.));   // and leave room before dust, round the planet and the great medusa and over the horizon
   vec3 s1=turn(s,uStP,uStA.xy),s2=turn(s,uStP,uStA.zw),s3=turn(s,uStP,uStB);
   float c2=0.,c3=0.;{vec3 a=s2*mat3(CL[0],CL[1],CL[2]),b=s3*mat3(CL[3],CL[4],CL[5]);c2=exp((max(a.x,max(a.y,a.z))-1.)*900.);c3=exp((max(b.x,max(b.y,b.z))-1.)*700.);}                  // a few young clusters that travel with their own stars
   st=(stars(s1,20.,(.10+.05*k)*clr,.80,.34+.10*k,false)+stars(s2,57.,(.030+.32*k)*clr+.62*c2*clr,.80,.032+.06*c2,false)+stars(s3,141.,min(.10*clr+.85*k*k+.5*c3*clr,.9),.80,.022+.014*c3,true))*dark*dark*ext*(1.-.55*uNt.x)*(1.-.30*uNt.y);far+=vec3(.0125,.0120,.0170)*k*clr;}
  far+=galaxy(s,vec3(.4422,.4176,-.7938),.074,.36,.95,.13,detail)*.52*mix(vec3(1),hide,.55)+galaxy(s,vec3(.5723,.5312,.6248),.034,.24,2.1,.57,detail)*.22;far*=dark*dark*ext;}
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
 far+=st*(1.-max(ma.a,mb.a))*mix(1.-smoothstep(.0,.40,g.a),1.-g.a,clamp(uNight,0.,1.)*(1.-uEcl));far*=(1.-g.a)*(1.-.55*g.a*(1.-.7*clamp(uNight,0.,1.)*(1.-uEcl)));far+=g.rgb*mix(mix(.62+.30*uAft+.42*uDawnL*body/max(g.a,1e-3),mix(.76,1.20,body/max(g.a,1e-3)),uNoon),1.,dark)*ext;
 // refracted light: a hair-thin hot ring with a coloured skirt while the sun is hidden
 if(ec>.0005){float ao=off>0.?off:-off*1.9,rs=pow(max(cs,0.),9.);far+=(mix(vec3(1.,.42,.20),vec3(1.,.86,.70),rs)*exp(-ao*300.)*1.25+vec3(1.,.36,.17)*exp(-ao*60.)*.34+vec3(.30,.22,.30)*exp(-ao*17.)*.16)*rs*ec*ext;}
 // the thin lit air above the day-side limb
 vec3 ln=normalize(d-uPl*dot(d,uPl)+1e-6);if(off>-.004&&off<.07)far+=vec3(.22,.56,.66)*exp(-max(off,0.)*260.)*smoothstep(-.15,.8,dot(ln,uSun))*.30*ext*mix(smoothstep(-.30,.34,above(ln)),1.,uEcl)*(1.-g.a)*mix(1.-g.a,1.,uEcl);
 // diamond ring
 float bead=4.*open*(1.-open);if(bead>.001){vec3 sp=normalize(uSun-uPl*dot(uSun,uPl)+1e-6);float sa=max(PA,acos(clamp(dot(uSun,uPl),-1.,1.)));vec3 P=uPl*cos(sa)+sp*sin(sa);float a=length(d-P); /* the glow stays on the sun until the limb takes it */ far+=vec3(1.,.90,.76)*bead*(exp(-a*a*9000.)*9.+exp(-a*34.)*.8+exp(-a*10.)*.09);}
 float oc=mix(mix(.16+.24*uAft+.52*uDawnL,.86,uNoon)*body+mix(.34+.16*uAft,.64,uNoon)*(g.a-body),.90*body+.78*(g.a-body),dark)*hz;vec3 bb=base;
 if(body>.0&&dark<.99){ // by day the planet is a ghost that tints the air in front of it, bands and all
  float b=dot(d,uPl)*PD,q=b*b-(PD*PD-PR*PR);vec3 n=(d*(b-sqrt(max(q,0.)))-uPl*PD)/PR,t=gasT;bb=mix(bb,vec3(dot(bb,vec3(.30,.50,.20)))*vec3(1.12,.98,1.02),.40*uNoon*body);
  t=max(mix(vec3(dot(t,vec3(.33))),t,1.+.45*uAft+.30*uNoon*(1.-uAft))*mix(vec3(1.),vec3(1.16,1.,.86),uAft),0.);float mu=max(dot(n,-d),0.);bb*=mix(vec3(1),.30+1.38*t*vec3(1.06,.98,.94),body*hz*(1.-dark)*(.45+.5*mu));}
 vec3 col=far+bb*(1.-clamp(oc,0.,.92));
 for(int i=0;i<3;i++){float k=uMetA[i].w;if(k<=0.||k>=1.)continue;vec3 A=uMetA[i].xyz,B=uMetB[i].xyz;float h=k*1.25,l=max(h-.38,0.);
  vec3 P=mix(A,B,h),Q=mix(A,B,l),e=P-Q;float u=clamp(dot(d-Q,e)/max(dot(e,e),1e-6),0.,1.);float r=length(d-Q-e*u);float w=max(uPx*.8,.0007);
  col+=mix(vec3(.2,.75,.8),vec3(1.,.9,.75),u)*exp(-r*r/(w*w*(.3+u)))*u*u*u*uMetB[i].w*7.*sin(k*3.14159)*(.2+.8*dark);}
 if(dark>.003){vec2 vu=panoUv(d);vec3 ve=vec3(0);for(int i=0;i<4;i++){vec2 k=vec2(i<2?.75:-.75,(i&1)==0?.75:-.75);ve+=.25*textureLod(uVeil,vu+k/vec2(2048.,420.),0.).rgb;} // a soft tent: slanting rays stay smooth
  vec3 gr=vec3(0);if(uOwn>0.){vec3 ow=own(d,detail<.5?3.:0.),wi=glow(d,22.);gr=ow*mix(.10,.62,uOwn)+wi*.72*mix(1.25,1.,uOwn);if(detail<.5)for(float i=1.;i<5.;i++)gr+=(.52-.08*i)*own(normalize(d+vec3(0,i*.085,0)),4.);gr/=1.+.60*max(gr.g,gr.b);          // for the sea: swell draws the great curtain's light down into a long path
   if(detail<.5)gr*=vec3(1.08,1.06,1.24);                                   // portal and water take it a little cooler
   else{float q=max(wi.g,wi.b),k=smoothstep(.10,.40,q);gr=max(gr+(ow-wi)*uOwn*.14*k,0.)*(1.-.60*k);                                   // only the brightest part is held back, by its wide glow and not pixel by pixel, so that the rays in it stay clear
    gr*=mix(vec3(1.),vec3(1.40,.40,1.28),1.*k*smoothstep(.34,.66,d.y-.20*(2.7-uArch.y)));}}   // and it passes into violet overhead
 // Over the rings the curtain thins to a breath, evenly and whatever the ringlet, and the ice answers with a little of its colour: so every line keeps its contrast.
 float ov=0.;if(dot(d,uPl)>.70){float rt=dot(uPl,uRingN)/dot(d,uRingN)*PD,rr=length(d*rt-uPl*PD)/PR;if(rt>0.)ov=smoothstep(.95,1.45,rr)*(1.-smoothstep(2.3,3.1,rr));}ve/=1.+1.3*max(ve.g,ve.b);ve+=gr*(1.-.45*ov);
 col+=ve*(1.-.86*mix(g.a,max(g.a,.80),ov))*ext+col*ve*ov*.9;}
 // Low night air shared by the view and sea maps. A broad peach tint faces the giant.
 float mist=smoothstep(.45,1.,uNight);
 if(mist>0.&&d.y<.25){ // Above this the Gaussian weight is below 2e-8.
  vec3 indigo=mix(base,vec3(.010,.017,.037),.50);
  indigo+=vec3(.012,.006,.003)*smoothstep(.68,.96,dot(d,uPl));
  col=mix(col,indigo,.84*mist*exp(-sq(17.*d.y)));
 }
 vec4 bn=bank(d);bn*=1.-.85*(1.-uBankL)*g.a;   /* dusk clouds never blot out the rings */ bn.rgb=mix(bn.rgb,base*vec3(1.12,.92,1.)*bn.a,.62*pow(1.-uBankL,3.));/* after sunset they sink into the colour of the dusk behind them */ col=col*(1.-bn.a)+bn.rgb;vec4 c=clouds(d,dark);if(max(uAft,uDayl)>.003){vec3 h=(d*(dot(uPl,uRingN)/dot(d,uRingN))*PD-uPl*PD)/PR;float r=length(h);c*=1.-max(.70*uAft,.40*uDayl)*smoothstep(.9,1.4,r)*(1.-smoothstep(2.5,3.2,r))*step(0.,dot(d,uPl));} /* afternoon streaks thin out before the rings */ col=col*(1.-c.a)+c.rgb;return max(col,0.);}
`;
SH.skyView = SH.sky + `in vec3 vDir;out vec4 o;void main(){vec3 d=normalize(vDir);
 vec3 e=normalize(vec3(d.x,max(d.y,.0005),d.z));o=vec4(sky(e,1.),1.);}`;
// uMir 1: not the whole round but what a mirror under the camera shows, laid out like the picture itself (World.renderPano).
SH.skyPano = SH.sky + `in vec2 vUv;in vec3 vDir;uniform float uMir;out vec4 o;void main(){float az=(vUv.x-.5)*6.2831853,el=vUv.y*vUv.y*1.5707963;
 vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));if(uMir>.5){d=normalize(vDir);d=normalize(vec3(d.x,max(-d.y,.0005),d.z));}o=vec4(min(sky(d,0.),vec3(9.)),1.);}`;
