// GLSL for the monuments: the gate (a broken stone ring with a membrane stretched inside it) and a few distant relics.
// Every monument is a raymarched SDF drawn as one premultiplied layer: stone with analytic edge coverage, plus anything translucent.
"use strict";
const STONE = ENV + `in vec3 vDir;out vec4 o;uniform float uFlip;uniform mat4 uVP;uniform vec3 uGate;uniform float uGateYaw,uEco;uniform sampler3D uN3,uN3x;uniform sampler2D uN2;
float h1(float n){return fract(sin(n*91.17+4.1)*4375.85);}
mat2 r2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
// Trilinear noise at a world frequency, faded out before it can alias. uN3x holds only the first channel of uN3, which is quicker to read.
float n3(vec3 p,float f,float px){return textureLod(uN3x,p*f,0.).x*smoothstep(.45,.12,px*f*16.);}
vec4 n2(vec2 p,float f,float px){return textureLod(uN2,p*f,log2(max(px*f*1024.,1e-3)));}
// Depth for a world point; the mirrored pass flips the point before projecting.
float zAt(vec3 w){vec4 c=uVP*vec4(w.x,w.y*uFlip,w.z,1.);return clamp(c.z/c.w*.5+.5,0.,1.);}
const float FARZ=.9999998;
// Common light rig. al albedo, N normal, flat_ 1 on faces falling to 0 on arrises (keeps them from sparkling), e view ray, ao occlusion, sh sun shadow, wet 0..1
float gFl=1.;// how evenly the surface runs here: 1 on smooth stone, less at an edge
float gMat=0.;// 1 on the ring: dry mineral stone, which scatters sunlight evenly and mirrors nothing until the sea has wetted it
bool gSoft=false;// smooth bodies take the plain horizon colour: the haze beside a low sun would draw hot streaks on them
// Sunlight at height h of a monument (0 the water .. 1 its top). In the morning it finds the top first and slides down to the sea, for some
// 25 seconds; before and after that, and for the rest of the day, it is simply the sun. The first morning colour is the one in celestial().
vec3 gSunL=vec3(0);
vec3 sunAt(float h){float e=uSun.y;if(uSun.z<0.||abs(e)>.10)return uSunCol*uSunVis;
 return (e<.02?vec3(3.456,.918,.324):uSunCol/smoothstep(-.055,.055,e))*smoothstep(0.,.050,e-mix(.012,-.085,clamp(h,0.,1.)));}
vec3 stoneLight(vec3 al,vec3 N,float flat_,vec3 e,float ao,float sh,float wet){
 float up=.5+.5*N.y,nv=dot(N,-e),fr=pow(1.-max(nv,0.),4.)*smoothstep(-.02,.14,nv)*flat_;vec3 sky=mix(gSoft?uHor:hazeAt(N+vec3(0.,0.,1e-4)),uZen,.35+.35*N.y);
 vec3 c=al*(mix(uAmb,sky,.55)*(gMat>0.?.14+1.32*up:.35+.9*up)*ao)*(1.+.3*gMat);// carved stone: what turns to the sky and what turns away differ more
 vec3 sl=gSunL;float nl=max(dot(N,uSun),0.);if(gMat>0.){sl=mix(sl,dot(sl,vec3(.3,.5,.2))*vec3(1.10,1.,.86),.42);nl=max((dot(N,uSun)+.10)/1.10,0.);nl*=1.16/(nl+.66);fr*=.35;}
 c+=al*sl*nl*sh*1.15*mix(gMat>0.?.6:.35,1.,flat_);
 c+=al*uShine*(max(dot(N,uPl)*.8+.2,0.)*(4.6+3.6*uNight)+.45+.5*uNight)*ao*(gSoft?1.-0.875*uNight:1.);// the sleeper keeps the dark, and is drawn by its edges
 // grazing light creeping round the silhouette from the sun or the eclipsed limb
 float back=pow(max(dot(e,uSun)*.5+.5,0.),3.);
 c+=(uGlow*.30+gSunL*.16+vec3(1.,.46,.24)*uEcl*.22)*fr*back*smoothstep(-.35,.6,dot(N,uSun))*ao;
 if(gMat>0.&&wet<.02)return c;
 vec3 R=reflect(e,N);R.y=abs(R.y);c+=pano(normalize(R+vec3(0.,1e-4,0.)),3.)*(fr*.8+.04)*(gMat>0.?.6*wet:mix(.12,.75,wet))*ao;
 return c;}
// Where stone meets the sea: a soaked dark band whose edge the swell keeps moving, a thin gleam of water at that edge, and at the very foot
// the stone takes the colour of the sea it stands in. D: distance, so that far monuments get a band as wide on screen as near ones.
vec3 shore(vec3 c,vec3 w,vec3 rd,float D){float k=clamp(D/480.,1.,2.4),y=w.y+.6;if(y>13.*k)return c;
 float n=textureLod(uN2,w.xz*.0045/k+vec2(uTime*.0014,-uTime*.0010),4.).g,h=k*(2.+3.6*smoothstep(.36,.64,n)+.8*sin(uTime*.31+(w.x*.045+w.z*.03)/k));
 vec3 s=pano(normalize(vec3(rd.x,abs(rd.y)+.10,rd.z)),4.);
 c*=mix(vec3(1.),vec3(.36,.42,.45),smoothstep(h+3.4*k,h-.8*k,y));
 float e=(y-h)/(.8*k);c+=s*.13*exp(-e*e);return mix(c,s*.42,.78*smoothstep(h*.62,0.,y));}
vec3 airOver(vec3 c,vec3 w,vec3 ro,vec3 rd,float reach){float d=length(w-ro),y=max(w.y,0.);
 return mix(c,hazeAt(rd),1.-exp(-d/reach*(1.+1.6*exp(-y/16.))));}
`;

