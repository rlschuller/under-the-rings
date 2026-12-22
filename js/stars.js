// The dance of two galaxies: a restricted N-body simulation, high in the dark right of the planet, round the pole of the turning sky.
// Two heavy centres fall round each other on a softened orbit with a little friction; 65536 light stars feel both and nothing else.
// The first passage (about phase .63) draws out a bridge and two long tails; the centres swing apart, come back, and settle towards dawn.
//
// Its clock is the hour itself, so any hour always shows the same picture. The integrator is a leapfrog, which runs backwards as exactly as forwards:
// moving the time slider back unwinds the dance. Every night starts from fresh discs, so nothing can build up over days.
"use strict";
const SWARM = { W: 256, H: 256, NA: 40960, h: .25, from: .40, day: 960, L: 3.4, U: .054, map: 1024, K: 8, P: 150 };
{ // masses and softenings; a star at the rim of the larger disc (radius 1) goes round in P seconds
  const s = SWARM, w = 6.2831853 / s.P; s.ea = .28; s.eb = .21; s.Rb = .72; s.GA = w * w * (1 + s.ea * s.ea) ** 1.5; s.GB = .62 * s.GA; s.N = Math.round(.85 * s.day / s.h);
}
// The encounters, one a night in turn. r0: widest separation, at t0 seconds; vt: speed there against a circular orbit's; fr: friction; orb, A, B: how orbit and discs are tipped.
SWARM.NIGHTS = [
  { r0: 3.1, vt: .70, fr: .008, t0: 68, orb: [.75, -.5], A: [.80, -.4], B: [-.6, .5] },
  { r0: 3.1, vt: .72, fr: .010, t0: 68, orb: [.30, -.1], A: [.75, -.3], B: [.9, -1.3] },
  { r0: 3.2, vt: .66, fr: .008, t0: 75, orb: [.50, -.35], A: [.90, -.05], B: [.4, .85] },
];
const PULL = `const float GA=${SWARM.GA.toExponential(8)},GB=${SWARM.GB.toExponential(8)},EA=${SWARM.ea},EB=${SWARM.eb},RB=${SWARM.Rb};`;
// Discs in balance. Each star runs on a slightly oval path, and the ovals are turned a little further at every radius: where they crowd we see arms, wound so that they stand open when the two meet.
SH.swSeed = HASH + PULL + `layout(location=0)out vec4 P;layout(location=1)out vec4 V;uniform vec3 uCa,uCb,uVa,uVb;uniform vec3 uAx[2],uAy[2],uAz[2];uniform float uSeed;
void main(){int id=int(gl_FragCoord.x)+int(gl_FragCoord.y)*${SWARM.W},g=id<${SWARM.NA}?0:1;vec3 h=h3(ivec3(id,3,int(uSeed))),k=h3(ivec3(id,7,int(uSeed)));
 float G=g==0?GA:GB,e2=g==0?EA*EA:EB*EB,R=g==0?1.:RB,u=max(.03,mix(pow(h.x,1.15),pow(h.x,.62),step(.42,k.z))*(.80+.34*k.y*k.y)),a=u*R*1.08;      // a crowded heart in a wide even disc
 float w=sqrt(G)*pow(a*a+e2,-.75),kap=w*sqrt(max(4.-3.*a*a/(a*a+e2),.5)),th=h.y*6.2831853,psi=-1.7*log(u+.10)-(w-kap*.5)*60.,oval=.18*clamp(u*2.,0.,1.),x=2.*(th-psi);
 float r=a*(1.-oval*cos(x)),q=th+2.*w/kap*oval*sin(x),vr=a*oval*kap*sin(x),vt=a*a*w/r,z=(h.z+k.x-1.)*R*(.035+.16*exp(-u*u*40.));vec2 c=vec2(cos(q),sin(q)),vv=c*vr+vec2(-c.y,c.x)*vt;
 P=vec4((g==0?uCa:uCb)+uAx[g]*c.x*r+uAy[g]*c.y*r+uAz[g]*z,u);V=vec4((g==0?uVa:uVb)+uAx[g]*vv.x+uAy[g]*vv.y,k.y);}`;