// The ring is drawn in one of two ways. In the mirror (SH.gateR) and in light mode (SH.gate) one program does it all. Otherwise it goes in steps, because a
// small program runs far quicker than a big one: gateM only marches two rays per pixel and notes where they land; gateA gives those places their colour, in a
// picture of its own; gateC lays that into the scene; and only the few pixels on edges and carving where the two rays disagree are finished with two more
// (gateB). Graphics cards shade pixels in groups of 32: scattered through the picture those few held up everyone around them.
// The passes: 0 the whole ring in one go (light mode), 1 gateA, 2 gateB, 3 gateM, 4 the whole ring in the mirror. What a pass knows beforehand is a constant to it.
const GATE_KNOWS = [[], [["uniform float uFlip;", "const float uFlip=1.;"], ["uGateYaw,uEco;", "uGateYaw;const float uEco=0.;"]], [], [], [["uniform float uFlip;", "const float uFlip=-1.;"]]];
GATE_KNOWS[1].push(["out vec4 o;", "layout(location=0) out vec4 o;layout(location=1) out vec4 oz;"]); GATE_KNOWS[2] = [...GATE_KNOWS[1].slice(0, 2), ["in vec3 vDir;", "uniform vec3 uF;uniform vec2 uTan,uRes;vec3 vDir;"]]; GATE_KNOWS[3] = [...GATE_KNOWS[1].slice(0, 2), ["out vec4 o;", "layout(location=0) out vec4 o;layout(location=1) out float oNear;"]];
const GATE_SRC = pass => `#define PASS ${pass}
` + GATE_KNOWS[pass].reduce((s, [a, b]) => s.replace(a, b), STONE) + `
// How bright the healed ring is in the water during totality (stone and carving together). 1 = as designed; raise it if the sea swallows the ring.
const float MIRROR_RING_LIGHT=1.;
const float AURK=3.4;const float GR=92.,SEG=24.,ST=6.2831853/SEG,BR=8.5*ST,RI=83.;
float gF=0.,mF=0.;// how far this is broken stone and not a worked face
vec3 gQ;float gI,gL,gE;// local coordinates, id and looseness of the nearest block
// "The reflection remembers": gW goes 0..1 in the mirrored pass only, and closes the break: the three loose stones
// glide home and their fractures close. Always 0 in the world above.
uniform float uWhole;uniform vec4 uHush;
#if PASS==1||PASS==2||PASS==3
const float gW=0.;
#else
float gW=0.;
#endif

float loose(float A){return (1.-smoothstep(.14,.53,abs(A-BR)))*(1.-gW);}
// What never changes about a block, or only from frame to frame, is worked out once and handed over (see GATE below): its turn and dice, the two
// planes that take its corners, and for the three loose ones where they float and how far they have gone home.
// The joints are not evenly spaced: uBlk[3i+1].w is half a block's length, uBlk[3i+2].w how far (in sectors) its first joint has moved. They fall between two moons.
// uBit: a bite out of the outer rim (place along the block, size), how pale the block is, how far it has sunk
uniform vec4 uBlk[72],uFree[9],uBit[24];uniform vec3 uHome;
// the block at an angle, how far the nearest joint is (in sectors) and which block lies beyond it
float sector(float a,out float jd,out float nb){float u=a/ST,i=floor(u),f=u-i,k=mod(i,SEG),n=mod(k+1.,SEG),lo=uBlk[int(k+.5)*3+2].w,hi=1.+uBlk[int(n+.5)*3+2].w;
 if(f<lo){jd=lo-f;nb=k;return mod(k+23.,SEG);}if(f>hi){jd=f-hi;nb=k;return n;}jd=min(f-lo,hi-f);nb=f-lo<hi-f?mod(k+23.,SEG):n;return k;}
float arcOf(float i){int n=int(i+.5)*3;return (i+uBlk[n+2].w)*ST*GR+uBlk[n+1].w+.2;}// where the middle of a block lies along the ring
// The block in hand: everything about it that does not change from point to point is looked up once, when the ray or the shading turns to it.
float bI=-1.,bHw,bL,bArc;vec4 bB,bM1,bM2,bT,bFa,bFb,bFc;vec3 bBox;bool bFree;
void take(float i){if(i==bI)return;bI=i;int j=int(i+.5),n=j*3;bB=uBlk[n];bM1=uBlk[n+1];bM2=uBlk[n+2];bT=uBit[j];bHw=gW;bL=0.;bArc=arcOf(i)/GR-BR;
 bBox=vec3(9.2+(bB.z-.5)*.5-bT.w*.5,bM1.w,7.4+(bB.w-.5)*.3-bT.w);
 // Three broken voussoirs still belong to their slots, including their share of the lunar frieze.
 // They drift and turn about the original arc before it is unrolled into carving coordinates.
 bFree=i>6.5&&i<9.5;if(bFree){int k=(j-7)*3;bFa=uFree[k];bFb=uFree[k+1];bFc=uFree[k+2];bHw=uHome[j-7];bL=.78*(1.-bHw);bBox.y=mix(i==7.?10.4:i==8.?6.4:8.2,bBox.y,bHw);}}
vec3 slotDir(vec3 v){return vec3(bB.x*v.x+bB.y*v.y,-bB.y*v.x+bB.x*v.y,v.z);}// its upright frame, x outwards, y along the ring
vec3 freeDir(vec3 v){return vec3(dot(bFa.xyz,v),dot(bFb.xyz,v),dot(bFc.xyz,v));}// and, for a loose one, its own
vec3 unroll(vec3 q){float w=max(q.x+GR,30.),k=q.y/w;return vec3(length(vec2(w,q.y))-GR,GR*k*(1.-k*k*.333),q.z);}
vec3 local(vec3 p){vec3 q=slotDir(p);q.x-=GR;if(bFree)q=freeDir(q-vec3(bFa.w,bFb.w,bFc.w));return unroll(q);}
// q: a point in the unrolled frame of the block in hand
float vou(inout vec3 q,out float E){float i=bI,hw=bHw;vec4 T=bT;vec3 bb=bBox;q.x+=T.w*.5;
 float pan=smoothstep(6.3,5.4,abs(q.x));bb.z-=.70*pan;bb.x-=1.0*smoothstep(3.4,.6,abs(q.z))*step(q.x,0.);
 vec3 ed=abs(q)-bb;E=smoothstep(-4.,-.3,ed.x+ed.y+ed.z-max(ed.x,max(ed.y,ed.z))-min(ed.x,min(ed.y,ed.z)));
 float d=box(q,bb,1.15),d0=d;// arrises worn round
 // The ring broke along four faces; what is left on either side of a gap still fits the other: each pair of stones shares one plane.
 if(i>5.5&&i<10.5){float f1=.24*q.x+.23*q.z,f2=-.38*q.x+.28*q.z,f3=.50*q.x-.18*q.z,f4=-.30*q.x-.20*q.z;
 if(i==6.)d=max(d,max(q.y+f1-13.6,q.y-.42*q.x-16.)*.90-hw*18.);
 if(i==7.)d=max(d,max(q.y+f2-9.4,-q.y-f1-9.7)*.90-hw*18.);
 if(i==8.)d=max(d,max(q.y+f3-5.3,-q.y-f2-5.3)*.87-hw*18.);
 if(i==9.)d=max(d,max(q.y+f4-7.2,-q.y-f3-6.9)*.87-hw*18.);
 if(i==10.)d=max(d,max(-q.y-f4-9.9,-q.y-.34*q.x-11.)*.90-hw*18.);}
 // the worst of the weather: a piece gone from the outer rim
 if(T.y>0.){float b=T.y*(1.-hw)-length((q-vec3(bb.x+T.y*.62,T.x,bb.z*.7))*vec3(1.,.72,.78)),s=max(1.6-abs(d-b),0.);d=max(d,b)+s*s*.156;}
 gF=smoothstep(.05,T.y>0.?2.8:.8,d-d0)*(1.-hw);
 // each block has lost a corner or two, the loose ones more
 vec3 m=bM1.xyz;d=max(d,dot(q,m)-dot(abs(m),bb)*(.97-.20*bL*bB.w+hw));
 m=bM2.xyz;d=max(d,dot(q,m)-dot(abs(m),bb)*(.98-.2*bL*bB.z+hw));
 return d;}
// The distance to the ring, in pieces, so that the march can take them one at a time: the block whose sector p is in, then the core.
float mD,mA,mR,mN,mJ;// distance so far, angle and radius of p, the neighbour, and the joint towards it
float mapOwn(vec3 p){mA=atan(p.y,p.x);mR=length(p.xy);mD=max(11.,abs(mR-GR)*.7);gI=-1.;gL=0.;gE=1.;gQ=p;mF=0.;return sector(mA,mJ,mN);}
void inBlock(vec3 q){float E,d=vou(q,E);if(d<mD){mD=d;mF=gF;gE=E;gQ=q;gI=bI;gL=bL;}}
void mapBlock(vec3 p,float i){if(i>12.5&&i<22.5)return;take(i);inBlock(local(p));}
// a solid core behind the joints, so seams read as dark lines and never as slits of sky
float mapCore(vec3 p,float da){float core=max(abs(mR-GR)-7.9,abs(p.z)-5.5);
 core=max(core,(.49-.6*gW-da)*GR)+1.6*(1.-gW)*(1.-smoothstep(.60,.75,da)); // inset at the fractured ends
 if(core<mD){mD=core;gQ=p;gI=200.;gL=0.;gE=0.;mF=0.;}
 return mD;}
// Every stone, the loose ones too, stays inside its own sector, so the neighbour is never worked out: past the joint the next step finds it.
float coreA(){return abs(mA-(mA<-1.?-6.2831853:0.)-BR);}
float map(vec3 p){mapBlock(p,mapOwn(p));return mapCore(p,coreA());}
// Carving that belongs to the ring, not to its blocks: channels running the whole way round, and between them a procession of moons,
// waxing and waning with the angle, the new moon only a thin ring. a: arc length along the ring, x: radial offset. Returns groove depth 0..1.
// carveAt() finds the moon a point belongs to; carve() may then be asked for several points close to it.
float gCd;// distance to the nearest cut
float gKd=0.;// what became of this moon: 0 as it was cut, 1 broken away, 2 overgrown, 3 still holding its gold. The water remembers them all whole
vec4 gMo;float gMx;// that moon: its place, radius, the offset of its shadow, 1 full 0 waxing or waning -1 new; how far the band wanders here
void carveAt(float a){float c=floor(a/8.03+.5),ph=(c-6.)*.5236,cp=cos(ph),h=fract(c*.618);gMo=vec4(c*8.03+(h-.5)*.35,2.28+.16*fract(h*7.3),0.,cp>.95?1.:cp<-.95?-1.:0.);gKd=c==18.||c==5.?3.:c==3.||c==14.||c==26.||c==34.?1.:c==9.||c==20.||c==32.?2.:0.;if(gKd<2.5)gKd*=step(gW,.5);if(c==18.)gMo.xy=vec2(c*8.03,3.75);// the full moon at the crown is the largest, and the channels stop for it
 gMo.z=sin(ph)*gMo.y*1.55;gMx=.08*sin(a*.093)+.04*sin(a*.31+1.);}
float carve(float a,float x,float px,out float moon){float f=max(px*(uEco>.5?1.15:.85),.11),w=.34,R=gMo.y;x+=gMx;float D=min(abs(abs(x)-4.5),abs(x-3.3));vec2 q=vec2(a-gMo.x,x+.55);
 float l=length(q),m=l-R;if(R>3.)D=max(D,R+1.25-l);if(gKd==1.){gCd=D-w;moon=0.;return max(smoothstep(w+f,max(w-f,-.1),D)*min(1.,1.6*w/f),.32*smoothstep(1.2,-1.2,m+.5*sin(q.x*1.7+gMo.x)+.4*sin(q.y*2.3)));}m=gMo.w>.5?m:gMo.w<-.5?abs(l-R*.88)-.30:max(m,R*1.12-length(q-vec2(gMo.z,0.)));
 gCd=min(D-w,m);moon=smoothstep(f,-f,m)*smoothstep(1.9,.8,px);return max(smoothstep(w+f,max(w-f,-.1),D)*min(1.,1.6*w/f),moon*.9);}
float gPx;
float gHo=-1.;// the long hollows change so slowly that one look per ray will do
float roughB(vec3 p,float d,float b){
 // the sea has worked on the ring as a whole: long hollows that ignore the joints
 if(gHo<0.)gHo=max(n3(p,.0125,gPx)-.02,0.)*1.5;d+=gHo*(1.-gL);
 if(mF>.01)d+=mF*abs(b)*2.4;// where it broke, it broke unevenly
 return d+max(b+.05,0.)*mix(.10,1.15,gE);}
float rough(vec3 p,float d){if(d>1.2)return d-.25;vec3 q=gQ+gI*13.7;
 return roughB(p,d,n3(q*vec3(1.6,1.,1.),.031,gPx));}
// one long uneven crack through some of the blocks
float gLf=1.;vec4 gCk=vec4(0);// weathering and the crack at the point being shaded: too slow to change across it. gCk: lean, place, side, 1 if there is one
void splitAt(vec3 q,float i){float h=h1(i+23.);gCk=h<.70||i>50.||abs(i-8.)<1.5?vec4(0):vec4((h1(i+9.)-.5)*1.3,(h-.72)*22.+n3(q+i,.019,.1)*4.5,h>.85?1.:-1.,1.);}
float split(vec3 q){float w=max(.5,gPx*1.3);return gCk.w*.5/w*smoothstep(w,0.,abs(q.y-gCk.y-q.x*gCk.x-q.z*.25))*smoothstep(-9.,5.,q.x*gCk.z);}
// Along a ray the block's frame turns into a straight line, so the march needs neither angles nor look-ups until it crosses a joint.
vec3 mO,mV;// the ray in the upright frame of the block in hand
void aim(float i,vec3 p0,vec3 r){take(i);mO=slotDir(p0);mO.x-=GR;mV=slotDir(r);}
void aimAt(vec3 p,vec3 p0,vec3 r){float jt,nb;aim(sector(atan(p.y,p.x),jt,nb),p0,r);}
float mapN(vec3 p0,vec3 r,float t){vec3 s=mO+mV*t,u=unroll(s);float hl=bM1.w+.2;
 if(abs(u.y)>hl){aim(mod(bI+(u.y>0.?1.:23.),SEG),p0,r);s=mO+mV*t;u=unroll(s);}
 vec3 p=p0+r*t;mR=u.x+GR;mD=max(11.,abs(u.x)*.7);gI=-1.;gL=0.;gE=1.;gQ=p;mF=0.;float da=abs(bArc+u.y/GR);
 if(bI<12.5||bI>22.5)inBlock(bFree?unroll(freeDir(s-vec3(bFa.w,bFb.w,bFc.w))):u);
 float d=mapCore(p,da);return rough(p,bFree?min(d,6.):d);}// shorter strides in the gap, not to leap over the next stone
// the finest grain only bends the light: it is left out of the march
float gH=-1.;
float mapF(vec3 p){float d;mD=1e3;if(gH>50.||gH<-.5){mA=atan(p.y,p.x);mR=length(p.xy);mapCore(p,coreA());}else mapBlock(p,gH);d=rough(p,mD);if(uFlip>0.&&d<2.8){vec3 q=gQ+gI*13.7;d+=n3(vec3(q.x*.5,q.y*.5,q.z*1.6),.055,gPx)*.14;}if(uFlip>0.&&gI<50.&&gI>-.5&&d<3.){float mo;if(abs(gQ.z)>4.8&&mF<.99)d+=carve(gQ.y+arcOf(gI),gQ.x,gPx,mo)*mix(.42,1.05,smoothstep(.55,.12,gPx))*gLf*(1.-mF)*smoothstep(4.8,5.4,abs(gQ.z));d+=split(gQ)*.6;}return d;}
vec4 normalAt(vec3 q,float eps){vec2 k=vec2(1,-1)*eps;vec3 n=vec3(1e-6);for(int i=min(int(uTime),0);i<4;i++){vec3 v=i==0?k.xyy:i==1?k.yyx:i==2?k.yxy:k.xxx;n+=v*mapF(q+v);}
 return vec4(normalize(n),smoothstep(.86,.985,length(n)/(4.*eps*eps)));}

// --- what the membrane shows: the same arch on another sea, and through it another, for ever. One shared horizon; the way in
// drifts off to one side, and it is deep dusk near us and light only at the far end ---
// The horizon in there is the horizon out here: VP.y is our own eye height, set in main().
uniform float uPortalDawn;// 0..1, late at night: it is already morning on the other side
vec2 VP=vec2(.36,.053);const float SC=.42,WL=.012;
// sky (T) and horizon (H) of the n-th place: its own hour, leaning to the hour outside (gold in the eclipse, rose at dusk, petrol at night)
void hour(float n,out vec3 T,out vec3 H){vec3 w=.5+.5*cos(n*1.35+vec3(0.,2.1,4.2));w*=w;w/=w.x+w.y+w.z;
 vec3 h=w.x*vec3(.27,.120,.125)+w.y*vec3(.050,.175,.195)+w.z*vec3(.27,.175,.105),t=w.x*vec3(.026,.022,.048)+w.y*vec3(.006,.034,.050)+w.z*vec3(.030,.024,.042);
 float du=clamp(4.*uNight*(1.-uNight),0.,1.),nt=uNight*(1.-du);
 vec3 ph=uEcl*vec3(.30,.165,.10)+du*vec3(.28,.125,.120)+nt*vec3(.045,.150,.175);float k=.74*clamp(uEcl+du+nt,0.,1.);
 H=mix(h,ph/max(uEcl+du+nt,1.),k);T=mix(t,vec3(.008,.024,.040),k*.6);}
vec3 gOut;// the sky outside, behind the membrane: the nearest place takes its colour towards the rim, so the opening has no edge of its own
// s: scale of the arch we are looking through, 1 at the gate itself and shrinking towards the light
vec3 place(float n,vec2 x,float px,float s){vec3 T,H;hour(n,T,H);float v=(x.y-VP.y)/max(s,.06),far=smoothstep(.75,.06,s);
 H*=mix(.30,1.35,far);H=mix(H,vec3(.40,.245,.130),.80*smoothstep(.30,.05,s));T=mix(T*.9,mix(T*1.6,H*.45,.5),far);
 // morning comes from the far end and reaches the nearest place last and faintest
 {float D=uPortalDawn*(.22+.78*far);H=mix(H,mix(vec3(.30,.150,.130),vec3(.60,.385,.250),far),D);T=mix(T,mix(vec3(.050,.055,.095),vec3(.150,.180,.250),far),D);}
 vec3 c=mix(H,T,1.-exp(-abs(v)*3.1));float ow=.60*smoothstep(.45,1.,s)*smoothstep(.80,1.02,length(x));
 // long cloud banks, closing up towards that horizon as ours do
 if(v>.004){float k=1./(v+.10);vec2 q=vec2((x.x-VP.x)/max(s,.06)*k*.055+n*.37,k*.075+n*.21+uTime*.0004);float cl=textureLod(uN2,q,.6+log2(1.+px/max(s,.06)*k*40.)).r;
  cl=smoothstep(.42,.72,cl)*smoothstep(.02,.12,v)*smoothstep(1.5,.5,v);c=mix(c,mix(T*.55,H*1.25,exp(-v*3.4)),cl*.85);}
 c=mix(c,gOut,ow);if(v>.02)return c;
 // the sea takes the sky's colour at the horizon, deepens towards us, and carries slow broad ripples
 float dp=max(-v,0.);vec3 pet=mix(vec3(.010,.031,.038)+T*.2,H*.45,far),sea=mix(mix(H,pet,.62),pet,1.-exp(-dp*11.));sea=mix(sea,vec3(.004,.013,.018)+T*.12,1.-exp(-dp*3.2));
 float rp=textureLod(uN2,vec2(x.x*.10/(dp+.05),.09/(dp+.05)+uTime*.0022),2.).g-.5;sea*=1.+rp*.9*smoothstep(0.,.10,dp);float gl=texture(uN2,vec2((x.x-VP.x)*.5/(.03-min(v,0.)),.05/(.02-min(v,0.))+uTime*.0035)).r;
 sea+=vec3(.26,.17,.10)*smoothstep(.45,.75,gl)*exp(-pow((x.x-VP.x)/(.03+.22*max(-v,0.)*s),2.))*smoothstep(.9,.05,-v)*(.8+.8*uPortalDawn);
 return mix(c,mix(sea,gOut*.45,ow*.6),smoothstep(px+.006,-px-.012,x.y-VP.y));}
// By day the other place has its own clear, pale morning: the same arches, one inside the other, in washed stone under a light that comes from the
// far end. It stands on the horizon out here: below that the real sea carries on, and mirrors it. dE: how bright, dW: leaning to gold towards evening
float dE,dW,gNa=0.;// gNa: how much of the night's film is here
vec3 dayAir(float y,float s){float far=smoothstep(.8,.06,s),v=max(y-VP.y,0.)/max(s,.06);
 vec3 H=mix(mix(vec3(.98,.97,.90),vec3(1.50,1.27,.95),far),mix(vec3(1.10,.76,.52),vec3(1.62,1.16,.68),far),dW),T=mix(mix(vec3(.26,.54,.68),vec3(.50,.76,.86),far),mix(vec3(.34,.38,.58),vec3(.92,.70,.62),far),dW);
 // deeper and cooler overhead near us, and light where the way leads: the same picture as at night, an hour later
 T=mix(T*mix(vec3(.55,.80,.86),vec3(.72,.78,.95),dW),T,far);H*=mix(.86,1.,far);return mix(H,T,1.-exp(-v*3.2));}
vec3 dayFar(vec2 u){vec2 q=abs(u-VP);return mix(vec3(.62,.50,.34),vec3(.74,.44,.22),dW)*(.55*exp(-length(q*vec2(.75,1.5))*7.)+.20*exp(-q.y*16.)*exp(-q.x*1.5));}
// Where one place gives way to the next: never a line, but a broad breath of air that starts under the arch and wanders a little.
// melt(): where the next place is all there is. As an arch reaches the ring itself (s near 1) the change has moved out of sight.
float melt(vec2 q,float s){float r2_=dot(q,q);if(s<.72&&r2_<.46)return .678;float r=sqrt(r2_)+1e-4,g=smoothstep(.84,.95,dot(q,vec2(cos(BR),sin(BR)))/r),nr=smoothstep(.95,.72,s);
 return mix(1.10,mix(.985-.088*max(-q.x/r,0.),.74+.020*(sin(q.y*8.+uTime*.13)+sin(q.x*6.-uTime*.09)),g),nr);}
// and where it begins: behind the stone, or in the break, where nothing hides it, a little further out
float meltOut(float ga,float s){return mix(mix(1.08,1.11,min(ga*3.,1.)),1.19,smoothstep(.72,.95,s));}
// Three sheets of mist lie in there, each further off, lower and closer than the one before. They keep their places while the arches come towards us
// through them: an arch is veiled by the sheets it has not yet passed. gMs: how dense each is here (far, middle, near), gLi: how much of the far light reaches them
vec3 gMs=vec3(0);float gLi=0.;
void mists(vec2 u){float x=u.x-VP.x,y=abs(u.y-VP.y),t=uTime;gLi=exp(-length(vec2(x*.9,y*1.9))*3.);
 float a=textureLod(uN2,vec2(x*.17+t*.0005,y*.5+.17),2.).g,b=textureLod(uN2,vec2(x*.115-t*.0004+.4,y*.80+.61),2.).r,c=textureLod(uN2,vec2(x*.075+t*.0006+.7,y*.62+.33),2.).g;
 gMs=vec3(.62*smoothstep(.070+.30*max(a-.30,0.),.0,y),.74*smoothstep(.42,.60,b)*smoothstep(.01,.06,y)*smoothstep(.27,.13,y),.66*smoothstep(.44,.62,c)*smoothstep(.12,.24,y)*smoothstep(.70,.40,y))*(u.y<VP.y?.22:1.);}
float veiled(float s){vec3 k=gMs*smoothstep(vec3(.24,.52,.95),vec3(.10,.26,.55),vec3(s))*(s>0.?.70:1.);return 1.-(1.-k.x)*(1.-k.y)*(1.-k.z);}
// its sky, or below the horizon its sea, which holds that sky darker, with the far light lying on it in a path
float gSw=0.;// 1 on that sea
vec3 dayGround(vec2 u,float s){float y=u.y-VP.y;if(y>=0.)return dayAir(u.y,s);vec3 c=dayAir(VP.y-y*2.2,s);float d=-y,rp=textureLod(uN2,vec2(u.x*.10/(d+.05),.09/(d+.05)+uTime*.0012),3.2).g-.5;
 return mix(c,c*mix(vec3(.27,.48,.56),vec3(.50,.40,.47),dW)*(1.+rp*1.0*smoothstep(0.,.04,d))+mix(vec3(.62,.50,.32),vec3(.70,.40,.20),dW)*(.7+.8*rp)*exp(-pow((u.x-VP.x)/(.05+3.*d),2.)),gSw*(.70+.30*smoothstep(0.,.03,d)));}
vec3 mistTint(){return mix(mix(vec3(.80,.90,.92),vec3(.98,.62,.58),dW),mix(vec3(1.36,1.20,.94),vec3(1.50,1.02,.62),dW),clamp(gLi*1.5+gMs.x*.35,0.,1.));}
vec3 dayMist(vec3 c){return dE*mix(c,mistTint(),veiled(0.));}
vec3 dayPlace(vec2 u,float px){gSw=smoothstep(px*1.6,-px*1.6,u.y-VP.y);float z=fract(uTime/62.5),so=1.;for(int k=0;k<3;k++){float s=pow(SC,float(k)+1.-z),wl=VP.y-(VP.y-WL)*s;vec2 q=vec2(u.x,max(u.y,2.*wl-u.y));q=(q-VP*(1.-s))/s;
  float rr=length(q),f=max(px*1.2/s,.006),nr=smoothstep(.90,.68,s),ri=1.-.085*nr*max(-q.x/max(rr,.01),0.);float me=melt(q,s);if(rr<me){so=s;continue;}
  vec3 c=dayGround(u,so);if(rr>1.2+f)return dayMist(c);vec3 c1=dayGround(u,s);float an=atan(q.y,q.x+1e-5),ga=loose(an),in_=smoothstep(meltOut(ga,s),me,rr);if(in_>.003)c=mix(c,c1,in_)+(iri(rr*1.5+uTime*.004)-.52)*.16*in_*(1.-in_);float w=mix(1.19,1.13,ga);
  if(rr<w+f){float ring=smoothstep(ri-f,ri+f,rr)*smoothstep(w+f,w-f,rr)*smoothstep(.22+f*3.,.22-f*3.,ga+.07*sin(rr*29.+an)+(an>BR?.9:-.6)*(rr-1.09))*nr*smoothstep(.074,.13,s);
   if(ring>.004){float pu=px/s*RI,jt,mo=0.,cv=0.,nb,ib=sector(an,jt,nb);jt=12.045-jt*ST*GR;if(pu<1.9){carveAt(an*GR);cv=carve(an*GR,rr*RI-GR,pu,mo);}
    float ws=n2(vec2(an*GR,rr*RI*1.6),.012,pu).g,sof=smoothstep(1.+f,1.-f,rr),hb=clamp(uBit[int(ib+.5)].z*1.4-.9,0.,1.);
    // a solid thing in the same sunlight as the ring: a broad face, worn edges that turn to the sky or away from it, a soffit in its own shade
    float b=(rr*2.-1.-w)/(w-1.),le=mix(smoothstep(.35,1.1,abs(b))*sign(b)*.8+(hb-.5)*.2,-1.1,sof);vec2 di=q/rr;vec3 L=normalize(vec3(uSun.xy,abs(uSun.z)*.7+.45));// le: how far the surface leans outward
    vec3 st=(mix(vec3(.47,.385,.285),vec3(.45,.24,.155),dW)*max(L.z+le*dot(di,L.xy),0.)*(1.-.5*sof)+mix(vec3(.070,.098,.122),vec3(.125,.088,.112),dW)*(.85+.4*le*di.y))*(.90+.20*hb)*(.80+.38*smoothstep(.30,.72,ws))*(1.-.50*smoothstep(12.045-max(.3,pu*.8),12.045,jt)*smoothstep(3.,1.,pu))*(1.-.42*cv);
    // the light beyond falls on its inner side, most of all low down, near the water it lies on
    st+=mix(vec3(.30,.23,.14),vec3(.34,.18,.09),dW)*(sof*.9+.35*exp(-max(rr-1.,0.)*30.))*exp(-max(u.y-VP.y,0.)/s*1.3);if(u.y<wl)st=mix(st,c,.55);
    // veiled by the sheets in front of it only: what those behind it add to the sky is taken off again further down
    c=mix(c,mix(st*mix(1.,.86,dW),c1,.01+.16*smoothstep(.70,.06,s)),ring);float v=veiled(s);return dE*mix(c,mistTint(),mix(veiled(0.),v,ring));}}
  return dayMist(c);}
 return dayMist(dayGround(u,so));}
vec3 dayView(vec2 u,float px){return dayPlace(u,px)+dE*dayFar(u);}
vec4 membrane(vec2 p,float ndv,float px){vec2 u=p/RI;float r=length(u);if(r>1.05)return vec4(0);px/=RI;float gap=loose(atan(u.y,u.x+1e-5));float t=uTime,dk=clamp(uNight+uEcl*.65,0.,1.);
 float wk=smoothstep(0.,.75,dk),al=smoothstep(mix(1.02,1.035,gap),mix(.975,.84,gap),r)*.97*smoothstep(1.,.88,wk);if(al>.004||wk>0.)mists(u);vec4 day=vec4(0);
 if(al>.004){dW=smoothstep(-.2,-.8,uSun.z)*smoothstep(.50,.06,uSun.y);float dn=smoothstep(.45,.10,uSun.y)*(1.-dW);al*=1.-mix(.10,.30,dn)*(1.-wk)*exp(-max(u.y-VP.y,0.)*mix(26.,17.,dn))*step(VP.y,u.y);// the haze of this sea lies in front of its foot
  dE=(.70*(1.+.75*dW)-.10*dn)*dot(uHor+uAmb,vec3(.3,.5,.2));day=vec4(dayView(u,px)*al,al);gNa=al;}
 if(dk<.004&&r<.86)return day;
 // thin clear film gathered along the inner rim; by day this is all there is
 float rimf=.6*smoothstep(.90,.98,r)*smoothstep(1.015,.98,r)*(1.-.8*gap);
 vec3 g=textureLod(uN3,vec3(u*.17,t*.0016),0.).xyz,g2=textureLod(uN3,vec3(u*.46+g.yz*.12,t*.0027+.4),0.).xyz;float th=g.x*1.1+g2.x*.45;
 vec3 film=max(iri(th*.5+r*.5+.1),0.);film=mix(film,vec3(dot(film,vec3(.3,.5,.2))),.5);film*=rimf*(dot(uAmb+uZen,vec3(.2,.4,.2))*.22*(1.-dk)+.010*dk)*(1.+.35*uPulse);
 float edge=smoothstep(1.015,.965-.04*gap,r+th*.05*gap+gap*.03);
 if(dk<.004)return vec4(day.rgb+film,max(day.a,rimf*.05));
 vec2 x=u+(g.yz*.030+g2.yz*.012)*(.35+.7*uDream)*smoothstep(.05,.9,length(u-VP));x=VP+(x-VP)*(1.+.045*(.5-uBreath));
 float z=t/62.5,n=floor(z);z-=n;
 vec3 c=vec3(0);float bare=0.,nn=n,ss=1.;bool due=true;// a place is only painted once we know the next arch does not cover it
 // ri: inner edge of the stone; we stand off its axis, so the thickness of the left side shows. nr: 0 as an arch reaches the ring
 // itself, where it hands over to the next one: everything of it that shows must be gone by then, or the picture jumps every 62.5 s
 int K=uFlip<0.?3:4;for(int k=0;k<K;k++){float s=pow(SC,float(k)+1.-z),wl=VP.y-(VP.y-WL)*s;vec2 q=x;float m=1.;
  if(q.y<wl){float dy=wl-q.y;q.y=wl+dy;q.x+=(texture(uN2,vec2(q.x*.8,dy*3./s-t*.004)).r-.5)*.5*min(dy,s*.4);m=.34*exp(-dy/s*2.6);}
  q=(q-VP*(1.-s))/s;float rr=length(q);if(rr>1.4)break;float f=max(px*1.2/s,.005),an,ga,w,nr=smoothstep(.90,.68,s),ri=1.-.085*nr*max(-q.x/max(rr,.01),0.),en=k<K-1?1.:smoothstep(0.,.45,z);float me=melt(q,s);if(rr<me&&m>=1.){if(en<1.){c=mix(place(nn,x,px,ss),place(n+float(k)+1.,x,px,s),en);due=false;continue;}nn=n+float(k)+1.;ss=s;due=true;continue;}
  if(due){c=place(nn,x,px,ss);due=false;}an=atan(q.y,q.x+1e-5);ga=loose(an);{float in_=en*smoothstep(meltOut(ga,s),me,rr);if(in_>.003)c=mix(c,place(n+float(k)+1.,x,px,s),in_*m)*(1.+(iri(rr*1.5+uTime*.004)-.52)*.4*in_*(1.-in_)*m);}w=mix(1.19,1.13,ga);
  float ring=smoothstep(ri-f,ri+f,rr)*smoothstep(w+f,w-f,rr)*smoothstep(.22+f*3.,.22-f*3.,ga+.07*sin(rr*29.+an)+.035*sin(rr*71.+2.)+(an>BR?.9:-.6)*(rr-1.09))*nr*en,sof=smoothstep(1.+f,1.-f,rr);
  if(ring*m>.004){vec3 T,H,T1,H1;hour(n+float(k),T,H);hour(n+float(k)+1.,T1,H1);
   // the same carved ring, further off: blocks, moons and channels, its inner face lit by the place beyond, sinking into that place's haze
   float mo=0.,cv=0.,pu=px/s*RI,jt,nb,ib=sector(an,jt,nb);jt=12.045-jt*ST*GR;if(k<2){carveAt(an*GR);cv=carve(an*GR,rr*RI-GR,pu,mo);}
   float tn=.75+.5*h1(ib+3.)*smoothstep(3.,.8,pu);
   vec3 st=(T*.8+H*.09+vec3(.008))*tn*(1.-.55*smoothstep(12.045-max(.25,pu*.8),12.045,jt)*smoothstep(3.,1.,pu));
   st+=(H1*.16+vec3(.030,.018,.010))*exp(-max(rr-1.,0.)*42.);st*=1.-.35*max(cv-mo,0.);st+=mix(H1,vec3(.16,.42,.39),.6)*(cv*cv*.10+mo*.13);
   st=mix(st,vec3(dot(st,vec3(.3,.5,.2)))*vec3(1.12,1.,.90),.55)*.36;st+=sof*(H1*.07+vec3(.020,.012,.007))*(.4+.6*smoothstep(ri-.01,1.,rr))*tn;
   // close to us it is the ring's own weathered stone in our own light; further off it takes the light of its place
   float ws=n2(vec2(an*GR,rr*RI*1.6),.012,pu).g*.65+n2(vec2(an*GR,rr*RI),.035,pu).r*.35;
   st=mix(st,vec3(.135,.120,.112)*(uAmb*.75+uHor*.20+uShine*2.)*(.55+.9*sof*smoothstep(1.,ri,rr))*tn*(1.-.4*max(cv-mo,0.))+vec3(.05,.20,.18)*mo*.18,.85*smoothstep(.40,.95,s));st*=.62+.72*smoothstep(.30,.72,ws);st*=1.+.55*smoothstep(1.2/RI+f,0.,abs(rr-w+.5/RI))*(1.-ga);
   c=mix(c,mix(st,mix(H,c,.5)*.80,clamp(.02+.34*smoothstep(.55,.06,s)+.6*veiled(s),0.,1.)),ring*.99*m);bare=max(bare,ring*m*(1.-veiled(s)));}}
 if(due)c=place(nn,x,px,ss);
 // the sheets of mist, lit from the far end; the nearer arches stand in front of them
 {vec3 T,H,T1,H1;hour(n+1.,T,H);hour(n+2.,T1,H1);H=mix(H,H1,z*z*(3.-2.*z));c=mix(c,H*mix(.42,1.05,clamp(gLi*1.4,0.,1.))+vec3(.16,.10,.055)*gLi*gLi,veiled(0.)*.80*(1.-bare)*smoothstep(-.005,.003,x.y-VP.y));}
 // the far light hangs in the haze in front of every arch, so they stand in one air
 {float gd=length((x-VP)*vec2(.62,1.35));vec3 T,H;hour(n+2.,T,H);c+=(H*.10+vec3(.050,.030,.016)*(1.+1.6*uPortalDawn))*.62*(exp(-gd*4.4)+.30*exp(-max(x.y-VP.y,0.)*14.)*exp(-gd*1.4));}
 // the marbling of the film itself, broad and faint, away from the light
 float mar=.5+.5*sin(th*9.-t*.045);c*=1.+(mar-.5)*(.18+.30*uDream)*smoothstep(.15,.8,length(u-VP));
 // opaque enough in the dark that no star shows through
 float a=edge*wk*.985;gNa=max(gNa,a);
 return vec4(c*a*(.94+.12*uBreath+.28*uPulse)*1.15+film+day.rgb*(1.-a),max(a+day.a*(1.-a),rimf*.05));}
// What holds the loose stones: a breath of lit dust that still follows the arc they broke from, drawn thin, drifting along it, and ending in the broken faces.
vec3 glowTint();
vec4 dust(vec2 p){float r=length(p),x=r-GR;if(abs(x)>15.||dot(p,vec2(cos(BR),sin(BR)))<r*.86)return vec4(0);float a=atan(p.y,p.x+1e-5)-BR+6.2831853*step(p.y,0.)*step(p.x,0.),g=smoothstep(.50,.30,abs(a))*(1.-gW);if(g<=0.)return vec4(0);
 float n=textureLod(uN2,vec2(a*.55-uTime*.0011,x*.010+.3),2.5).r,m=textureLod(uN2,vec2(a*1.9-uTime*.0021,x*.05+.7),2.).g;x+=(n-.5)*7.;
 float d=(exp(-x*x/5.)*.30+exp(-x*x/46.)*.24)*(.55+.8*smoothstep(.35,.70,m))*g*(1.-.62*uEcl),dk=clamp(uNight+uEcl*.65,0.,1.);
 vec3 c=mix((uHor*.55+uSunCol*uSunVis*.05)*(1.-uEcl),glowTint()*.26+vec3(.008,.038,.040),dk);return vec4(c*d,d*(.45-.39*dk));}
vec3 glowTint(){vec3 T,H;hour(floor(uTime/62.5)+1.,T,H);float f=fract(uTime/62.5);vec3 T2,H2;hour(floor(uTime/62.5)+2.,T2,H2);return mix(mix(H,H2,f*f*(3.-2.*f)),vec3(.42,.27,.17),.55);}
float gSh=-1.,gAo=1.;// sun shadow and occlusion, traced once per pixel and shared by its sub-samples
float gT=0.,gNr=-1.;// where the march begins; where it first came close to the stone (-1: never)
// One ray against the stone: premultiplied colour, and the distance it was found at. sc: footprint of the ray in pixels.
uniform vec3 uR,uU;
#if PASS!=1
// How much of the ray's footprint the stone fills, and how far off (t). Past 1: how far the last step went in and was taken back.
float march(vec3 p0,vec3 r,float t0,float e,float sc,out float t){bool lo=uFlip<0.;float cov=0.,mc=1e9,tc=t0;int N=lo?24:56;
 gPx=uPx*t0*sc;t=tc=gT;gHo=-1.;aimAt(p0+r*t,p0,r);
 for(int i=0;i<N;i++){float d=mapN(p0,r,t),c=d/(uPx*t*sc);if(gNr<0.&&d<max(.5,1.7*uPx*t))gNr=t;if(c<mc){mc=c;tc=t;}if(c<.09){cov=1.-min(d,0.)*.8;t+=1.-cov;break;}
  t+=lo?d*.95:max(d*.95,.12*float(i-5));if(t>e)break;}// rays that skim an edge crept along it for dozens of steps: after the fifth the stride grows
 if(cov<.5){cov=smoothstep(1.75,.05,mc);t=tc;}return cov;}
#endif
#if PASS!=3
// The stone at distance t along a ray, premultiplied by its coverage.
vec4 shade(vec3 ro,mat3 M,vec3 p0,vec3 r,float t0,float sc,float t,float cov){bool lo=uFlip<0.;int Z=min(int(uTime),0);// Z is always 0, but the compiler cannot know, and keeps loops that start there as loops: a shorter program is a quicker one
 gPx=uPx*t0*sc;gHo=-1.;float tq=t+max(cov-1.,0.);cov=min(cov,1.);aimAt(p0+r*tq,p0,r);mapN(p0,r,tq);vec3 lq=gQ;float id=gI,L=gL,bk=mF;
 vec3 rd=M*r,p=p0+r*t,wp=M*p+uGate;float px=uPx*t;gPx=px*(lo?2.:1.);float eps=max(.18,px*1.05);
  gH=id;float nA=n3(p,.0085,.1),nB=n3(p,.031,gPx);float wr=id<50.&&id>-.5?mix(.42,1.,smoothstep(.12,.55,h1(id+31.)+nB*.5)):1.;gLf=mix(.50,1.,smoothstep(.30,.02,nA+.35*nB))*wr;// how much of the carving the weather has left here
  splitAt(lq,id);float arc=id<50.&&id>-.5?lq.y+arcOf(id):0.;carveAt(arc);
  vec4 nf=normalAt(p,eps);vec3 n=nf.xyz;float fl=nf.w;
  gSunL=sunAt(wp.y/112.);gMat=1.;
  if(gSh<0.){gAo=.8;if(!lo){gAo=.25;for(int i=Z;i<2;i++){float h=i==0?2.5:8.;gAo+=(i==0?.3:.45)*map(p+n*h)/h;}gAo=clamp(gAo,.12,1.);}
  vec3 Ls=transpose(M)*uSun;float sh=1.;if(gSunL.r>.03&&!lo&&dot(n,Ls)>-.12){float s=2.;for(int i=0;i<8;i++){float d=map(p+Ls*s);sh=min(sh,d*5.5/s);s+=clamp(d,2.4,24.);if(sh<.01||s>150.)break;}sh=.16+.84*smoothstep(0.,1.,sh);}gSh=sh;}float ao=gAo,sh=gSh;
  vec3 Nw=M*n;vec3 fq=lq+id*13.7;
  // stone: dark basalt, paler where weather has bleached the skin, bedding planes, hairline fractures, drip stains
  float w1=n3(fq,.011,gPx),w2=n3(fq,.06,gPx),bed=n3(vec3(fq.x*.7+fq.y*.25,fq.y*.35,fq.z*.5),.045,gPx);vec2 fc=abs(n.z)>.6?fq.yx:fq.yz;
  float crk=n2(fc,.0085,gPx).b;crk=smoothstep(.80,.93,crk)*smoothstep(1.6,.5,gPx);
  float drip=n2(vec2(p.x+p.z*.7,p.y*.07),.012,gPx).g;
  vec3 al=mix(vec3(.112,.108,.107),vec3(.186,.175,.162),smoothstep(-.40,.46,w1+w2*.35+bed*.30));
  al*=mix(vec3(.70,.74,.77),vec3(1.07,1.05,1.02),smoothstep(.33,.60,drip));al*=1.-.30*crk;
  // bleached and stained in patches wider than a block, and joints that are open here and nearly closed there
  {float ws=nA-.5*nB;al*=mix(1.,mix(.88,1.13,smoothstep(-.22,.28,ws)),1.-.7*L);al*=mix(vec3(.94,1.,1.06),vec3(1.07,.99,.90),smoothstep(-.16,.20,ws*.6-w1+bed*.4));
   if(id<50.&&id>-.5)al*=uBit[int(id+.5)].z*mix(vec3(1.10,.99,.86),vec3(.88,.98,1.06),h1(id+61.))*mix(.62,1.12,h1(id+87.));float jn=id<50.&&id>-.5?uBlk[int(id+.5)*3+1].w+.2-abs(lq.y):9.;if(id<50.&&id>-.5)al*=1.-.75*smoothstep(.35+2.2*max(w2+.15,0.),.1,jn);}al=mix(al,al*vec3(.55,.85,.80),smoothstep(.1,.4,w2)*.5);
  // mineral: thin beds that dip their own way in every block, and salt-and-pepper grain when close
  if(id<50.){float dip=h1(id+5.)-.5,by=lq.x*(1.-abs(dip))+lq.y*dip*1.4+lq.z*.35;by+=w1*5.+w2*1.2;al*=(1.+.10*(sin(by*2.1)*.6+sin(by*.83+id)*.7)*smoothstep(1.1,.4,gPx));}
  if(gPx<.13)al*=1.+1.1*n3(fq,.21,gPx)+.7*n3(fq,.42,gPx);al=mix(al,al*vec3(.80,.86,.96),bk*.7);
  // pitted all over, evenly and finely, like any stone the salt has worked on
  al*=1.+.85*(n2(fc,.017,gPx).a-.5)*(1.-.5*float(lo));
  // the cut: mz how deep, flr how much of its floor this ray sees past the edge of the cut, hal how close the nearest cut is
  float mz=0.,mo=0.,flr=0.,hal=0.,gd=0.;if(id<50.&&id>-.5){float f=smoothstep(4.6,5.4,abs(lq.z))*(1.-bk);if(f>0.){f*=mix(.45,1.,gLf/wr);float aa=arc,ig=1./max(length(p.xy),1.),m2;
   mz=carve(aa,lq.x,gPx,mo)*f;mo*=f;hal=exp(-max(gCd,0.)*1.1)*f;
   vec2 par=vec2(r.y*p.x-r.x*p.y,r.x*p.x+r.y*p.y)*ig/max(abs(r.z),.35)*.85;flr=lo?mz:carve(aa+par.x,lq.x+par.y,gPx,m2)*f;
   // the lip throws a soft shadow across the floor, away from the sun, or from the bright sky overhead when there is none
   if(!lo){vec2 u2=vec2(-p.y,p.x)*ig,u1=p.xy*ig;vec3 l3=transpose(M)*uSun;vec2 s2=mix(vec2(0.,.8),l3.xy/max(abs(l3.z),.5),step(.05,l3.z*sign(lq.z))*step(.02,gSunL.r));s2*=1.15/max(length(s2),1.);float m3;al*=1.-.66*mz*(1.-carve(aa+dot(s2,u2),lq.x+dot(s2,u1),gPx*1.5,m3));}
   if(gKd==2.){al=mix(al,vec3(.105,.125,.075),.75*mo);mz*=1.-.6*mo;mo*=.12;}if(gKd==3.){float g=mo*smoothstep(-.10,.20,w2*.8+w1*.5+n3(fq,.035,gPx)*.6+.05);al=mix(al,vec3(.265,.185,.095),g*.9);mz*=1.-.72*g;gd=g;}}al*=1.-.65*split(lq);}al*=1.-.70*mz*wr;
  // tide line and the living crust above it
  float y=wp.y+w2*5.+w1*4.,wet=smoothstep(17.,9.,y);al*=mix(vec3(1.),vec3(.20,.25,.27),wet);{float sl=(y-20.)/2.4;al=mix(al,vec3(.29,.285,.27),.55*exp(-sl*sl)*smoothstep(-.25,.2,w2+.3*w1));}
  float moss=0.;if(y<17.){moss=smoothstep(17.,5.,y)*smoothstep(-.02,.30,n3(fq+5.,.05,gPx)+n3(fq,.16,gPx)*.5+.12*n.y);al=mix(al,vec3(.045,.085,.060),moss*.75);}
  // lichen where the damp stays: in the cuts, in the joints and in hollows out of the sun
  if(!lo){float li=smoothstep(.02,.26,n3(fq+9.,.045,gPx)+.5*w2+.22*mz-.10)*smoothstep(.95,.55,gAo+.25*(1.-mz));al=mix(al,mix(vec3(.085,.105,.060),vec3(.150,.118,.060),step(.6,h1(id+19.))),.55*li*(1.-mo));}
  vec3 c=stoneLight(al,Nw,fl,rd,ao,sh,wet);
  float dk=clamp(uNight+uEcl*.6,0.,1.);
  // With the sun low behind the ring we see its shaded side: the sky opposite lights it, coolest from above, and the sun runs along the edges that turn to it
  float lw=max(smoothstep(.36,.06,uSun.y)*smoothstep(.1,-.5,uSun.z)*(1.-uNight),uEcl*.75)*(lo?.45:1.);
  if(lw>.01){float nv=max(dot(Nw,-rd),0.),e2=1.-nv;vec3 sf=uAnti*1.25+uZen*1.1+vec3(.06,.08,.13);c+=al*mix(sf,vec3(dot(sf,vec3(.3,.5,.2)))*vec3(.94,1.,1.14),.55)*lw*(1.-.55*uEcl)*(.45+.75*Nw.y*Nw.y*step(0.,Nw.y)+.45*nv)*ao;
   c+=(uSunCol*.20*smoothstep(-.10,.03,uSun.y)+uHor*.34+uGlow*.16*uEcl)*lw*e2*(.12+.62*fl)*(1.-.5*uEcl)*smoothstep(-.25,.75,dot(Nw,normalize(uSun+vec3(0.,.25,0.))))*(.35+.65*ao);}
  // the curtains overhead lie softly on whatever faces the sky, and gather along the worn upper edges
  if(uNight>.01){float up=smoothstep(-.25,1.,Nw.y);c+=pano(normalize(vec3(Nw.x*.7,.55+.35*max(Nw.y,0.),Nw.z*.7)),5.5)*vec3(.55,1.,.80)*uNight*uAur*(al*(.12+5.5*up*up)+.10*up*up*(1.-fl))*ao*AURK;}
  // the portal lights the inside of the ring
  vec3 toC=normalize(vec3(-p.xy,-p.z*.6)+vec3(0.,20.,0.)+1e-4);vec3 pc=glowTint();float nearC=smoothstep(135.,70.,length(p.xy));
  pc=mix(pc,vec3(.72,.44,.30),uPortalDawn);c+=al*pc*max(dot(n,toC)*.85+.15,0.)*ao*nearC*(.12+.65*dk)*(.85+.15*uBreath+.3*uPulse);
  // and its far, bright end lies along the water: warm light on whatever stone stands nearest the sea
  vec3 tf=vec3(VP.x*RI*.4,7.,0.)-p;float tl=length(tf);c+=al*vec3(1.,.60,.34)*dk*max(dot(n,tf/tl)*.8+.2,0.)*ao*exp(-max(wp.y,0.)/26.)*nearC*(.85+.15*uBreath+.3*uPulse)*.8;
  // light travelling through the carved channels
  float ga=atan(p.y,p.x),run=pow(.5+.5*cos(ga*2.-uTime*.10),5.)*.8+pow(.5+.5*cos(ga*3.+uTime*.061+2.),9.)*.5;
  vec3 lc=mix(vec3(.10,.72,.66),max(iri(ga*.16+.15),0.),.45);
  float seam=exp(-pow(lq.z/1.6,2.))*step(lq.x,-6.)*step(id,50.);
  // it lies at the bottom of the cut: the floor carries it, the near wall is a little darker, and the stone at the lip catches a breath of it.
  // The channels go nearly dark between two waves, the moons never do.
  float lit=((mz-mo*.8)*.46+mo*.44)*(.70+.30*flr)+.030*hal*(1.-mz)+seam*.10;
  c+=mix(lc,vec3(.80,.50,.24),max(max(.62*gW,.85*gd),.8*lw*(1.-uEcl)))*lit*(run*(1.-.4*gW)+.05+.17*mo+1.1*gW)*(1.+.35*uPulse)*(.03+.62*max(dk,.04*lw))*(1.-.5*L);
  c+=mix(vec3(.03,.42,.40),vec3(.16,.70,.38),w2+.5)*moss*(.008+.075*dk)*(.7+.3*sin(uTime*.21+p.x*.05+w1*6.)+uBass*.4);
  c*=mix(vec3(1.),vec3(1.9,1.5,1.12)*MIRROR_RING_LIGHT,gW);c=shore(c,wp,rd,t);c=airOver(c,wp,ro,rd,7000.);return vec4(c,1.)*cov;}
#endif

#if PASS==2
uniform highp sampler2D uMark;uniform sampler2D uPic;uniform highp sampler2D uNear;uniform vec2 uAt;
#elif PASS==1
uniform highp sampler2D uHit;
#endif
#if PASS!=3
// The membrane and the dust, where the ray crosses the plane of the ring.
vec4 film(vec3 rd,vec3 p0,vec3 r,float tm){if(tm<=0.)return vec4(0);vec3 pm=p0+r*tm;if(uNight+uEcl>0.)gOut=pano(normalize(vec3(rd.x,max(rd.y,.012),rd.z)),2.5);
 vec4 mb=vec4(0),du=dust(pm.xy);if(pm.y>-40.)mb=membrane(pm.xy,abs(r.z),uPx*tm*(uFlip<0.?2.:1.));return mb*(1.-du.a)+du;}
#endif
void main(){
#if PASS==2
 vec4 mk=texelFetch(uMark,ivec2(gl_FragCoord.xy-uAt),0);if(mk.r<2.)discard;gSh=mk.b;gAo=mk.a;// what gateA knew: 2 + weight, weighted distance, shadow, occlusion
 {vec2 q=gl_FragCoord.xy/uRes*2.-1.;vDir=uF+uR*q.x*uTan.x+uU*q.y*uTan.y;}
#endif
 vec3 rd=normalize(vDir),ro=uCam;rd.y*=uFlip;ro.y*=uFlip;float cy=cos(uGateYaw),sy=sin(uGateYaw);mat3 M=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy),W=transpose(M);
 vec3 r=W*rd,p0=W*(ro-uGate);bool lo=uFlip<0.;
#if PASS==0||PASS==4
 gW=lo?smoothstep(0.,1.,uWhole):0.;
#endif
 VP.y=clamp((uCam.y-uGate.y)/RI,.03,.09);
 // bounds: a slab around the ring plane, a cylinder, and the waterline
 float rz=abs(r.z)<1e-4?1e-4:r.z,ta=(-13.5-p0.z)/rz,tb=(13.5-p0.z)/rz,t0=max(min(ta,tb),0.),e=max(ta,tb);
 float A=dot(r.xy,r.xy)+1e-8,B=dot(p0.xy,r.xy),C=dot(p0.xy,p0.xy)-120.*120.,q=B*B-A*C;if(q<0.)discard;q=sqrt(q);t0=max(t0,(-B-q)/A);e=min(e,(-B+q)/A);
 if(ro.y<0.){if(rd.y<=1e-5)discard;t0=max(t0,(-1.-ro.y)/rd.y);}else if(rd.y<-1e-5)e=min(e,(-2.-ro.y)/rd.y);
 if(e<=t0)discard;
 float tm=-p0.z/rz;
#if PASS==1
 vec4 hit=texelFetch(uHit,ivec2(gl_FragCoord.xy),0);bool go=hit.y>0.||hit.w>0.;float z=FARZ;o=vec4(0);
 vec4 mb=hit.y<1.||hit.w<1.?film(rd,p0,r,tm):vec4(0);// not where the stone hides it
#elif PASS!=3&&PASS!=4
 vec4 mb=film(rd,p0,r,tm);
#endif
#if PASS!=1
 // the open middle and the sky outside: does the ray's path through the slab stay clear of the annulus the stone lives in?
 // Away from the three loose stones the ring keeps to a closer box than the bounds above, which leave them room to drift.
 vec2 pc=p0.xy+r.xy*tm;float t1=t0,e1=e,R0=79.,R1=109.,mg=1.9*(lo?2.:.6)*uPx*max(tm,t0)+.05;if(abs(atan(pc.y,pc.x)-BR)>.75){R0=82.5-mg;R1=101.5+mg;
  float u=(7.65+mg)/abs(rz);t1=max(t0,tm-u);e1=min(e,tm+u);q=B*B-A*(dot(p0.xy,p0.xy)-R1*R1);if(q<0.)e1=-1.;else{q=sqrt(q);t1=max(t1,(-B-q)/A);e1=min(e1,(-B+q)/A);}}
 vec2 pa=p0.xy+r.xy*t1,pb=p0.xy+r.xy*e1,ab=pb-pa;float far2=max(dot(pa,pa),dot(pb,pb)),h=clamp(-dot(pa,ab)/max(dot(ab,ab),1e-6),0.,1.);pa+=ab*h;

#if PASS!=3
 float z=FARZ;o=vec4(0);
#endif
 // Most of that room is open sky: go in only if the ray comes near the ring's own cross-section or one of the loose stones' boxes. mg: what
 // coverage can still see from outside.
 if(R0==79.&&e1>t1){float u=(7.65+mg)/abs(rz),ta=max(t0,tm-u),tb=min(e,tm+u);vec2 a=p0.xy+r.xy*ta,b=p0.xy+r.xy*tb,ab=b-a;float A1=atan(a.y,a.x)-BR,A2=atan(b.y,b.x)-BR,h=clamp(-dot(a,ab)/max(dot(ab,ab),1e-6),0.,1.),f=max(dot(a,a),dot(b,b));a+=ab*h;
  float q0=82.5-mg,q1=101.5+mg;bool near=(gW>0.||max(abs(A1),abs(A2))>.38-mg*.011)&&f>q0*q0&&dot(a,a)<q1*q1;
  for(int k=0;k<3&&!near;k++){vec4 B=uBlk[k*3+21],a=uFree[k*3],b=uFree[k*3+1],c=uFree[k*3+2];vec3 q=vec3(B.x*p0.x+B.y*p0.y-GR,-B.y*p0.x+B.x*p0.y,p0.z)-vec3(a.w,b.w,c.w),d=vec3(B.x*r.x+B.y*r.y,-B.y*r.x+B.x*r.y,r.z);
   q=vec3(dot(a.xyz,q),dot(b.xyz,q),dot(c.xyz,q));d=vec3(dot(a.xyz,d),dot(b.xyz,d),dot(c.xyz,d));d=1./(sign(d+1e-9)*max(abs(d),vec3(1e-5)));
   vec3 bb=vec3(10.4,gW>0.?13.:k==0?11.2:k==1?7.2:9.,7.7)+mg,m=-q*d,n=bb*abs(d),u=m-n,v=m+n;near=max(u.x,max(u.y,u.z))<min(v.x,min(v.y,v.z));}
  if(!near)e1=-1.;}
 bool go=e1>t1&&far2>R0*R0&&dot(pa,pa)<R1*R1;
#endif
#if PASS==3
 // the march of gateA's two rays, by itself: where each one lands and how much of its footprint the stone fills
 if(!go)discard;gT=t1;vec3 g=(uR*.125-uU*.375)*uPx;vec2 a=vec2(0),b=vec2(0);float near1=-1.;
 for(int i=min(int(uTime),0);i<2;i++){if(i==1){b=a;a=vec2(0);if(gNr<=0.)break;near1=gNr;gT=max(t1,gNr-.3);}a.y=march(p0,normalize(r+(i==0?1.:-1.)*(W*g)),t0,e1,.6,a.x);}
 if(max(a.y,b.y)<=0.)discard;oNear=near1;o=vec4(b,a);
}
#else
#if PASS==4
 {if(go){float t=0.,sc=2.-1.2*uHush.y*smoothstep(-1400.,-100.,uHush.x),cv;gT=t1;gNr=-1.;cv=march(p0,r,t0,e1,sc,t);if(cv>0.){o=shade(ro,M,p0,r,t0,sc,t,cv);if(o.a>.45)z=zAt(ro+rd*t);}}
  if(o.a<1.)o+=film(rd,p0,r,tm)*(1.-o.a);if(o.a<.002)discard;gl_FragDepth=z;}
}
#else
 if(go){
#if PASS!=1
  gT=t1;
#endif
  int NS=lo?1:uEco>.5?2:4;float sc=lo?2.-1.2*uHush.y*smoothstep(-1400.,-100.,uHush.x):.6,zs=0.,w=0.,ns=0.;vec4 o1=vec4(0);int i=0;
#if PASS==2
  gNr=texelFetch(uNear,ivec2(gl_FragCoord.xy-uAt),0).r;i=2;ns=2.;w=mk.r-2.;zs=mk.g;o=texelFetch(uPic,ivec2(gl_FragCoord.xy-uAt),0);
#endif
  float n0=ns;
#if PASS!=2
  gNr=-1.;
#endif
  for(;i<NS;i++){vec2 j=lo?vec2(0):vec2(i==0?.125:i==1?-.125:i==2?.375:-.375,i==0?-.375:i==1?.375:i==2?.125:-.125);
   vec3 g=uR*j.x+uU*j.y;g.y*=uFlip;float t=0.;vec4 st=vec4(0);
   // the next ray runs a fraction of a pixel beside this one: it can start where this one first came near the stone, and need not start at all if it never did
   vec3 rj=normalize(r+W*g*uPx);
#if PASS==1
   float cv=i==0?hit.y:hit.w;t=i==0?hit.x:hit.z;if(cv>0.)st=shade(ro,M,p0,rj,t0,sc,t,cv);
#else
   float cv=0.;
   if(ns==n0||gNr>0.){gT=gNr>0.?max(t1,gNr-.3):t1;cv=march(p0,rj,t0,e1,sc,t);}
   {if(cv>0.)st=shade(ro,M,p0,rj,t0,sc,t,cv);}
#endif

   vec4 k=st+mb*(1.-st.a);// the film hangs on the far side of the stone, so every edge of the ring stays clear
   o+=k;ns+=1.;if(st.a>.01){zs+=t*st.a;w+=st.a;}
   // two samples that agree are enough: only edges and carving pay for four
   if(i==0)o1=k;else if(i==1){vec4 d=abs(k-o1);if(max(d.x,max(d.y,d.z))<(st.a>.99?.6:.12)*(o1.x+o1.y+o1.z)/3.+.002&&d.a<.01&&(st.a>.99||w<.01))break;
#if PASS==1
    oz=vec4(2.+w,zs,gSh,gAo);return;// these two do not agree: gateB goes on from here
#endif
   }}
  o/=max(ns,1.);if(w>.45*ns)z=zAt(ro+rd*(zs/max(w,1e-3)));}
 else o=mb;
 // below eye level the dark membrane hides the real sea behind it, so it has to hold depth there (and one row above:
 // the sea is multisampled, and its horizon would otherwise show through as a thin dash)
 if(z==FARZ&&!lo&&gNa>mix(.30,.85,clamp(1.-(ro.y+rd.y*tm)/ro.y,0.,1.))+.06*sin((p0.x+r.x*tm)*.13+1.7*sin((p0.x+r.x*tm)*.05))&&rd.y<max(.004,uPx*1.5))z=zAt(ro+rd*tm);// from the horizon down, along a slightly wavy line, so it never comes at once
 if(o.a<.002)discard;
#if PASS==1
 oz=vec4(z);
#else
 gl_FragDepth=z;
#endif
}
#endif
#endif
`;
SH.gate = GATE_SRC(0); SH.gateR = GATE_SRC(4); SH.gateM = GATE_SRC(3); SH.gateA = GATE_SRC(1); SH.gateB = GATE_SRC(2);
// one point for each 2x2 pixels that has something left to do; the others are thrown away here
SH.gateBV = `uniform highp sampler2D uMark;uniform vec2 uAt,uRes;uniform int uRow;
void main(){ivec2 p=ivec2(gl_VertexID%uRow,gl_VertexID/uRow)*2;bool on=texelFetch(uMark,p,0).r>=2.||texelFetch(uMark,p+ivec2(1,0),0).r>=2.||texelFetch(uMark,p+ivec2(0,1),0).r>=2.||texelFetch(uMark,p+1,0).r>=2.;
 gl_PointSize=2.;gl_Position=on?vec4((uAt+vec2(p)+1.)/uRes*2.-1.,0.,1.):vec4(2.,2.,2.,1.);}`;
SH.gateC = `out vec4 o;uniform highp sampler2D uMark;uniform sampler2D uPic;uniform vec2 uAt;
void main(){ivec2 p=ivec2(gl_FragCoord.xy-uAt);float z=texelFetch(uMark,p,0).r;if(z<0.||z>=2.)discard;o=texelFetch(uPic,p,0);gl_FragDepth=z;}`;

// The gate's blocks. Their dice are thrown on the graphics card by the shader's own h1, once, so they fall exactly as they would in every pixel.
const GATE = {
  // first joint of each block, moved by this many sectors: always 1/6 off a whole one (between two moons), and none beside the break
  shift: { 1: 1 / 6, 2: -1 / 6, 3: 1 / 6, 4: 1 / 6, 5: -1 / 6, 6: -.5, 11: 1 / 6 },
  // bite (place, size), paleness, how far it has sunk
  bits: { 0: [0, 0, .94, 0], 1: [1, 7.5, .82, 0], 2: [6, 9.5, 1.06, 0], 3: [0, 0, .86, .9], 4: [0, 0, 1.24, 0], 5: [2, 7.5, .92, 0], 6: [-11, 7, 1.07, 0], 7: [0, 0, 1.07, 0], 8: [0, 0, 1.03, 0], 9: [0, 0, 1, 0], 10: [2, 7.5, .98, 0], 11: [0, 0, .84, .4] },
  bake(gl) {
    const p = GLX.program("blocks", SH.full, `out vec4 o;float h1(float n){return fract(sin(n*91.17+4.1)*4375.85);}
void main(){float i=floor(gl_FragCoord.x),h=h1(i),g=h1(i+40.),A=(i+.5)*(6.2831853/24.);int k=int(gl_FragCoord.y);
 o=k==0?vec4(cos(A),sin(A),h,g):vec4(normalize(k==1?vec3(h-.5+.01,(g-.5)*1.6,h1(i+7.)-.5):vec3(g-.5,.6*sign(h-.5),(h1(i+3.)-.5)*.9)),0.);}`);
    const t = GLX.target(GLX.tex(24, 3, { fmt: gl.RGBA32F, nearest: true })), a = new Float32Array(24 * 3 * 4); GLX.bind(t); GLX.use(p); GLX.tri();
    gl.readPixels(0, 0, 24, 3, gl.RGBA, gl.FLOAT, a); GLX.free(t); gl.deleteProgram(p.p);
    this.blk = new Float32Array(a.length); for (let i = 0; i < 24; i++) for (let k = 0; k < 3; k++) this.blk.set(a.subarray((k * 24 + i) * 4, (k * 24 + i) * 4 + 4), (i * 3 + k) * 4);
    const S = 2 * Math.PI / 24, J = i => i + (this.shift[i % 24] || 0); this.bit = [];
    for (let i = 0; i < 24; i++) { const a = J(i), b = J(i + 1), A = (a + b) / 2 * S; this.blk[i * 12] = Math.cos(A); this.blk[i * 12 + 1] = Math.sin(A); this.blk[i * 12 + 7] = (b - a) * S * 46 - .2; this.blk[i * 12 + 11] = a - i; this.bit.push(...(this.bits[i] || [0, 0, 1, 0])); }
  },
  // Where the three loose stones are now; in the mirror they may be on their way home, one after another.
  env(time, whole) {
    const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, w = sm(0, 1, whole), free = [], home = [];
    for (let i = 7; i < 10; i++) {
      const hw = sm((9 - i) * .2, (9 - i) * .2 + .6, w), hm = 1 - hw, g = this.blk[i * 12 + 3], b = Math.sin(time * (.021 + g * .013) + i * 2.3), t = Math.sin(time * .018 + i * 4);
      const [x, y] = [[.7, -.4], [2.3, .8], [1.0, 1.2]][i - 7], tilt = [[-.035, -.06, -.05], [.12, .10, .10], [-.06, -.08, -.09]][i - 7].map((v, k) => (v + [t * .035, b * .05, t * .06][k]) * hm);
      const off = [(x + b * .8) * hm, (y + t * .4) * hm, t * .6 * hm], M = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; // rows
      [[0, 1], [1, 2], [0, 2]].forEach(([p, q], k) => { const c = Math.cos(tilt[k]), s = Math.sin(tilt[k]), P = M[p], Q = M[q]; M[p] = P.map((v, n) => c * v - s * Q[n]); M[q] = P.map((v, n) => s * v + c * Q[n]); });
      M.forEach((m, k) => free.push(...m, off[k])); home.push(hw);
    }
    return { uBit: this.bit, uBlk: this.blk, uFree: free, uHome: home };
  },
};