// Up to ${K} steps in one pass. The state is (place at step n, speed at step n + 1/2).
SH.swStep = PULL + `layout(location=0)out vec4 P;layout(location=1)out vec4 V;uniform sampler2D uP,uV;uniform vec3 uCa[${SWARM.K}],uCb[${SWARM.K}];uniform int uCnt;uniform float uH;
vec3 pull(vec3 x,int i){vec3 a=uCa[i]-x,b=uCb[i]-x;return a*(GA*pow(dot(a,a)+EA*EA,-1.5))+b*(GB*pow(dot(b,b)+EB*EB,-1.5));}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);P=texelFetch(uP,c,0);V=texelFetch(uV,c,0);
 for(int i=0;i<${SWARM.K};i++){if(i>=uCnt)break;if(uH>0.){P.xyz+=uH*V.xyz;V.xyz+=uH*pull(P.xyz,i);}else{V.xyz+=uH*pull(P.xyz,i);P.xyz+=uH*V.xyz;}}}`;
// Grains of light, softer pools of unresolved stars, a few wide glows, and dust (which goes to alpha). uTex: map texels per unit of length.
SH.swV = `uniform sampler2D uP,uV;uniform float uAhead,uTex,uGrain,uYoung,uDust;out vec4 vC;out vec2 vS;
float hs(int i,int k){uint v=uint(i)*747796405u+uint(k)*2891336453u;v=((v>>((v>>28u)+4u))^v)*277803737u;return float((v>>22u)^v)/4294967295.;}
void main(){int id=gl_VertexID;ivec2 c=ivec2(id%${SWARM.W},id/${SWARM.W});vec4 P=texelFetch(uP,c,0),V=texelFetch(uV,c,0);vec2 p=(P.xy+V.xy*uAhead)/${SWARM.L.toFixed(2)};
 float u=P.w,k=hs(id,1),b=hs(id,2),t=hs(id,3),g=step(${SWARM.NA}.,float(id)),edge=smoothstep(1.,.62,length(p));gl_Position=vec4(p,0.,1.);vC=vec4(0);vS=vec2(1.);gl_PointSize=1.;
 if(edge<=0.){gl_Position=vec4(2.,2.,0.,1.);return;}
 vec3 heart=mix(vec3(1.,.70,.40),vec3(1.,.62,.46),g),mid=mix(vec3(.92,.44,.36),vec3(.86,.40,.44),g),rim=mix(mix(vec3(.18,.60,.60),vec3(.40,.50,.80),t),mix(vec3(.46,.36,.80),vec3(.82,.42,.50),t),g);
 vec3 col=mix(mix(heart,mid,smoothstep(.10,.42,u)),rim,smoothstep(.34,.72,u+.22*(t-.5)));
 bool dust=k>=.9625&&k<=.9875;float s,a; // width in units of length, light
 if(k<.80){s=0.;a=.16+.9*b*b*b*b;if(b>.985&&u>.3){a=2.6*uYoung;col=mix(rim,vec3(.75,.92,1.),.35);}}
 else if(k<.95||k>.9875){s=.034;a=.050;}else if(k<.9625){s=.115;a=.24;}else{s=.050;a=u>.18?1.:0.;col=vec3(0);}
 float px=max(s*uTex,.80);a*=s>0.?.0045/(s*s):1.;a*=s>0.?1.:uGrain;                                        // the same light whatever the size of the map
 vC=vec4(col*a*.105,dust?a*.050*uDust:0.)*edge;float z=ceil(px*5.3)+1.;vS=vec2(.5/(px*px),z);gl_PointSize=z;}`;