// ---- Relics: other works of the same builders, far off in the directions you only find by turning round ----
// body supplies: const float MOT (0 smooth carved stone .. 1 rough and stained), const vec3 HB (half extents, y = height), float map(vec3), float detail(vec3),
// vec3 skin(p,n,al) albedo, vec3 extra(p,n,al,dk,r) added light (r: view ray), vec4 veil(p0,r) translucent layer behind the stone, vec4 mist(p0,r) one in front
const RELIC = (reach, body) => STONE + `uniform vec3 uR,uU;float gPx;` + body + `
float mapN(vec3 p){float d=map(p);return d>6.?d-2.5:d+detail(p);}
vec4 stone(vec3 ro,mat3 M,vec3 p0,vec3 r,float t0,float e,float sc,out float t){bool lo=uFlip<0.;float cov=0.,mc=1e9,tc=t0;int N=MOT<.5?(lo?28:60):(lo?28:52);t=t0;gPx=uPx*t0*sc;
 for(int i=0;i<N;i++){float d=MOT<.5?map(p0+r*t):mapN(p0+r*t),c=d/(uPx*t*sc);if(c<mc){mc=c;tc=t;}if(c<(MOT<.5?.25:.05)){cov=1.;break;}t+=d*(MOT<.5?1.:.8);if(t>e)break;
  if(MOT<.5&&i==N-1&&d<5.)cov=1.;}// a ray still creeping along the smooth body has as good as met it
 if(cov<.5){cov=smoothstep(1.75,.05,mc);t=tc;}if(cov<=0.)return vec4(0);
 vec3 rd=M*r,p=p0+r*t,wp=M*p+uGate;float eps=max(MOT<.5?2.6:.2,uPx*t*.7);vec2 k=vec2(1,-1)*eps;
 vec3 n=k.xyy*mapN(p+k.xyy)+k.yyx*mapN(p+k.yyx)+k.yxy*mapN(p+k.yxy)+k.xxx*mapN(p+k.xxx)+1e-6;float fl=smoothstep(.6,.95,length(n)/(4.*eps*eps));n=normalize(n);
 float ao=lo?.8:MOT<.5?clamp(.3+.3*map(p+n*4.)/4.+.4*map(p+n*14.)/14.,.15,1.):clamp(.3+.3*mapN(p+n*4.)/4.+.4*mapN(p+n*14.)/14.,.15,1.);
 gSunL=MOT<.5?uSunCol*uSunVis:sunAt(wp.y/HB.y);vec3 Ls=transpose(M)*uSun;float sh=1.;if(gSunL.r>.03&&!lo){float s=2.;for(int i=0;i<9;i++){float d=MOT<.5?map(p+Ls*s):mapN(p+Ls*s);sh=min(sh,d*8./s);s+=clamp(d,4.,34.);if(sh<.01||s>220.)break;}sh=clamp(sh,0.,1.);if(MOT<.5)sh=mix(.22,1.,sh);}
 float w1=n3(p,.0045,gPx),w2=n3(p,.024,gPx),bed=0.,drip=.5;if(MOT>.5){bed=n3(p*vec3(.2,1.,.2),.03,gPx);drip=n2(vec2(p.x+p.z*.7,p.y*.07),.007,gPx).g;}
 vec3 al=mix(vec3(.050,.053,.062),vec3(.180,.168,.162),smoothstep(-.55,.60,(w1+w2*.6+bed*.4)*MOT))*mix(1.-.35*MOT,1.+.1*MOT,smoothstep(.35,.6,drip));
 float y=wp.y+w2*6.+w1*4.,wet=smoothstep(10.,3.,y);al*=mix(1.,.36,wet);float moss=MOT<.5?0.:smoothstep(20.,5.,y)*smoothstep(0.,.3,n3(p+5.,.03,gPx)+.12*n.y);al=mix(al,vec3(.045,.085,.060),moss*.7);
 al=skin(p,n,al);gSoft=MOT<.5;gFl=fl;
 vec3 c=stoneLight(al,M*n,fl,rd,ao,sh,wet);float dk=clamp(uNight+uEcl*.6,0.,1.);
 if(gSoft)c=mix(c,dot(c,vec3(.3,.55,.15))*mix(vec3(1.07,.97,1.),vec3(.66,1.,1.22),uNight),mix(0.5,.60,uNight));// pale stone: pearl and rose under a low sun, starlight blue at night
 if(gSoft)c/=1.+.75*dot(c,vec3(.3,.55,.15))*(1.-uNight);// and never burns out at noon
 if(gSoft&&uSun.y>.30){vec3 N=M*n;float hi=smoothstep(.30,.60,uSun.y)*(1.-uNight),cv=lo?.9:smoothstep(.50,1.02,map(p+n*24.)/24.),s=(.08+.92*cv)*smoothstep(-.45,.70,N.y);// under a high sun it stays quiet, and the folds keep a cool shade
  c*=mix(vec3(1.),mix(vec3(.30,.41,.53),vec3(1.),s)/(1.+2.*max(dot(c,vec3(.3,.55,.15))-.12,0.)),hi);}
 c+=mix(vec3(.03,.42,.40),vec3(.16,.70,.38),w2+.5)*moss*(.006+.08*dk)*(.7+.3*sin(uTime*.21+p.x*.05));c+=extra(p,n,al,dk,r);
 c=shore(c,wp,rd,t);c=airOver(c,wp,ro,rd,${reach.toFixed(1)});if(gSoft){float day=(1.-uNight)*(1.-.50*uEcl),y=max(wp.y,0.);c=mix(c,pano(normalize(vec3(rd.x,max(rd.y,.012),rd.z)),3.),day*min(0.74+.16*exp(-uSun.y*uSun.y*60.),.92)*(.42+.58*exp(-y/60.))+uNight*(0.24+.46*exp(-y/48.)));}return vec4(c,1.)*cov;}
void main(){vec3 rd=normalize(vDir),ro=uCam;rd.y*=uFlip;ro.y*=uFlip;float cy=cos(uGateYaw),sy=sin(uGateYaw);mat3 M=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy),W=transpose(M);
 vec3 r=W*rd,p0=W*(ro-uGate),iv=1./(sign(r+1e-9)*max(abs(r),vec3(1e-5)));vec3 a=(vec3(-HB.x,-2.,-HB.z)-p0)*iv,b=(vec3(MOT<.5?394.:HB.x,HB.yz)-p0)*iv,mn=min(a,b),mx=max(a,b);
 float t0=max(max(mn.x,max(mn.y,mn.z)),0.),e=min(mx.x,min(mx.y,mx.z));if(e<=t0)discard;
 bool lo=uFlip<0.;int NS=lo?1:uEco>.5?2:4;float sc=lo?2.:.6,zs=0.,w=0.,ns=0.;vec4 o1=vec4(0);o=vec4(0);
 for(int i=0;i<NS;i++){vec2 j=lo?vec2(0):vec2(i==0?.125:i==1?-.125:i==2?.375:-.375,i==0?-.375:i==1?.375:i==2?.125:-.125);vec3 g=uR*j.x+uU*j.y;g.y*=uFlip;
  float t;vec4 k=stone(ro,M,p0,normalize(r+W*g*uPx),t0,e,sc,t);o+=k;ns+=1.;if(k.a>.01){zs+=t*k.a;w+=k.a;}
  if(i==0)o1=k;else if(i==1){vec4 d=abs(k-o1);if(max(d.x,max(d.y,d.z))<(MOT<.5?.09:.12)*(o1.x+o1.y+o1.z)/3.+.0015&&d.a<.01)break;}}
 o/=max(ns,1.);o+=veil(p0,r)*(1.-o.a);{vec4 f=mist(p0,r);o=f+o*(1.-f.a);}if(o.a<.002)discard;gl_FragDepth=w>.45*ns?zAt(ro+rd*(zs/max(w,1e-3))):FARZ;}`;