SH.swF = `in vec4 vC;in vec2 vS;out vec4 o;void main(){vec2 q=(gl_PointCoord-.5)*vS.y;o=vC*max(0.,exp(-dot(q,q)*vS.x)-.03);}`;
class Swarm {
  static sources() { return [[SH.full, SH.swSeed], [SH.full, SH.swStep], [SH.swV, SH.swF]]; }
  constructor() {
    const gl = GLX.gl, s = SWARM, f = { fmt: gl.RGBA32F, nearest: true };
    this.seed = GLX.program("swSeed", SH.full, SH.swSeed); this.move = GLX.program("swStep", SH.full, SH.swStep); this.dots = GLX.program("swDots", SH.swV, SH.swF);
    this.st = [0, 1].map(() => GLX.target([GLX.tex(s.W, s.H, f), GLX.tex(s.W, s.H, f)]));
    const t = GLX.tex(s.map, s.map, { mips: true }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); this.map = GLX.target(t);
    GLX.bind(this.map); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); GLX.mips(t);
    this.night = null; this.n = 0; this.k = 0; this.rate = 0; this.size = 256;
  }
  // The path of the two centres for one night, step by step, in the frame of their common centre of mass.
  path(night) {
    const s = SWARM, c = s.NIGHTS[((night % s.NIGHTS.length) + s.NIGHTS.length) % s.NIGHTS.length], mu = s.GA + s.GB, n0 = Math.round(c.t0 / s.h), rel = new Float64Array((s.N + 2) * 2);
    const run = (dir, from, to, fr) => {
      let x = c.r0, y = 0, vx = 0, vy = c.vt * Math.sqrt(mu / c.r0);
      for (let i = from; ; i += dir) { rel[i * 2] = x; rel[i * 2 + 1] = y; if (i === to) break; const d2 = x * x + y * y, a = mu * (d2 + .1225) ** -1.5, f = fr * Math.exp(-d2 / .81), h = s.h * dir; vx -= h * (a * x + f * vx); vy -= h * (a * y + f * vy); x += h * vx; y += h * vy; }
    };
    run(1, n0, s.N + 1, c.fr); run(-1, n0, 0, 0);
    this.ax = [c.orb, c.A, c.B].map(([tip, turn]) => { const C = Math.cos(tip), S = Math.sin(tip), a = Math.cos(turn), b = Math.sin(turn); return [[a, b, 0], [-b * C, a * C, S], [b * S, -a * S, C]]; });
    const [X, Y] = this.ax[0], put = (m, k) => { const o = new Float32Array((s.N + 2) * 3); for (let i = 0; i < s.N + 2; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = m * (rel[i * 2] * X[j] + rel[i * 2 + 1] * Y[j]); return o; };
    this.ca = put(-s.GB / mu); this.cb = put(s.GA / mu); this.night = night;
    let at = 0; for (let i = 1; i < s.N * .55; i++) if (Math.hypot(rel[i * 2], rel[i * 2 + 1]) < Math.hypot(rel[at * 2], rel[at * 2 + 1])) at = i; this.near = at * s.h; // when they first pass
  }
  begin(night) {
    const s = SWARM, gl = GLX.gl; if (night !== this.night) this.path(night);
    const v = c => [0, 1, 2].map(j => (c[3 + j] - c[j]) / s.h), [, A, B] = this.ax;
    GLX.bind(this.st[0]); GLX.use(this.seed, { uCa: this.ca.subarray(0, 3), uCb: this.cb.subarray(0, 3), uVa: v(this.ca), uVb: v(this.cb), uAx: [...A[0], ...B[0]], uAy: [...A[1], ...B[1]], uAz: [...A[2], ...B[2]], uSeed: ((night % 97) + 97) % 97 }); GLX.tri(); this.n = 0;
  }
  // In the dark right of the planet, beside the pole of the turning sky; on tall screens in the open sky above the planet.
  static place(asp) {
    const v = Math.min(1, Math.max(0, (1.2 - asp) / .3)), k = v * v * (3 - 2 * v), az = Math.min(.565, Math.atan(.42 * asp));
    return V3.dir(az + (.23 - az) * k, .452 + .26 * k);
  }
  // clock: the hour, counted on through the days, so its whole part tells the nights apart.
  step(clock, env, dt, eco) {
    const s = SWARM, gl = GLX.gl, dark = Math.min(1, env.uNight + env.uEcl * .6), night = Math.floor(clock - .25), t = Math.max(0, Math.min((s.N - 1) * s.h, (clock - night - s.from) * s.day));
    env.uSwarm = this.map; env.uSwarmK = [0, 1]; env.uSwarmC = Swarm.place(env.uRes[0] / env.uRes[1]); if (dark < .008) { this.k = 0; return; }
    if (night !== this.night) { this.begin(night); this.k = 0; }
    const want = Math.floor(t / s.h); let gap = want - this.n;
    if (this.n > 0 && want < this.n * .4) { this.begin(night); gap = want; }                                 // shorter from the start than backwards
    if (Math.abs(gap) > 200) this.k = 0;                                                                      // a leap in time: run there unseen
    let left = 48; while (gap && left--) {
      const dir = Math.sign(gap), c = Math.min(s.K, Math.abs(gap)), a = new Float32Array(s.K * 3), b = new Float32Array(s.K * 3);
      for (let i = 0; i < c; i++) { const m = (dir > 0 ? this.n + 1 + i : this.n - i) * 3; a.set(this.ca.subarray(m, m + 3), i * 3); b.set(this.cb.subarray(m, m + 3), i * 3); }
      GLX.bind(this.st[1]); GLX.use(this.move, { uP: this.st[0].texs[0], uV: this.st[0].texs[1], uCa: a, uCb: b, uCnt: c, uH: s.h * dir }); GLX.tri(); this.st.reverse(); this.n += c * dir; gap -= c * dir;
      if (this.n === 0) { this.begin(night); break; }
    }
    // While the hour is being pulled along the dance dims, and comes back when time walks again.
    if (dt > 0) { const r = Math.abs(t - (this.t ?? t)) / dt; this.rate += (r - this.rate) * (1 - Math.exp(-dt * 6)); const q = Math.min(1, Math.max(0, (this.rate - 6) / 50)), goal = gap ? 0 : 1 - .8 * q; this.k += (goal - this.k) * (1 - Math.exp(-dt * (goal < this.k ? 5 : 1.1))); }
    this.t = t;
    // One texel of the map is a little less than one pixel of the picture; stars are redrawn at every size, so they stay fine when we look closer.
    const N = this.size = Math.round(Math.max(192, Math.min(s.map, 2 * s.L * s.U / env.uPx * (eco ? 1 : 1.25)))), after = t - this.near;
    GLX.bind(this.map); gl.viewport(0, 0, N, N); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    GLX.use(this.dots, { uP: this.st[0].texs[0], uV: this.st[0].texs[1], uAhead: t - this.n * s.h, uTex: N / (2 * s.L), uGrain: 1, uDust: after > 0 ? .3 + .7 * Math.exp(-after / 110) : 1, uYoung: 1 + (after > 0 ? 1.1 * Math.min(1, after / 40) * Math.exp(-after / 160) : 0) }); gl.drawArrays(gl.POINTS, 0, s.W * s.H); gl.disable(gl.BLEND);
    GLX.mips(this.map.texs[0]); env.uSwarmK = [this.k, N / s.map];
  }
}
// For the sky: s is a direction. Returns light, and in alpha how much dust stands in front of what lies behind.
{ const n = v => v.toFixed(7);
SH.swarm = `uniform sampler2D uSwarm;uniform vec2 uSwarmK;uniform vec3 uSwarmC;
vec4 swarm(vec3 s){vec3 c=uSwarmC,X=normalize(vec3(-c.z,0.,c.x));float z=dot(s,c);if(z<.9||uSwarmK.x<=0.)return vec4(0);vec3 Y=cross(X,c);vec2 q=vec2(dot(s,X),dot(s,Y))/(z*${n(SWARM.L * SWARM.U)});if(dot(q,q)>1.)return vec4(0);
 return textureLod(uSwarm,(q*.5+.5)*uSwarmK.y,clamp(log2(uPx*uSwarmK.y*${n(SWARM.map / (2 * SWARM.L * SWARM.U))}),0.,3.))*vec4(vec3(uSwarmK.x),uSwarmK.x);}`; }