// A flight of worn steps on an arcade of tapering piers, sweeping up out of the sea to a slender arch of light with nothing behind it.
// Drawn unrolled: s runs along the flight (0 at the water, 350 at the threshold), z across it. In plan it is one arc of a wide circle that turns
// away from us, it steepens as it climbs and narrows as it goes, so it looks taller and further than it is.
// One bay has fallen and its steps hold their places in the air, like the loose stones of the ring; the mirror remembers it whole too.
SH.stair = RELIC(3800, `const float MOT=1.;const vec3 HB=vec3(192.,250.,37.);uniform float uWhole;
const float stR=460.,stC=-441.7,stT=6.46,stTOP=165.,stDS=350.;// plan radius, its centre, tread, landing height, the threshold's place along the flight
const vec3 stDP=vec3(170.2,165.,-14.3),stDN=vec3(.9290,0.,-.3700),stDZ=vec3(.3700,0.,.9290);// threshold: foot, way through, across
vec3 stU(vec3 p){vec2 a=vec2(p.x,p.z-stC);return vec3(stR*atan(a.x,a.y)+176.,p.y,length(a)-stR);}
float stY(float s){return s*(.34+.00045*s);}
float stW(float s){return 16.5-.0235*clamp(s,0.,336.);}
float stHeal(){return uFlip<0.?smoothstep(0.,1.,uWhole):0.;}
float stArch(vec2 q){return (q.y<58.?abs(q.x):length(vec2(q.x,q.y-58.)))+clamp(q.y,0.,58.)*.036-.6;}// distance from the axis of the threshold: jambs leaning in to a round head
float stTeeth(vec2 q){return 3.2*abs(fract(q.x*.071+q.y*.043)-.5)+2.2*abs(fract(q.y*.127-q.x*.05+.2)-.5);}
// how far inside the fallen bay (positive) a point is; the two broken ends lean toward each other as they rise
float stGap(vec3 q){float t=stTeeth(q.yz);float y=q.y;return min(q.x-max(184.+(y-76.)*.32+t*1.3,179.5),min(240.-(y-106.)*.42-t*1.4,249.)-q.x)-44.*stHeal();}
float stNear=0.;// the last distance map() gave: the grain is only worth its texture reads close to the surface
float map(vec3 p){vec3 q=stU(p);float s=q.x,y=q.y,z=abs(q.z),sc=clamp(s,-12.,336.),L=stY(sc),w=stW(s),D=1e9;
 // well clear of the flight and of the threshold a bound is enough; so it is for the treads when far below them
 float up=y-L,far=max((up-7.)*.8,z-w-2.),df=max(max(abs(s-350.)-16.,z-17.),stTOP-6.-y);stNear=min(far,df);if(stNear>9.)return stNear;
 if(up<-14.)D=(-up-7.)*.8;else{// the tread we are at and the nearer neighbour; the bound stands in for the others
 D=max((abs(up)-5.)*.85,2.6);
 float k=clamp(floor(sc/stT),-1.,51.);float nb=s/stT-k<.5?-1.:1.;for(int j=0;j<2;j++){float jj=clamp(k+nb*float(j),-2.,51.),h=h1(jj+9.),m=(jj+.5)*stT;vec3 c=vec3(s-m,y-stY(m)-(h-.5)*.7,q.z-(h1(jj+40.)-.5)*1.1);
  float fl=smoothstep(185.,190.,m)*smoothstep(244.,239.,m)*(1.-stHeal()),lost=fl*mod(jj,2.);// the ones that float, and every other one gone
  if(lost>.98)continue;
  if(fl>0.){float a=jj*2.4;c-=vec3(0.,1.2*sin(uTime*.11+a)+1.4,1.6*sin(uTime*.07+a*1.7))*fl;c.xy=r2(.05*sin(uTime*.083+a)*fl)*c.xy;}
  c.y+=1.1*(1.-min(1.,z*z/(w*w)))+.4;float d=box(c,vec3(stT*.5+.55-.5*fl,1.25,(w+.9-h*.8)*(1.-.22*fl))*(1.-lost),.25);D=min(D,d);}}
 // the wall under them, opened by rampant arches between piers at 40n+6nn
 float n=floor((sqrt(1600.+24.*max(s,0.))-40.)/12.),a=40.*n+6.*n*n,H0=23.+6.*n,u=s-a-H0,pw=2.5+2.7*exp(-max(y,0.)/42.)+1.3*smoothstep(9.,6.,y),im=.9*smoothstep(1.9,1.2,abs(y-(stY(min(a+(u>0.?H0*2.:0.),336.))-H0-1.))),H=H0-pw-im,A=H*.98;
 float v=y-(L-6.8-A),op=H-(v>0.?length(vec2(u,v)):abs(u)),bz=mix(w*.34+3.*exp(-max(y,0.)/40.)+1.3*smoothstep(9.,6.,y)+im,w-1.,smoothstep(-.25*A,.85*A,v));
 float b=max(max((y-L+2.4)*.86,op*.84),max(z-bz,max(s-361.,-14.-s)));
 float g=stGap(q);if(s>150.&&s<262.)b=max(b,g*.75);D=min(D,b);
 // landing and threshold
 vec3 c=vec3(s-348.,y-stTOP,q.z);D=min(D,box(c+vec3(0.,1.6,0.),vec3(14.,1.6,15.5),.4));D=min(D,box(c+vec3(0.,4.6,0.),vec3(12.6,1.6,13.4),.4));
 c.x-=2.;float ar=stArch(c.zy);D=min(D,max(max(abs(ar-11.)-2.3-.7*smoothstep(4.6,4.,c.y)-.55*smoothstep(1.6,1.2,abs(c.y-57.)),abs(c.x)-2.8+.9*smoothstep(11.8,12.2,ar)),-c.y));
 stNear=D;return D;}
float detail(vec3 p){if(uFlip<0.||stNear>2.2)return 0.;float d=n3(p,.009,gPx)*.5+max(n3(p,.034,gPx)-.04,0.)*mix(1.,.45,smoothstep(150.,170.,p.y));if(gPx<.255)d+=n3(p,.11,gPx)*.22;return d;}
// pale worn treads; two channels follow the flight like those of the ring, and over each pier stands the moon, fuller the higher you climb
vec3 skin(vec3 p,vec3 n,vec3 al){vec3 q=stU(p);float s=q.x,L=stY(clamp(s,0.,336.)),f=max(gPx*.8,.15);al*=1.+.55*smoothstep(.55,.9,n.y);
 float side=smoothstep(.5,.8,abs(dot(n,normalize(vec3(p.x,0.,p.z-stC)))));
 float m=floor((sqrt(1600.+24.*max(s,0.))-40.)/12.+.5),a=40.*m+6.*m*m;vec2 e=vec2(s-a,q.y-(stY(min(a,336.))-14.));float R=3.9,d=length(e)-R,c=length(e-vec2(-(m-1.)*2.6,0.))-R*1.05;
 float moon=m<1.5?0.:m>4.5?smoothstep(f,-f,d):smoothstep(f,-f,max(d,-c));
 float ch=smoothstep(.35+f,max(.35-f,-.1),abs(q.y-L+5.))*min(1.,.6/f);
 return al*(1.-.55*ch*side)+al*moon*side*1.3;}
vec3 extra(vec3 p,vec3 n,vec3 al,float dk,vec3 r){vec3 q=stU(p),d=stDP+vec3(0.,26.,0.)-p;float l=dot(d,d),pu=.8+.2*uBreath+.3*uPulse,s=q.x;
 // the threshold's own light on the stone around it
 vec3 c=al*vec3(1.,.64,.37)*(1.1+2.0*dk)*1100./(700.+l)*(pow(max(dot(n,d/sqrt(l+1.)),0.),1.5)+.10*smoothstep(168.,160.,q.y))*pu;
 // and running down the flight: every nosing keeps a line of it, sky by day, gold after dark
 float j=floor(clamp(s,0.,335.)/stT),top=stY((j+.5)*stT)-q.y,f=max(gPx*.7,.4),e=smoothstep(1.+f,1.-f,abs(top-.6))*step(s,337.)*min(1.,1.3/f),run=exp((s-336.)/62.);
 // it finds the edges of the tall piers from above; the aurora keeps the rest from going out
 float fr=pow(1.-clamp(dot(n,-r),0.,1.),3.);c+=(vec3(1.,.60,.34)*fr*.16*pu*exp((s-348.)/40.)*exp((min(q.y,165.)-165.)/60.)*step(q.y,166.)+al*vec3(.10,.28,.30)*(.6+.4*n.y)*.7)*dk;
 return c+al*vec3(1.,.62,.36)*run*(.35+1.25*dk)*pu*smoothstep(4.,0.,top)*step(q.y,stTOP+.5)+e*(uHor*.16*(1.-dk)*max(uSunVis,.3)+(vec3(.80,.48,.25)*run*.6*pu+vec3(.05,.10,.12)*.25)*dk);}
// the threshold: a thin sheet of light, brightest along its axis and where it meets the floor
vec4 veil(vec3 p0,vec3 r){float k=dot(r,stDN),t=dot(stDP-p0,stDN)/(abs(k)<1e-4?1e-4:k);if(t<0.)return vec4(0);vec3 h=p0+r*t-stDP;vec2 q=vec2(dot(h,stDZ),h.y);float a=stArch(q);if(a>9.6||q.y<-1.)return vec4(0);
 float dk=clamp(uNight+uEcl*.65,0.,1.),m=smoothstep(9.5,8.3,a)*smoothstep(-.5,.5,q.y),th=texture(uN3,vec3(q*.012,uTime*.003)).x;
 float ax=exp(-q.x*q.x/34.),lo=exp(-max(q.y,0.)/24.);vec3 c=mix(vec3(.66,.36,.24),vec3(1.,.82,.58),clamp(ax*.35+lo*.8,0.,1.));
 float g=(.22+.38*ax+.95*lo)*(1.+.25*th)*(.88+.12*uBreath+.2*uPulse);return vec4(c*mix(vec3(1.28,.98,.70),vec3(1),dk)*g*m*(.50+.40*dk),m*(.44+.35*dk));}
// in front: light hanging in the air over the upper steps, and a breath of mist on the water round the piers
vec4 mist(vec3 p0,vec3 r){float dk=clamp(uNight+uEcl*.65,0.,1.);vec3 g=vec3(0);
 vec3 A=stDP+vec3(0.,16.,0.),d=vec3(-62.,-40.,14.),w=A-p0;float b=dot(r,d),dd=dot(d,d),e=dot(w,r),k=clamp((b*e-dot(w,d))/max(dd-b*b,1.),0.,1.);
 vec3 c=A+d*k-p0;c-=r*dot(c,r);float R=mix(13.,7.,k);g=vec3(1.,.60,.33)*exp(-dot(c,c)/(R*R))*(1.-k)*(1.-k)*.10*(.12+dk)*(.85+.15*uBreath+.25*uPulse);
 float rz=abs(r.z)<1e-4?1e-4:r.z,t=(20.-p0.z)/rz;if(t<0.)return vec4(g,0.);vec3 q=p0+r*t;float n=textureLod(uN2,vec2(q.x*.0016+uTime*.0011,q.y*.006-uTime*.0004),1.5).g;
 float a=exp(-max(q.y,0.)/(4.+16.*smoothstep(.35,.7,n)))*smoothstep(HB.x,HB.x*.55,abs(q.x))*smoothstep(90.,40.,q.y)*.5;
 return vec4(g+(mix(uHor,uAmb,.5)+vec3(.012,.026,.032)*uNight)*a,a);}
`);

// Someone vast, asleep on their back in the shallows: an alabaster colossus. The figure is sculpted once, as a distance field baked into a
// 3D texture, so the modelling costs nothing per frame. Units are head lengths. x: from the chin (0) to the crown (1), and down the body
// for x < 0; y: the way the face looks (0 is the plane of the ears); z: towards the shore we stand on.
const SLEEPER = {
  U: 255, lo: [-3.70, -.21, -.84], hi: [1.27, .60, 1.12], n: [420, 104, 250], // x is stored half as finely below the shoulders, see bodyX
  bake(gl) {
    const t = gl.createTexture(), T = gl.TEXTURE_3D, f = gl.createFramebuffer(), p = GLX.program("sculpt", SH.full, SH.sculpt), [x, y, z] = this.n;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T, t); gl.texStorage3D(T, 1, gl.R16F, x, y, z);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(T, w, gl.CLAMP_TO_EDGE);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, x, y);
    for (let k = 0; k < z; k++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, k); GLX.use(p, { uK: (k + .5) / z, uLo: this.lo, uHi: this.hi }); GLX.tri(); }
    gl.deleteFramebuffer(f); gl.deleteProgram(p.p); return { tex: t };
  },
};
// body space to head space: the head has rolled a little towards us
const SLEEPH = `// texture coordinate along the body and back: the head gets twice the detail of the blanket
float bodyX(float x){return (x>-.35?1.675+(x+.35):(x+3.70)*.5)/3.295;}
float bodyU(float t){t*=3.295;return t>1.675?t-2.025:t*2.-3.70;}
vec3 headOf(vec3 u){float a=.29*smoothstep(-.36,.04,u.x),c=cos(a),s=sin(a);u.y+=.03;return vec3(u.x,c*u.y+s*u.z-.03,c*u.z-s*u.y);}
float hairline(vec3 h){return h.x-.435-1.12*h.y+.05*sin(h.y*16.);}// > 0 where there is hair, in head space
// hair is combed back from the brow: strands run along the axis brow-to-nape, so they only meet under water
float strand(vec3 h){vec3 q=h-vec3(.60,-.04,0.);float s=.65*q.x-.76*q.y;float a=atan(abs(q.z)+1e-4,.76*q.x+.65*q.y);
 return (.5+.5*sin(a*50.+1.3*sin(a*7.+s*3.)+.9*sin(s*13.+1.)+.4*sin(s*29.+a*5.)))*(.62+.38*sin(a*11.+s*8.));}
float hem(vec3 u){return u.x+.52+.30*max(u.z,-.1)+.16*u.y+.030*sin(u.z*4.6+.8+u.y*3.);}// < 0 where the sheet covers the body
`;
SH.sculpt = SLEEPH + `in vec2 vUv;out vec4 o;uniform float uK;uniform vec3 uLo,uHi;
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*h*k/6.;}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float ell(vec3 p,vec3 r){float a=length(p/r),b=length(p/(r*r));return a<1e-3?-min(r.x,min(r.y,r.z)):a*(a-1.)/b;}
float cap(vec3 p,vec3 a,vec3 b,float ra,float rb){vec3 e=b-a,q=p-a;float h=clamp(dot(q,e)/dot(e,e),0.,1.);return length(q-e*h)-mix(ra,rb,h);}
// g: a soft dent or swelling, for adding to a distance
float g(vec3 p,vec3 c,vec3 r){p=(p-c)/r;return exp(-dot(p,p));}
float ear(vec3 p){p-=vec3(.412,-.020,.300);float c=cos(.26),s=sin(.26);p.xy=vec2(c*p.x-s*p.y,s*p.x+c*p.y);p.z-=max(-p.y,0.)*.30;// leaning back, close against the skull
 vec2 q=p.xy/vec2(1.62,1.)+vec2(0.,.10*p.x);float r=length(q),R=.056-.018*smoothstep(.02,-.08,p.x),an=atan(q.y,q.x);// a closed shell that narrows toward the lobe
 float open=smoothstep(-.35,.45,cos(an-1.25)-.55*smoothstep(0.,-.06,p.x));// the rim runs out in front, above the cheek
 float rim=length(vec2(r-R,p.z-.012))-mix(.0115,.004,open),bowl=max(length(vec3(q,p.z*1.7))-R,abs(p.z+.002)-.011);
 float fold=length(vec2(length(q-vec2(-.006,-.006))-.031,p.z-.008))-mix(.0075,.003,open),lobe=ell(p-vec3(-.078,.014,.004),vec3(.034,.024,.013));
 float tr=ell(p-vec3(-.026,.046,.004),vec3(.024,.013,.009));return smin(smin(smin(rim,bowl,.018),smin(fold,lobe,.024),.014),tr,.022);}
float head(vec3 p){float z0=p.z;p.z=abs(p.z);
 float d=ell(p-vec3(.640,-.045,0.),vec3(.362,.425,.330));                              // cranium
 d=smin(d,ell(p-vec3(.590,.110,0.),vec3(.290,.285,.265)),.10);                          // forehead
 d=smin(d,ell(p-vec3(.360,.085,0.),vec3(.330,.275,.250)),.10);                          // mass of the face
 d=smin(d,cap(p,vec3(.205,-.015,.222),vec3(.062,.270,.055),.062,.056),.13);             // jaw
 d=smin(d,ell(p-vec3(.072,.284,0.),vec3(.058,.052,.068)),.10);                         // chin
 d=smin(d,ell(p-vec3(.205,.285,0.),vec3(.115,.098,.128)),.07);                          // the muzzle under the lips
 d=smin(d,ell(p-vec3(.375,.235,.170),vec3(.080,.075,.078)),.09);                        // cheekbone
 d=smin(d,ell(p-vec3(.265,.225,.140),vec3(.090,.085,.080)),.10);                        // cheek
 d=smin(d,cap(p,vec3(.520,.352,.035),vec3(.515,.300,.190),.030,.026),.075);             // brow
 d+=.012*g(p,vec3(.440,.372,.060),vec3(.050,.070,.035));// sockets
 // the closed eye: ball, upper lid drawn down over it to the lash line, lower lid
 vec3 e=p-vec3(.446,.272,.118);float ball=length(e*vec3(1.,1.,.70))-.074;float lash=.408+2.8*(p.z-.125)*(p.z-.125);
 d=smin(d,ball,.055);d=smin(d,smax(length(e*vec3(1.,1.,.70))-.0815,-(p.x-lash)*.9,.004),.006);
 d+=.0075*g(vec3(p.x-lash,p.y,0.),vec3(-.004,.33,0.),vec3(.0085,.09,1.))*smoothstep(.045,.070,p.z)*smoothstep(.225,.195,p.z);
 d+=.0045*g(vec3(p.x,p.y,0.),vec3(.500,.338,0.),vec3(.012,.05,1.))*smoothstep(.058,.085,p.z)*smoothstep(.185,.150,p.z);
 // nose
 float n=cap(p,vec3(.505,.350,0.),vec3(.350,.428,0.),.024,.027);n=smin(n,ell(p-vec3(.332,.434,0.),vec3(.032,.030,.031)),.030);
 n=smin(n,ell(p-vec3(.322,.376,.040),vec3(.035,.036,.014)),.050);n=smin(n,cap(p,vec3(.312,.425,0.),vec3(.286,.372,0.),.014,.016),.016);n=smin(n,cap(p,vec3(.500,.310,0.),vec3(.350,.366,0.),.034,.044),.030);d=smin(d,n,.040);
 d=smax(d,-ell(p-vec3(.296,.402,.022),vec3(.013,.024,.011)),.010);
 d+=.007*g(p,vec3(.262,.392,0.),vec3(.026,.05,.010));                                   // philtrum
 // lips, meeting on a line that lifts at the corners
 float lz=p.z,ml=.205+.9*lz*lz,back=2.6*lz*lz,fade=smoothstep(.100,.030,lz);
 float up=length(vec2((p.x-ml-.0175+.006*exp(-lz*lz*1600.)),(p.y-.372+back)*.80))-.0205*sqrt(fade),lw=length(vec2(p.x-ml+.0215,(p.y-.366+back)*.80))-.0245*sqrt(fade);
 if(lz<.11){d=smin(d,up,.020);d=smin(d,lw,.018);}
 d+=.0065*g(vec3(p.x-ml,p.y,0.),vec3(0.,.385,0.),vec3(.0065,.07,1.))*smoothstep(.100,.080,lz);
 d+=.010*g(p,vec3(.132,.360,0.),vec3(.022,.05,.060))+.008*g(p,vec3(.222,.310,.105),vec3(.022,.05,.018));// under the lip, and the corners
 d+=.016*g(p,vec3(.560,.120,.290),vec3(.080,.10,.06));                                  // temple
 // hair, combed back from the brow in slow waves, and loosening where it reaches the water
 d=smin(d,ell(p-vec3(.80,-.300,0.),vec3(.42,.225,.44)),.16);
 float hl=hairline(p);if(hl>-.05){float r1=strand(p),m=smoothstep(-.03,.085,hl);d-=m*(.005+.0056*r1+.018*smoothstep(.0,.20,hl));}
 d=smin(d,ear(p),.010);return d;}
float body(vec3 u,float hd){vec3 p=u;float s=abs(p.z);vec3 q=vec3(p.xy,s);
 float n=cap(p,vec3(.17,-.10,.02),vec3(-.42,-.11,0.),.165,.195);                        // neck
 vec3 h=headOf(u);n=smin(n,cap(h.z>0.?h:vec3(h.xy,-h.z),vec3(.25,-.13,.195),vec3(-.33,.070,.050),.034,.030),.05);// the long muscle from ear to collarbone
 n-=.018*g(p,vec3(-.06,.055,0.),vec3(.05,.05,.05));
 float t=ell(p-vec3(-.98,-.170,0.),vec3(.76,.470,.660));                               // ribcage
 t=smin(t,cap(q,vec3(-.36,-.10,.30),vec3(-.44,-.125,.66),.160,.155),.18);               // shoulders, let go
 t=smin(t,cap(q,vec3(-.06,-.11,.09),vec3(-.40,-.07,.52),.090,.130),.18);                // the slope from neck to shoulder
 t=smin(t,ell(q-vec3(-.86,.080,.260),vec3(.30,.165,.27)),.20);                          // breast
 float cl=cap(q,vec3(-.300,.080,.050),vec3(-.335,.090,.300),.024,.019);cl=min(cl,cap(q,vec3(-.335,.090,.300),vec3(-.360,.040,.560),.019,.024));// clavicles
 t=smin(t,cl,.055);t+=.026*g(q,vec3(-.245,.070,.230),vec3(.055,.07,.13))+.020*g(p,vec3(-.265,.090,0.),vec3(.034,.06,.036));
 float d=smin(t,n,.12);
 // the sheet: one soft shape over ribs, belly and hip, drawn up under the arm, that spreads as it nears the water and goes under without an end
 float hm=hem(u);if(hm<.16){
  float c=smin(t,ell(p-vec3(-1.72,-.225,0.),vec3(.78,.400,.60)),.34);c=smin(c,ell(p-vec3(-2.20,-.285,.04),vec3(.52,.410,.62)),.30);// belly and hips
  // one knee drawn up a little, the other lower and further down: the sheet hangs from them like a tent
  vec3 K=vec3(-2.88,.235,.20),K2=vec3(-3.31,.185,-.26);float lg=smin(cap(p,vec3(-2.16,-.10,.28),K,.205,.165),cap(p,K,vec3(-3.24,-.34,.26),.165,.120),.10);
  lg=smin(lg,ell(p-vec3(-2.82,-.180,.20),vec3(.50,.400,.200)),.16);// the cloth between thigh and shin
  float l2=smin(cap(p,vec3(-2.24,-.12,-.24),K2,.190,.135),cap(p,K2,vec3(-3.56,-.36,-.20),.135,.10),.08);
  c=smin(c,smin(lg,l2,.07),.24);
  c=smin(c,ell(p-vec3(-2.10,-.335,.14),vec3(1.50,.206,.97)),.36);// and lies down on the water, thin, long before it ends
  // four long folds, from the breast to the knee, drawing together as they go
  float x=u.x,t1=clamp((-.75-x)/2.1,0.,1.),A=atan(u.z,u.y+.62),w=(A-.13-.05*sin(x*2.1+.4)-.09*t1)/mix(.27,.17,t1),fo=.5+.5*cos(w*6.2831853);
  c-=.050*pow(fo,1.7)*(.55+.45*smoothstep(-.60,-1.3,x))*(.45+.55*smoothstep(.34,.08,u.y))*smoothstep(-3.0,-2.6,x)*smoothstep(-.03,-.26,hm)*(.8+.2*sin(x*1.9+floor(w+.5)*2.1))-.018;
  float kr=length(p-K),ka=atan(p.y-K.y+.02,p.x-K.x),kf=.5+.5*sin(ka*6.+.8);c-=.030*kf*kf*smoothstep(.16,.40,kr)*smoothstep(.90,.50,kr)*smoothstep(.0,-.18,p.y-K.y);// creases falling from the knee
  c-=.013+.011*exp(-pow((hm+.028)/.030,2.));// turned down once: a clear edge below the collarbones
  d=smin(d,smax(c,hm,.016),.008);}
 // the near arm, out of the sheet and let go beside the body: palm up, the fingers curling a little, half in the water
 float a=cap(p,vec3(-.460,-.105,.690),vec3(-.88,-.112,.775),.142,.112);
 a=smin(a,cap(p,vec3(-.88,-.112,.775),vec3(-1.38,-.126,.832),.112,.093),.03);
 a=smin(a,cap(p,vec3(-1.38,-.126,.832),vec3(-1.62,-.126,.835),.093,.084),.03);
 a=smin(a,cap(p,vec3(-1.62,-.126,.835),vec3(-2.00,-.126,.810),.084,.053),.03);
 vec3 P=p+vec3(0.,.018,0.);float f=ell(P-vec3(-2.17,-.122,.795),vec3(.185,.046,.118));                             // palm
 f=smin(f,ell(P-vec3(-2.11,-.098,.875),vec3(.110,.044,.050)),.04);                        // ball of the thumb
 f+=.012*g(P,vec3(-2.19,-.075,.79),vec3(.09,.03,.055));                                   // its hollow
 f=smin(f,smin(cap(P,vec3(-2.12,-.092,.895),vec3(-2.25,-.052,.955),.037,.031),cap(P,vec3(-2.25,-.052,.955),vec3(-2.345,-.020,.945),.030,.022),.012),.03);
 for(int i=0;i<4;i++){float k=float(i),L=k<.5?.95:k<1.5?1.06:k<2.5?1.:.80,cu=.36+.13*k;
  vec3 a0=vec3(-2.315+.0065*k*k,-.122,.872-.057*k),a1=a0+L*.135*vec3(-cos(cu*.35),sin(cu*.35),-.03),a2=a1+L*.082*vec3(-cos(cu*1.05),sin(cu*1.05),0.),a3=a2+L*.058*vec3(-cos(cu*1.7),sin(cu*1.7),0.);
  float e=smin(cap(P,a0,a1,.0305,.0275),smin(cap(P,a1,a2,.0275,.0245),cap(P,a2,a3,.0240,.0195),.008),.008);f=smin(f,e,i==0?.022:.016);}
 a=smin(a,f,.05);d=smin(d,a,mix(.006,.20,smoothstep(-.78,-.48,p.x)));
 return smin(d,hd,.075);}
void main(){vec3 u=mix(uLo,uHi,vec3(vUv,uK));u.x=bodyU(vUv.x);o=vec4(clamp(body(u,head(headOf(u))),-.2,.5),0.,0.,1.);}`;

SH.sleeper = RELIC(3400, SLEEPH + `uniform sampler3D uBody;const float MOT=.25;const vec3 HB=vec3(874.,190.,284.);const float U=255.,OX=70.,WY=.150;
vec3 bodyOf(vec3 p){vec3 u=vec3((p.x-OX)/U,p.y/U-WY,p.z/U);u.y-=(uBreath-.5)*.013*exp(-pow((u.x+1.05)/.55,2.))*smoothstep(-.12,.2,u.y);return u;}
float map(vec3 p){vec3 u=bodyOf(p),lo=vec3(${SLEEPER.lo.map(x => x.toFixed(3))}),hi=vec3(${SLEEPER.hi.map(x => x.toFixed(3))}),c=clamp(u,lo+.004,hi-.004);vec3 tc=(c-lo)/(hi-lo);tc.x=bodyX(c.x);return (textureLod(uBody,tc,0.).x+length(u-c))*U*.92;}
// Weather: the beds of the rock it was cut from run through the whole figure, a little tilted, and the softer ones have worn back; least on the face.
float beds(vec3 p){return p.y*.98+p.x*.085+p.z*.13+n3(p,.0042,gPx)*26.+n3(p,.013,gPx)*7.;}
float calmFace(vec3 p){vec3 h=(headOf(bodyOf(p))-vec3(.46,.14,0.))/vec3(.56,.50,.52);return 1.-.72*exp(-dot(h,h));}
float detail(vec3 p){float b=beds(p),s=sin(b*.30)+.55*sin(b*.71+1.3);return calmFace(p)*0.85*mix(1.,0.42,max(uNight,uEcl*.85))*(s*.42*smoothstep(1.9,.7,gPx)+n3(p,.011,gPx)*2.6+n3(p,.031,gPx)*1.1+max(n3(p,.075,gPx)-.05,0.)*1.5);}
// alabaster: pale, faintly veined, a few hairline cracks, stained where the tide reaches
vec3 skin(vec3 p,vec3 n,vec3 al){vec3 u=bodyOf(p),h=headOf(u);float z=abs(h.z),on=step(.12,h.y);
 float w=n3(p,.0030,gPx),v1=dot(p,vec3(.018,.025,.008))+w*2.6,v2=dot(p,vec3(-.021,.014,.015))+w*2.2+n3(p,.011,gPx)*.35,f=clamp(gPx*.03,0.,1.);
 float vein=exp(-pow(sin(v1)/(.085+f),2.))*smoothstep(-.20,.15,n3(p+90.,.006,gPx))+.6*exp(-pow(sin(v2)/(.060+f),2.))*smoothstep(-.05,.2,n3(p+40.,.007,gPx));
 vec3 ap=vec3(u.x,u.y+.115,u.z-mix(.69,.83,smoothstep(-.46,-1.36,u.x)));float arm=smoothstep(.19,.16,length(ap.yz))*step(u.x,-.5);
 vec3 c=mix(vec3(.330,.284,.236),vec3(.226,.200,.180),smoothstep(-.25,.35,w+n3(p,.016,gPx)*.5));{float b=beds(p),s=.5+.32*sin(b*.30)+.18*sin(b*.71+1.3);c*=mix(.80,1.10,mix(.5,s,calmFace(p)*(1.-.5*max(uNight,uEcl))));}c*=1.-.30*smoothstep(.05,.32,n3(p,.060,gPx));c=mix(c,vec3(.270,.285,.240),.55*smoothstep(.10,.34,n3(p+60.,.019,gPx))*smoothstep(.1,.8,n.y));c*=1.-.25*clamp(vein,0.,1.)*(1.-.85*arm);c*=1.+.10*uNight;
 float lash=.405+2.8*(z-.125)*(z-.125);// where the upper lid comes to rest
 float e=exp(-pow((h.x-lash)/.0105,2.))*smoothstep(.055,.095,z)*smoothstep(.225,.200,z)*on,m=exp(-pow((h.x-.205-.9*z*z)/.0065,2.))*smoothstep(.104,.080,z)*on;
 float ro=on*max(exp(-pow((h.x-.206)/.040,2.))*smoothstep(.10,.06,z),.6*exp(-pow((h.x-.455)/.035,2.)-pow((z-.118)/.06,2.)));
 c*=1.-max(.50*e,.30*m);

 c*=1.-smoothstep(-.012,.05,hairline(h))*step(0.,h.x)*(.10+.18*(1.-strand(h)));
 float hu=hem(u),off=step(h.x,-.3)*(1.-arm),cloth=smoothstep(.008,-.008,hu)*off;c*=mix(1.,1.10,cloth);c*=1.-.22*off*smoothstep(-.004,.008,hu)*exp(-max(hu,0.)*26.);// the hem lies close and keeps a little shade
 // rain has run down it for an age: grey streaks from every edge, fading on the face
 float st=n2(vec2(p.x+p.z*.25,p.y*.10),.0105,gPx).g;c*=mix(vec3(1.),vec3(.78,.79,.80),smoothstep(.50,.72,st)*smoothstep(1.02,.25,max(n.y,0.))*mix(.75,.30,smoothstep(.0,.15,h.x)*smoothstep(.02,-.03,hairline(h)))*(1.-.8*cloth));
 // hairline cracks across temple and shoulder
 float ck=n2(p.xy*.8+p.z*.3,.0034,gPx).b;c*=1.-.40*smoothstep(.84,.95,ck)*smoothstep(1.8,.6,gPx)*smoothstep(.05,.22,n3(p+17.,.0052,gPx))*(1.-cloth)*(1.-.8*arm);
 // the sea's mark: soaked and dark at the water, a pale line of salt above
 float y=p.y+n3(p,.006,gPx)*9.+n3(p,.05,gPx)*2.;c=mix(c,c*1.15+.01,exp(-pow((y-19.)/3.,2.))*.5);c*=mix(vec3(1.),vec3(.60,.64,.66),smoothstep(19.,9.,y));
 return c;}
vec3 extra(vec3 p,vec3 n,vec3 al,float dk,vec3 r){float x=(p.x-OX)/U,hd=smoothstep(-.25,.10,x);
 vec3 L=normalize(vec3(-.62,.50,.60));float g=max(dot(n,L)*.85+.15,0.),up=clamp(n.y*.5+.5,0.,1.);
 float fr=gFl*pow(1.-max(dot(n,-r),.24),2.4)*smoothstep(-.1,.5,n.y);
 {vec3 h=(headOf(bodyOf(p))-vec3(.45,.33,.13))/vec3(.085,.10,.11);fr*=1.-.9*exp(-dot(h,h));}// but never on the lid, where it would look like an open eye
 // the giant hangs behind us: its reflected light is the soft fill on lid, cheek and lips; the galaxy behind the head draws the rim
 float cy=cos(uGateYaw),sy=sin(uGateYaw);vec3 P=normalize(vec3(cy*uPl.x-sy*uPl.z,uPl.y+.35,sy*uPl.x+cy*uPl.z));float pl=max(dot(n,P)*.75+.25,0.);
 // after dark one warm edge: a medusa drifting beyond the crown of the head
 vec3 W=normalize(vec3(.80,.62,.10));float wm=max(dot(n,W),0.);wm*=wm*wm;
 vec3 neb=pano(normalize(vec3(cy*n.x+sy*n.z,abs(n.y)+.25,cy*n.z-sy*n.x)),7.5);// the nebula's own colours lie on whatever faces it
 float q=1.-0.35*uNight;return al*neb*dk*up*1.8*q+al*vec3(1.,.66,.46)*g*g*g*mix(.35,1.,hd)*(.09*(1.-dk)+.02*dk)*(.9+.1*uBreath)+al*vec3(.16,.27,.34)*q*dk*(pl*pl*.30+up*up*.34)*mix(.75,1.,hd)
  +vec3(.26,.50,.58)*(1.-0.55*uNight)*fr*dk*.75*mix(.75,1.,hd)+(al+.04)*vec3(1.,.47,.34)*(1.-0.45*uNight)*wm*dk*mix(.0,1.,hd)*(.85+.15*uBreath+.3*uPulse)*1.25;}
vec4 veil(vec3 p0,vec3 r){return vec4(0);}
// breath of mist lying on the water in front, thinner after dark
vec4 mist(vec3 p0,vec3 r){float rz=abs(r.z)<1e-4?1e-4:r.z,t=(HB.z*.9*sign(p0.z)-p0.z)/rz;if(t<0.)return vec4(0);vec3 q=p0+r*t;float n=textureLod(uN2,vec2(q.x*.0011+uTime*.0009,q.y*.004-uTime*.0004),2.).g;
 float a=exp(-max(q.y,0.)/(7.+26.*smoothstep(.35,.7,n)))*smoothstep(-HB.x,-HB.x*.62,q.x)*smoothstep(392.,300.,q.x)*smoothstep(HB.y,HB.y*.6,q.y)*mix(.50,.34,uNight);
 vec3 mc=mix(uHor,uAmb,.5);mc=mix(mc,vec3(dot(mc,vec3(.3,.55,.15)))*vec3(1.08,.97,1.),.5);
 return vec4(mc*mix(1.,.9,uNight)+vec3(.012,.026,.032)*uNight,1.)*a;}
`);
