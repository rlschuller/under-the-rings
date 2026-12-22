// GLSL for living things: sky medusae (three species), the far leviathan, and spores.
// Everything is stateless: shapes are functions of a stroke phase and of uLT, a wrapped clock whose
// period is 400*pi seconds, so every angular frequency used with it must be a multiple of .005.
"use strict";
// ---- Sky medusae ----
// uMed: centre, bell size. uMedB: stroke phase, seed, position of the light wave along the body, note glow.
// uTilt: lean (x,z) and how much the trailing parts lag it. uSp: one-hot species (mane, lantern, comb).
const MED = `uniform vec4 uMed,uMedB,uTilt;uniform vec3 uSp;uniform mat4 uVP;uniform float uFlip,uLT,uPxR,uBeat;uniform vec2 uGridN; // uBeat: how much deeper than usual the stroke is
float h1(float n){return fract(sin(n*12.9898+4.1)*4375.5453);}
float sel(float a,float b,float c){return dot(uSp,vec3(a,b,c));}
// One stroke: draw in, let go, open a little past rest, settle.
float beat(float ph){float f=fract(ph),x=clamp((f-.32)/.68,0.,1.),o=sin(3.14159*clamp((x-.40)/.60,0.,1.));return smoothstep(0.,.32,f)*(1.-smoothstep(0.,.64,x))-.16*o*o;}
// Lean the body; trailing parts (s to 1) relax toward hanging straight and answer late.
vec3 lean(vec3 p,float s){vec2 T=uTilt.xy*(1.-.6*s)-uTilt.zw*s;float c=inversesqrt(1.+dot(T,T));vec3 k=vec3(T.y,0.,-T.x)*c;return p*c+cross(k,p)+k*dot(k,p)/(1.+c);}
// A round dome that turns under at the margin, where a ring of lappets curls in and out by turns.
vec3 bell(float u,float v,float ph,float inner){
 float c=beat(ph-u*.09),k=c-beat(ph-.10-u*.13),sd=uMedB.y*40.,th=u*sel(1.74,1.86,1.66),sn=max(sin(th),1e-4);
 float rim=smoothstep(.62,1.,u),r=sel(1.,.70,1.18)*pow(sn,sel(1.06,.80,1.)),y=cos(th)*sel(.90,1.16,.30)+sel(.08,.06,.05)*exp(-u*u*9.);
 r*=1.-sel(.19,.24,.06)*(1.+uBeat)*c*mix(u*u,u*(1.25-.25*u),uSp.x)-rim*(sel(.05,.02,.01)+sel(.13,.16,.05)*k);y*=1.+sel(.30,.13,.30)*(1.+uBeat)*c;
 float n=sel(16.,12.,16.),un=mix(1.,.62+.38*sin(v*3.+sd*1.7),uSp.x),lap=mix(pow(.501+.499*cos(v*n),.65),.5+.5*cos(v*n),uSp.x),cu=sin(v*n*.5+sd)*(.65+.35*sin(v*3.+uLT*.10+sd));
 y-=rim*rim*sel(.080,.10,.035)*lap*un;r*=1.+rim*rim*(sel(.004,.07,.03)*cu-sel(.018,.05,.02)*(1.-lap)*un);y+=rim*rim*sel(.0,.03,.015)*cu*cu;
 r*=1.+sel(.009,.022,.010)*u*u*cos(v*n);
 y+=u*u*(sel(.06,.02,.075)*sin(v*2.+sd-ph*6.2831853)+sel(.045,.015,.04)*sin(v*3.-sd+uLT*.10));r*=1.+.035*u*sin(v*3.+sd*2.+uLT*.06);
 float j=mix(inner,1.,u*u*u);r*=j;y*=mix(inner*.72,1.,u*u*u);return vec3(cos(v)*r,y,sin(v)*r);}
vec4 place(vec3 W){return uVP*vec4(W.x,W.y*uFlip,W.z,1.);}
`;
// Light and colour shared by every part of the body.
const MEDF = `uniform vec4 uMed,uMedB;uniform vec3 uSp,uAns;uniform float uFlip,uLT,uVis,uPxR,uDusk,uWet,uHero,uLift;uniform sampler2D uN2; // uWet: height over the sea in which arms and threads fade out, 0 for none. uHero: 1 for the great medusa. uLift: how much brighter a small far bell shines than its size would let it. uDusk: 1 while the great medusa hangs before the sunset cloud
// How much they shine by themselves: rises while the sun is still sinking, so no body dims through sunset.
float SETG(){return exp(-uSun.y*uSun.y*40.)*(1.-uEcl);} // sunset: the inner lamp is already lit
float DK(){return clamp(max(uNight,smoothstep(.16,-.14,uSun.y))+uEcl*.75+uNoon*.38,0.,1.);} // by day the lamp burns low, but it burns
// Pastel limit: pull saturation softly under a ceiling, and hold brightness below the giant and the sun.
vec3 tame(vec3 c,float k){float m=max(max(c.r,c.g),max(c.b,1e-5)),n=min(c.r,min(c.g,c.b)),s=(m-n)/m,t=s/pow(1.+pow(s/k,4.),.25);return (m-(m-c)*(t/max(s,1e-4)))/pow(1.+pow(m/.80,3.),.3333);}
float pairD(){return min(uLift*3.,1.)*(1.-uNight)*(1.-uEcl);} // the small pair by day and at sunset: a deeper body, less washed out by the air
// By night the far ones stand in the haze over the sea, not in front of it: more air before them the further they are, and their feet dissolve in it as the rings do.
float farN(float D){return smoothstep(400.,1150.,D)*uNight*(1.-uEcl);}
float mistN(float el,float D){float x=13.*max(el,0.);return 1.-0.92*farN(D)*smoothstep(.45,1.,uNight)*exp(-x*x);}
// 1 while the great medusa hangs in full daylight: thin tissue with the sun in it. Nothing is left of it at the eclipse, at sunset or by night, nor in the water, where the soft old mirror image is calmer.
float heroD(){return uHero*step(0.,uFlip)*smoothstep(.06,.30,uSun.y)*(1.-smoothstep(0.,.45,uEcl))*(1.-smoothstep(0.,.10,uNight));}
float wet(float y){return uWet>0.?smoothstep(0.,1.,y/uWet):1.;}
float satK(){return dot(uSp,vec3(.72,.80,.77));}
float pers(){return .5+.5*sin(uMedB.y*50.);}
float sel3(float a,float b,float c){return dot(uSp,vec3(a,b,c));}
vec3 body(){return mat3(mix(vec3(.84,.34,.42),vec3(.80,.46,.38),pers()),mix(vec3(.16,.50,.60),vec3(.22,.40,.66),pers()),mix(vec3(.56,.50,.86),vec3(.40,.60,.82),pers()))*uSp;}
vec3 glowC(){return mat3(mix(vec3(1.,.34,.42),vec3(1.,.48,.34),pers()),mix(vec3(.08,.70,.78),vec3(.14,.52,.92),pers()),mix(vec3(.54,.46,1.),vec3(.28,.66,.95),pers()))*uSp;}
// Veils and arms carry the complementary note.
vec3 veilB(){return mat3(vec3(.90,.52,.46),vec3(.84,.46,.50),vec3(.72,.52,.80))*uSp;}
vec3 veilG(){return mat3(vec3(1.,.42,.40),vec3(1.,.42,.46),vec3(.74,.46,.92))*uSp;}
vec3 warmC(){return mat3(vec3(1.,.62,.30),vec3(1.,.60,.34),vec3(1.,.55,.58))*uSp;}
// Light arriving in translucent flesh, seen along d: sky, sun (strongly forward scattered), giantshine, the ring of fire.
vec3 lightIn(vec3 d,vec3 N){float s=max(dot(d,uSun),0.),g=max(dot(d,uPl),0.);
 return uAmb*(.75+.35*N.y)+uZen*(.6+.7*N.y)*(1.-uNight)+vec3(1.,.63,.44)*(.62*smoothstep(.10,-.03,uSun.y)*smoothstep(-.42,-.02,uSun.y)*(1.-uEcl)+.20*exp(-pow(abs(uSun.y+.035)/.036,2.)))+uSunCol*uSunVis*(.09+.11*max(dot(N,uSun),0.)+.20*pow(s,6.))+uShine*(.5+1.6*g*g*g)+vec3(1.,.50,.26)*uEcl*(.05+.55*pow(g,10.));}
float waveAt(float q){float x=q-uMedB.z;return exp(-x*x*(x>0.?7.:2.2));}
// The answer to a touch: the lamp swells, then a wide soft light sinks through the bell and down the arms.
float ansAt(float q){float x=q-uAns.x;return uAns.y*exp(-x*x*(x>0.?3.2:1.3));}
float hazeT(float dist){return 1./(1.+pow(max(dist,0.)*(1.-.45*uNoon)/1100.,1.8));}
// Inner light: the stomach is a real lamp. What it reaches falls off with distance; what lies deeper in the body is darker.
vec3 coreP(){return uMed.xyz+vec3(0.,uMed.w*dot(uSp,vec3(.12,.42,.03)),0.);}
float lamp(vec3 W){vec3 q=(W-coreP())/uMed.w;return 1./(1.+7.*dot(q,q));}
float near(vec3 W,vec3 d){return mix(1.18,.40,smoothstep(-.65,.60,dot(W-uMed.xyz,d)/uMed.w));}
// Aerial perspective: light is replaced by the sky's own colour, while the body still hides what is behind it.
vec4 air(vec3 c,float a,vec3 d,float dist,float k){float pn=farN(dist),T=mix(hazeT(dist),1.,.45*pairD())*(1.-0.42*pn);a=clamp(a,0.,.98);c=clamp(c,0.,2.);c/=1.+0.8*pn*max(c.r,max(c.g,c.b));c=mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(.86,.98,1.16),.30*pn);float oa=1.-pow(1.-a,1.2+k*DK()+.55*uNoon);oa*=mix(.80,1.,T);
 return vec4(c*mix(T,1.,.12)+pano(normalize(vec3(d.x,max(d.y*.6,.012),d.z)),5.)*oa*(1.-T),oa)*uVis*mistN(d.y,dist);}
`;
SH.bellV = ENV + MED + `uniform float uPart;centroid out vec3 vN;out vec3 vW;out vec2 vQ;
// The stomach: a small soft cap under the crown; its four petals are drawn as light in the fragment shader.
vec3 organ(float u,float v,float ph){float c=beat(ph-.06),r=u*sel(.56,.38,.52)*(1.-.10*c);return vec3(cos(v)*r,sel(.40,.70,.14)*(1.+.15*c)-u*u*sel(.34,.42,.10),sin(v)*r);}
vec3 f(float u,float v){return uPart>1.5?organ(u,v,uMedB.x):bell(u,v,uMedB.x,uPart>.5?1.:.80);}
void main(){int nx=int(uGridN.x)+1;float v=float(gl_VertexID%nx)/uGridN.x*6.2831853,u=float(gl_VertexID/nx)/uGridN.y;float uu=clamp(u,.012,uPart>1.5?.988:1.);
 vec3 p=f(uu,v),a=f(uu+.008,v)-f(uu-.008,v),b=f(uu,v+.015)-f(uu,v-.015);if(u<.001)p=f(.0005,0.);
 vN=lean(normalize(cross(b,a)+vec3(0.,1e-7,0.)),0.);vW=lean(p,0.)*uMed.w+uMed.xyz;vQ=vec2(u,v);gl_Position=place(vW);}`;
SH.bellF = ENV + MEDF + `centroid in vec3 vN;in vec3 vW;in vec2 vQ;out vec4 o;uniform float uPart;
void main(){vec3 c0=vec3(uCam.x,uCam.y*uFlip,uCam.z),d=vW-c0;float dist=length(d);d/=dist;vec3 N=normalize(vN+vec3(0.,1e-5,0.));float nv=abs(dot(N,d)),nvR=nv,u=clamp(vQ.x,0.,1.),v=vQ.y,vt=v/6.2831853;
 float dk=DK(),gl=uMedB.w,px=dist*uPx/uMed.w,pr=dist*uPxR/uMed.w;vec3 B=body(),G=glowC(),W=warmC();if(dot(N,d)>0.)N=-N;
 float n1=texture(uN2,vec2(vt*3.+uMedB.y,u*.55)).r,n2=texture(uN2,vec2(vt*6.,u*.8+uMedB.y)).g;
 if(uPart>1.5){// Each petal is a frilled horseshoe of light, brightest along its fold, with no outline anywhere.
  float far=smoothstep(.009,.020,pr),ang=(fract(v/1.5707963+.28+atan(uMed.z,uMed.x)/1.5707963)-.5)*1.5707963;vec2 q=u*vec2(cos(ang),sin(ang))-vec2(.54,0.);
  float t=atan(q.y,q.x+1e-4),D=length(q)+(1.-far)*.020*sin(t*9.+n1*4.),z=(D-.23)/mix(.10,.16,far),loop=exp(-z*z)*(.55+.45*smoothstep(-1.,.1,cos(t))),I=mix(loop+.50*smoothstep(.40,.0,D)+.30*exp(-u*u*6.),.95*exp(-u*u*2.6)+.16*loop,uSp.x);
  I*=smoothstep(1.,.70,u)*(.75+.5*n2);float a=(1.-exp(-I*.85))*smoothstep(0.,.30,nv);
  vec3 c=mix(W*vec3(1.10,.72,.60),W*mix(vec3(1.12,.96,.74),vec3(1.14,.84,.70),uSp.x),clamp(I,0.,1.))*(lightIn(d,N)*.5+(mix(.40,.16,uSp.x)+mix(.70,.90,uSp.x)*dk+.40*SETG())*(.85+.25*uBreath+gl*.3)+W*uAns.z*.34);c*=mix(vec3(1.),vec3(1.30,1.08,.52),SETG()*uSp.x);{float hd=heroD();a*=mix(1.,.50+.40*clamp(loop,0.,1.),hd);c*=mix(vec3(1.),vec3(1.12,.98,.98)*(.94+.14*loop),hd);} // by day the stomach is thin too: its folds hold the light, the rest lets the sky through
  o=air(tame(c*1.25,.80)*a,a*mix(.62,.50,far),d,dist,.4);return;}
 float turn=mix(1.,smoothstep(1.2,.30,fwidth(vQ.y)*8.),smoothstep(.45,.65,u)*uSp.x),w=v+(n1-.5)*.10,eS=.5*nvR*nvR/max(px,1e-4)/(1.+2.2*smoothstep(.55,.85,u)),eH=(1.-u)/(fwidth(vQ.x)+1e-5),soft=mix(smoothstep(.04,.55,nv)*(1.-.85*smoothstep(.955,1.,u)),smoothstep(.2,3.4,eS)*smoothstep(.1,3.2,eH)*turn,uSp.x),thick=mix(.85,.30,smoothstep(0.,.9,u));
 // Fibres: broad pigment rays, fine canals, faint muscle rings. Each fades out before it gets thinner than a pixel.
 float fine=smoothstep(.10,.03,px),rays=.5+.5*cos(w*dot(uSp,vec3(8.,16.,24.))),can=mix(pow(.5+.5*cos(w*dot(uSp,vec3(48.,48.,24.))),6.),.23,min(uLift*1.4,1.)); // on the small far pair the canals melt into an even glow: at that size they would only sparkle
 float pig=mix(smoothstep(.25,.85,rays*.55+n1*.75),smoothstep(0.,1.,rays)*.55+.20*n1,uSp.x)*smoothstep(.08,.45,u);pig*=mix(1.,.34,(uSp.z+uSp.y*.75)*(1.-dk)); // by day the flat one's rays stay pale, or it looks like an umbrella
 // The mane's canals: sixteen fine clean lines, drawn at their true width or fainter, never blurred.
 // Rim, hem and canals are measured in screen pixels, so none of them can get thinner than the grid, however the lappets curl.
 float fw=fwidth(vQ.y)*8.+1e-5,rw=max(.0085/px,1.25),rq=abs(sin(v*8.))/fw/rw,rib=uSp.x*exp(-rq*rq)*min(.0085/px/rw,1.)*smoothstep(.10,.26,u)*smoothstep(1.,.90,u)*(1.-smoothstep(.02,.05,pr))*(1.-smoothstep(.16,.42,fw))*smoothstep(1.,5.,eS);
 rib*=mix(.50,1.,dk)*(gl_FrontFacing==(uFlip>0.)?1.:.35)*(uPart>.5?1.:.35);
 // Near the margin the canals branch, and a ring canal joins them: finer still, and only where there is room for them.
 {float r3=abs(sin(v*24.))/(fw*3.)/max(.0045/px,1.1),rg=(u-.915)/max(1.-u,.01)*eH/max(.0060/px,1.2),k=uSp.x*(1.-smoothstep(.006,.014,px))*smoothstep(1.,5.,eS)*(gl_FrontFacing==(uFlip>0.)?1.:.3)*(uPart>.5?1.:.3);
  rib+=k*(.42*exp(-r3*r3)*smoothstep(.56,.84,u)*smoothstep(.93,.90,u)*(1.-smoothstep(.05,.14,fw))+.38*exp(-min(rg*rg,40.)));}
 float limb=uSp.x*(1.-smoothstep(.012,.026,pr))*(smoothstep(.8,3.6,eS)*smoothstep(8.,3.8,eS)*mix(1.,.35,smoothstep(.80,.95,u))+.7*smoothstep(.8,3.4,eH)*smoothstep(7.,3.6,eH)*smoothstep(1.,5.,eS));limb+=uSp.x*smoothstep(.012,.026,pr)*(1.-nv)*(1.-nv)*.85;n2=mix(n2,.5,.6*uSp.x);
 float tau=(uPart>.5?.32:.26)*(thick+.55*pig+can*.30*fine*smoothstep(.15,.6,u)+smoothstep(.86,1.,u)*.7)/(nv+.16)*(.65+.7*n2);
 tau*=1.+.80*SETG()*uSp.x;if(uPart>.5)tau+=rib*.35+limb*.25;
 // The small far pair: ribs broad enough for its size, and a lit skirt, so that the bell reads as a bell.
 float pair=min(uLift*3.,1.),rbs=pair*(uPart>.5?1.:0.)*(.5-.5*cos(v*8.))*smoothstep(.10,.045,px)*smoothstep(.12,.45,u)*smoothstep(.12,.50,nvR),skt=pair*(uPart>.5?1.:0.)*smoothstep(.74,.96,u);tau*=1.+.55*rbs+.35*skt;
 float a=(1.-exp(-tau))*soft*(uPart>.5?1.:mix(1.,smoothstep(.92,.40,u),uSp.x));
 float film=.5+.5*uDream;vec3 ir=iri(nv*1.1+u*.45+uMedB.y*3.+n1*.35);
 vec3 al=mix(B,B*B*vec3(1.15,1.,1.1),pig*.7);al=mix(al,W,exp(-u*u*9.)*.35);float irk=dot(uSp,vec3(.45,1.,1.));al=mix(al,ir,.20*film*irk);
 vec3 lit=al*lightIn(d,N)*(1.05-.35*pig);
 // Its own light: a warm heart shining up into the crown, colour toward the hem, the travelling wave.
 float heart=exp(-u*u*5.),hem=smoothstep(.80,1.,u),wv=waveAt(u);
 vec3 e=G*(.03+.16*a+pig*.13+can*.09*fine)*(1.-.45*heart)+W*W*heart*.26+mix(G,ir,.5*irk)*hem*.26+mix(G,ir,irk)*film*(1.-nv)*(1.-nv)*.20;
 e+=mix(G,vec3(.9,.95,.9),.25)*wv*(.22+.30*can+.25*pig);
 if(uPart>.5)e=e*mix(1.,.80,uSp.x)+mix(G,vec3(1.,.74,.56),.60)*(rib*.36+limb*.34);
 if(uSp.z>.5){float rb=mix(pow(.5+.5*cos(v*12.),14.),.21,smoothstep(.012,.05,px)),run=.5+.5*sin(u*11.-uLT*.45+1.5707963*floor(vt*12.+.5));rb*=smoothstep(.10,.3,u)*mix(1.,.6,smoothstep(.06,.12,px));
  e+=iri(u*.9-uLT*.1/6.2831853+vt)*rb*(.10+1.05*run*run*run)*(uPart>.5?1.:.2);a=min(a+rb*.10,1.);}
 e*=(.11+.95*dk+.30*SETG())*(.72+gl*.26+.12*uBreath)*(uPart>.5?1.:.7)*soft;float far=gl_FrontFacing==(uFlip>0.)?1.:.52;
 vec3 qc=coreP()-c0;float bl=length(cross(d,qc))/uMed.w;vec3 thru=W*vec3(1.,.86,.72)*mix(vec3(1.),vec3(1.50,1.26,.36),SETG()*uSp.x)*(exp(-bl*bl*9.)*.50+lamp(vW)*.16)*(.16+.60*dk+.34*exp(-uSun.y*uSun.y*40.)*(1.-uEcl))*(.85+.2*uBreath+gl*.3);e+=thru*soft*(1.+1.1*uAns.z)+mix(W,G,.35)*ansAt(u)*(.20+.22*pig)*soft;
 // Before the sunset cloud: a deeper, richer body that hides more of it, drawn by its lit edge.
 // By day the same, more lightly; and at every hour a soft rim of light that swells toward the edge and never ends in a line.
 float day=max(uHero*smoothstep(.02,.16,uSun.y)*(1.-dk),pairD()),glR=max(uHero,pair*.55)*(uPart>.5?1.:0.)*pow(1.-nv,2.2)*soft*(gl_FrontFacing==(uFlip>0.)?1.:.45);
 e+=mix(vec3(1.,.80,.70),vec3(.96,.86,1.),max(uDusk,day))*glR*(.34+.30*max(uDusk,day));
 float ds=uDusk*uSp.x,edge=clamp(limb+.5*rib,0.,1.);a=mix(a,1.-(1.-a)*(1.-a),ds*.65);edge=max(edge,min(glR*1.3,1.));a=mix(a,1.-(1.-a)*(1.-a),day*mix(.55,.95,pair));edge=max(edge,.55*rbs+.5*skt);vec3 dusk=mix(vec3(1.),mix(vec3(.52,.41,.66),vec3(1.56,1.42,1.32),edge),ds)*mix(vec3(1.),mix(mix(vec3(.86,.66,.74),mix(vec3(.74,.46,.60),vec3(.42,.58,.76),uSp.y),pair),vec3(1.40,1.36,1.32)*mix(1.,.84,pair),edge),day)*(1.+pair*dk*(.55*rbs+.35*skt-.28));
 float low=pair*SETG()*(1.-uNight);dusk*=mix(vec3(1.),mix(vec3(.43,.44,.58),vec3(.64,.61,.71),edge),low);   // against the glare of the low sun: a cooler, darker body inside a lit edge
 // Full daylight in thin tissue: the wall is clear where we look straight through it and gathers toward its edge, along the hem and in the folds.
 // The far wall is cooler and dimmer than the near one; the side turned to the sun glows, the other side keeps a soft mauve shade.
 float hd=heroD();vec3 dayC=vec3(1.);if(hd>0.){float nr=gl_FrontFacing==(uFlip>0.)?1.:0.,out1=uPart>.5?1.:0.,fr=1.-nv,ga=smoothstep(.22,.86,fr),fold=.5+.5*cos(v*8.),hm=smoothstep(.66,.95,u);
  vec3 sd=normalize(uSun+vec3(0.,.35,0.)),No=N*(dot(N,vW-coreP())<0.?-1.:1.);float su=smoothstep(-.45,.95,dot(No,sd)),dens=clamp(.32+.64*ga+.40*hm+.16*(1.-fold)*smoothstep(.2,.6,u)+.10*(n1-.5),0.,1.);dens=max(dens,min(limb+rib*.6,1.)*.95);
  a*=mix(1.,dens*mix(.62,1.,nr),hd);
  vec3 sh=mix(vec3(.62,.60,.92),vec3(1.02,.80,.82),nr),li=mix(vec3(1.10,1.06,1.16),vec3(1.95,1.68,1.42),nr);
  dayC=mix(sh,li,clamp(su*.62+.55*ga*ga*out1*(.68+.32*su)+.30*hm*fold+.45*limb,0.,1.));dayC=mix(vec3(1.),dayC,hd);
  e+=hd*soft*out1*mix(.35,1.,nr)*vec3(1.,.82,.64)*uSunVis*(.95*ga*ga*(.45+.55*su)+.30*limb+.30*hm*fold*(.4+.6*su));}
 o=air(dayC*dusk*tame((lit*a+e*(.25+.75*a))*mix(1.,far,.8)*mix(1.62-.74*pig,(1.20-.42*pig)*(1.+.35*rib),uSp.x)*mix(vec3(1.),vec3(1.08,.88,.80)*mix(vec3(1.),vec3(.96,.76,.66),SETG()),uSp.x)*(1.+uLift)*mix(1.,.72,smoothstep(.009,.020,pr))*mix(1.12,.80,smoothstep(.2,.9,nv)),satK()),a*.90,d,dist,1.5);}`;
// Oral arms and veils: ruffled sheets, far richer along their free edges than at the root.
SH.armV = ENV + MED + `uniform float uCnt;centroid out vec3 vN;out vec3 vW;centroid out vec3 vQ;
vec3 arm(float w,float s,float n){float fine=1.-.75*smoothstep(.009,.022,distance(uMed.xyz,uCam)*uPxR/uMed.w),v=(n+.5)/uCnt*6.2831853+uMedB.y*7.,h=h1(n+uMedB.y*31.),ph=uMedB.x,aw=abs(w);float L=sel(3.0,4.3,1.35)*(.72+.45*h);
 float bt=beat(ph-.16-s*.55),rr=sel(.24,.10,.09)+sel(.44,.22,.10)*s*(1.-s*.55)-.07*bt*(1.-s);
 vec3 p=vec3(cos(v)*rr,sel(.10,.42,.0)-s*L+.13*bt*s,sin(v)*rr);
 float am=s*(.10+.42*s)*sel(1.,1.15,.6);float ak=uSp.x;am*=1.+.55*ak;p.x+=am*sin(s*(3.8+ak*(.9+1.6*h))-uLT*.23+v*mix(.35,.8,ak)+uMedB.y*9.)+.3*s*s*sin(uLT*.085+uMedB.y*20.);p.z+=am*cos(s*(3.3+ak*(1.2-.8*h))-uLT*.195+h*2.5);{float ct=s*(7.+3.*h)+h*6.-uLT*.13;p.xz+=ak*.22*s*s*s*vec2(cos(ct),sin(ct));p.y+=ak*.30*s*s*s;p.xz*=inversesqrt(1.+ak*.55*dot(p.xz,p.xz));}
 float W=sel(.40,.25,.14)*smoothstep(-.06,.20,s)*pow(max(1.-s*.97,0.),.75)*(.75+.35*sin(s*7.+n*2.1));
 float g=v+1.2+s*sel(1.6,3.2,2.)+.7*sin(s*2.6-uLT*.11+n*1.7);vec3 A=vec3(cos(g),0.,sin(g)),B=vec3(-A.z,0.,A.x);
 float k=sel(15.,38.,20.),q=s*k+2.2*sin(s*5.+n*1.9)+n*2.4-uLT*.30,rf=fine*pow(aw+1e-5,1.4)*W*sel(.55,.62,.6)*(.55+.45*sin(s*9.+n*2.7+w*1.5-uLT*.09)),sg=w<0.?1.9:0.;
 p+=A*w*W+B*(rf*(sin(q+w*1.1+sg)+.45*sin(q*2.+sg*2.+w*2.))+W*sel(.55,.38,.38)*sin(w*sel(1.9,2.6,2.6)+s*sel(5.,6.,6.)-uLT*.16+n));p.y+=rf*.09*cos(q+w*1.1+sg);return p;}
void main(){int nx=int(uGridN.x)+1;float w=float(gl_VertexID%nx)/uGridN.x*2.-1.,s=float(gl_VertexID/nx)/uGridN.y,n=float(gl_InstanceID);
 vec3 p=arm(w,s,n),a=arm(w+.03,s,n)-arm(w-.03,s,n),b=arm(w,s+.003,n)-arm(w,s-.003,n);
 vN=lean(normalize(cross(a,b)+vec3(1e-7,0.,0.)),s);vW=lean(p,s)*uMed.w+uMed.xyz;vQ=vec3(w,s,n);gl_Position=place(vW);}`;
SH.armF = ENV + MEDF + `centroid in vec3 vN;in vec3 vW;centroid in vec3 vQ;out vec4 o;
void main(){vec3 d=vW-vec3(uCam.x,uCam.y*uFlip,uCam.z);float dist=length(d);d/=dist;vec3 N=normalize(vN+vec3(0.,1e-5,0.));float nv=abs(dot(N,d)),w=min(abs(vQ.x),1.),s=clamp(vQ.y,0.,1.);float dk=DK(),far=smoothstep(.009,.022,dist*uPxR/uMed.w);
 vec2 q=vec2(vQ.x*.16+vQ.z*.37,s*dot(uSp,vec3(1.1,1.8,.7)));float n1=texture(uN2,q).r,n2=texture(uN2,q*2.7+.3).b;
 float st=texture(uN2,vec2(vQ.x*.20+vQ.z*.37,s*.22)).a*.7;
 // Silk: narrow folds running down the sheet, a little askew; the texture's own mips dissolve them with distance.
 float sk=texture(uN2,vec2(vQ.x*.95+vQ.z*.37+s*.35+n1*.10,s*.34),1.4).a,silk=mix(smoothstep(.34,.70,sk),.5,far);st=smoothstep(.25,.75,st+sk*.3);
 float end=1.-smoothstep(.40,.97,s+(n1-.5)*.30),lace=smoothstep(1.,mix(.66,.30,far),w+(n2-.5)*.16*w),spine=exp(-w*w*16.);
 float tau=(.17+.30*spine*(1.-s)+.22*st+.16*(silk-.5))*(1.-.45*s)/(nv+.20);float a=(1.-exp(-tau))*end*lace*smoothstep(.02,mix(mix(.26,.46,uSp.x),.60,far),nv)*smoothstep(0.,mix(.05,.22,far),s)*smoothstep(1.,.88,s);
 vec3 B=veilB(),G=veilG(),W=warmC(),ir=iri(nv*.9+s*.8+w*.3+uMedB.y*3.+.3);float film=.5+.5*uDream;
 vec3 deepB=B*B*vec3(1.,.72,.86);float facing=mix(smoothstep(.10,.85,nv),.5,far*.7),nr=near(vW,d),lm=lamp(vW);
 vec3 al=mix(mix(B,W,.30*(1.-s)),deepB,facing*.45+.25*min(tau,1.));al=mix(al,ir,.14*film);
 float shade=mix(1.28,.42,facing)*(.74+.40*st)*(.75+.50*silk);vec3 lit=al*lightIn(d,N)*shade;
 // Folds seen edge-on gather light, faces stay clear and deep; the lamp warms whatever hangs close to it.
 vec3 e=mix(mix(W,G,smoothstep(0.,.30,s)),vec3(1.,.70,.66),.25)*(.13+.36*(1.-facing)+.20*smoothstep(.45,.92,w)+.18*spine*(1.-s))+W*vec3(1.,.82,.80)*lm*.95+ir*film*(1.-nv)*.12+mix(G,vec3(1.,.9,.8),.35)*waveAt(1.+s*2.2)*.50;
 e*=(.14+1.0*dk+.26*SETG())*(.72+uMedB.w*.26+.12*uBreath)*(.55+.45*shade);e+=mix(W,G,.30+.25*s)*ansAt(1.+s*2.2)*(.30+.35*spine+.25*st);float hv=.62+.60*fract(vQ.z*.618+.2);
 float ds=uDusk*uSp.x;a=mix(a,1.-(1.-a)*(1.-a),max(ds*.6,.8*pairD()));
 o=air(mix(vec3(1.),mix(vec3(1.12,1.02,.98),vec3(.55,.42,.60),facing),ds)*mix(vec3(1.),mix(vec3(1.16,1.10,1.10),vec3(.80,.62,.70),facing),max(uHero*(1.-dk)*smoothstep(.02,.16,uSun.y),pairD()))*mix(vec3(1.),vec3(.88,.80,.86)*mix(vec3(1.),vec3(.80,.79,.90),SETG()),pairD())*tame((lit+e)*1.42*nr*hv*mix(vec3(1.),vec3(1.30,1.32,1.28),SETG()*uSp.x),.68)*a,a*mix(.95,.62,facing),d,dist,.45)*wet(vW.y);}`;
// Marginal tentacles: hair-thin ribbons, never narrower than a pixel or so; thinner ones fade instead.
SH.tentV = ENV + MED + `uniform float uCnt,uFirst,uSeg;out vec2 vQ;out float vA,vD,vL,vY;
void main(){float k=float(gl_InstanceID)+uFirst,s=float(gl_VertexID/2)/uSeg,sd=float(gl_VertexID%2)*2.-1.;
 // Slots are visited from the far side of the bell toward the viewer.
 float fv=atan(uMed.z-uCam.z,uMed.x-uCam.x)/6.2831853*uCnt,n=mod(floor(fv)+(mod(k,2.)<.5?k*.5:-(k+1.)*.5),uCnt);
 float h=h1(n+uMedB.y*9.),h2=h1(n*1.7+uMedB.y*3.+8.),h3=h1(n*2.3+uMedB.y*5.+2.),v=(n+.5+(h-.5)*.9)/uCnt*6.2831853,ph=uMedB.x;vec3 rt=bell(.97,v,ph,1.);
 // No two alike: many short, a few very long. Each meanders, then coils toward its tip, all in one slow current.
 float L=sel(3.5,3.5,1.7)*(.22+.95*h*h*h+.30*h2),coil=sel(.45,.35,.35)+sel(.75,.65,.65)*h3*h3,S=s*s*(3.-2.*s);vec3 p=rt;
 p.y-=L*(s-.22*h3*s*s*s)-.16*beat(ph-.2-s*.7)*s;p.xz*=mix(1.,sel(.62,.60,.88),S)+.16*sin(s*3.1416)*h2+.10*beat(ph-.14-s*.8)*s;
 float cm=uSp.x,a1=s*mix(2.2+2.6*h2,3.0+.7*h2,cm)*L*.55-uLT*mix(h>.5?.20:.165,.20,cm)+mix(h*6.2831853,1.5*sin(v+uMedB.y*9.)+h*1.3,cm),a2=s*mix(1.8+2.2*h3,2.5+.6*h3,cm)*L*.55-uLT*mix(h2>.5?.175:.215,.175,cm)+mix(h3*6.2831853,1.5*cos(v+uMedB.y*5.)+h3*1.3,cm),me=s*(sel(.20,.16,.16)+sel(.40,.30,.30)*s)*mix(1.,min(L*.55,1.),cm);
 p.xz+=me*vec2(sin(a1)+.35*sin(a1*1.9+2.),cos(a2)+.35*sin(a2*1.7+4.));
 float cr=sel(.016,.012,.012)+sel(.165,.115,.115)*coil*s*s,ca=(4.+8.5*s)*s*L*(h>.3?1.:-1.)+h2*6.2831853-uLT*.31;p.xz+=cr*s*vec2(cos(ca),sin(ca));p.y+=cr*s*.8*sin(ca*.5+h3*6.);
 p.x+=.36*s*s*sin(uLT*.085+uMedB.y*20.)+sel(.02,.22,.22)*s*s;p.z+=.20*s*s*cos(uLT*.065+uMedB.y*11.);
 vec3 W=lean(p,s)*uMed.w+uMed.xyz,c0=vec3(uCam.x,uCam.y*uFlip,uCam.z),view=W-c0;float dist=length(view);view/=dist;
 // The ribbon turns slowly about its own axis, so its width breathes along the length.
 vec3 side=normalize(cross(view,vec3(.05,1.,.02)));
 float wd=sel(.0125,.012,.008)*(1.-s*sel(.94,.80,.80))*(sel(.50,.55,.55)+sel(.8,.9,.9)*h2+1.9*uSp.x*smoothstep(.80,.95,h))*(.72+.28*sin(s*(9.+6.*h)+h*20.-uLT*.12))*uMed.w,mn=dist*uPx*1.25,ww=max(wd,mn);vA=wd/ww;vA*=smoothstep(.12,.42,vA);W+=side*sd*ww;vQ=vec2(s,sd);vD=dist;vY=W.y;vL=smoothstep(-.8,.8,dot(W-uMed.xyz,view)/uMed.w);vA*=mix(1.+.15*uSp.x,sel(.34,.42,.42),vL)*(1.-.35*uSp.x*smoothstep(.80,.95,h));gl_Position=place(W);}`;
SH.tentF = ENV + MEDF + `in vec2 vQ;in float vA,vD,vL,vY;out vec4 o;
// Multisampled edges of a thin ribbon can extrapolate far outside it: clamp, or single pixels flash.
void main(){float s=clamp(vQ.x,0.,1.),e=max(1.-vQ.y*vQ.y,0.),dk=DK();vec3 G=glowC(),W=warmC();float f=1.12*(1.-s)*(1.-s)*(1.+.45*s)*smoothstep(0.,.03,s)*wet(vY);
 float a=.42*(1.+.12*uHero)*e*f*clamp(vA,0.,1.);vec3 lit=mix(body(),W,.15)*lightIn(normalize(uMed.xyz-uCam),vec3(0.,.3,0.))*1.2;
 vec3 em=mix(G,iri(s*.7+uMedB.y*3.),.25)*(.34+1.5*waveAt(1.+s*2.2))*(.05+1.*dk)*(.72+uMedB.w*.26)+mix(W,G,.5)*ansAt(1.+s*2.2)*.55;o=air(tame((lit+em)*mix(vec3(1.),mix(vec3(1.18,1.10,1.02),vec3(.52,.50,.66),clamp(vL,0.,1.)),uSp.x),satK())*a,a*.8,normalize(uMed.xyz-uCam),clamp(vD,distance(uMed.xyz,uCam)-5.*uMed.w,distance(uMed.xyz,uCam)+5.*uMed.w),.8);}`;
// Light spilled into the damp air around a body.
SH.haloV = ENV + MED + `out vec3 vP;out vec2 vQ;void main(){vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec3 c=uMed.xyz+vec3(uTilt.x,1.,uTilt.y)*uMed.w*sel(-1.05,-1.10,-.35);c.xz-=uTilt.xy*uMed.w*sel(-.8,-.8,-.2);
 vec3 r=normalize(cross(c-uCam,vec3(0.,1.,0.)));c+=(r*vQ.x*sel(2.7,2.1,2.6)+vec3(0.,1.,0.)*vQ.y*sel(3.1,3.3,1.9))*uMed.w;vP=c;gl_Position=place(c);}`;
// Where the arms of the small pair touch the sea: a low, broken glow, a little brighter with every stroke. In the mirror image it is a wide warm glow, which the waves carry.
SH.poolV = ENV + MED + `out vec2 vQ;out float vK;void main(){vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec3 c=vec3(uMed.x,0.,uMed.z),v=c-uCam;float D=length(v);vec3 r=normalize(cross(v,vec3(0.,1.,0.)));vK=beat(uMedB.x-.22);
 c+=(r*vQ.x*mix(1.45,1.15,step(uFlip,0.))+vec3(0.,1.,0.)*vQ.y*mix(max(.050,D*uPx*3.2/uMed.w),2.4,step(uFlip,0.)))*uMed.w;gl_Position=uVP*vec4(c,1.);if(uFlip>0.){vec4 k=uVP*vec4(uCam+v*.36,1.);gl_Position.z=k.z/k.w*gl_Position.w;}}`; // it lies on the water: drawn before the far sea, and still behind the arch
SH.poolF = ENV + MEDF + `in vec2 vQ;in float vK;out vec4 o;void main(){float r=length(vQ),t=max(1.-r*r,0.);vec3 W=warmC(),G=glowC();float n=.75+.5*texture(uN2,vec2(vQ.x*.6+uMedB.y,vQ.y*.10+uLT*.01)).r;
 vec3 c=uFlip>0.?mix(W,G,.38+.42*uSp.y)*.17*exp(-r*r*4.5)*(.7+.6*vK)*(.25+1.15*texture(uN2,vec2(vQ.x*1.3+uMedB.y,vQ.y*.22+uLT*.02)).g):mix(W,G,.40+.35*uSp.y)*.19*exp(-dot(vQ,vQ*vec2(5.,2.4)));
 o=vec4(c*t*t*DK()*(1.-mix(.55,.85,step(0.,uFlip))*farN(distance(uMed.xyz,uCam)))*uVis*mix(.55,1.,hazeT(distance(uMed.xyz,uCam))),0.);}`;
// A pocket of still, darker air behind each body keeps its fine threads legible against rings and stars; the glow sits around the bell.
SH.haloF = ENV + MEDF + `in vec3 vP;in vec2 vQ;out vec4 o;void main(){vec2 b=vQ-vec2(0.,dot(uSp,vec3(.34,.34,.18)));float r=dot(b,b)*1.5,g=max(1.-r,0.);g=g*g*g*(.35+.65*exp(-r*7.));
 float e=length(vQ*vec2(1.+.35*max(-vQ.y,0.),1.)),m=smoothstep(1.,.12,e);m*=m*(1.6-.6*m);
 vec3 c=vP-vec3(uCam.x,uCam.y*uFlip,uCam.z);float dist=length(c),T=hazeT(dist);vec3 d=c/dist;float set=exp(-uSun.y*uSun.y*40.)*(1.-uEcl);
 float a=m*mix(.50,1.,uSp.x)*mix(.34,.84,max(DK(),set*.8))*mix(.35,1.,T)*(1.-.85*min(uLift*3.,1.));vec3 air0=pano(normalize(vec3(d.x,max(d.y,.012),d.z)),5.)*mix(vec3(.96),mix(vec3(.40,.43,.52),vec3(.56,.45,.52),set*(1.-uNight)),max(DK(),set));
 o=vec4(air0*a+tame(mix(glowC(),warmC(),.30*exp(-r*14.)),.7)*g*max(DK(),set*.55)*(.040+.010*uMedB.w+.010*uBreath+.030*uAns.z)*T*(1.+1.0*farN(dist)),a)*uVis;}`;

// ---- The leviathan: something enormous, far behind everything, mostly air ----
// uLvA: centre, length. uLvB: heading, strength, roll. uLvP: pitch.
// Five parts, drawn as instances of one tube grid from far to near: 4 its wake, 0 far flipper, 1 flukes, 2 body, 3 near flipper. vI: along, around, part. vB: the place in the body's own frame.
SH.levV = ENV + `uniform mat4 uVP;uniform float uFlip,uLT;uniform vec4 uLvA;uniform vec3 uLvB;uniform float uLvP;uniform vec2 uGridN;centroid out vec3 vN,vW;centroid out vec3 vI,vB;
float T,sg;int pt;
// One slow wave runs the length of the animal and grows toward the tail; L is the distance behind the snout, and may pass 1 for the flukes.
vec3 spine(float L,vec3 p){p.y+=.094*(.07+.93*L*L)*sin(L*4.0-T)-.17*(L-.38)*(L-.38);p.z+=.034*L*L*sin(L*2.4-T*.5);return p;}
// A great whale: a long low head over a deep throat, an arched back with a trace of a fin far down it, a narrow tail stock.
vec3 trunk(float l,float a){float c=cos(a),s=sin(a),L=clamp(l,0.,1.),h0=1.-min(L/.42,1.),h1=1.-min(L/.31,1.),ru=pow(max(1.-h0*h0,1e-5),.76),rl=pow(max(1.-h1*h1,1e-5),.62),tip=sqrt(smoothstep(-.01,.10,1.-L));
 float w=.073*rl*(1.-.82*smoothstep(.32,.96,L)),hu=.056*ru*(1.-.64*smoothstep(.38,.96,L))+.009*exp(-pow((L-.715)/(L<.715?.050:.020),2.))*s*s*s*s*s*s,hl=.098*rl*(1.-.78*smoothstep(.24,.90,L));
 return spine(L,vec3(.42-L,((s>0.?hu:hl)*s)*tip,c*w*tip+c*.0006));}
// Flippers a third of the body long, slim and swept like a scythe: they rise and sink with the stroke, the tip answering late.
vec3 flipper(float u,float a){float k=.5-.5*cos(a),U=clamp(u,0.,1.),e=pow(max(1.-U*U*sqrt(U),1e-5),.80)*(.82+.62*U*(1.-U))*(1.+.035*k*sin(U*37.)*U),ph=(pt==3?-1.48:-.40)+.25*sin(T-.6-U*1.3-k*.4);
 vec3 r=vec3(.118,-.036,.047*sg);float sp=.280*U,cw=.031*e;
 vec3 p=r+vec3(-sp*(.10+.66*U),sp*sin(ph)*(1.-.16*U),sg*sp*cos(ph));vec3 S=normalize(vec3(-.10-1.32*U,sin(ph),sg*cos(ph))),C=normalize(vec3(1.,0.,0.)-S*S.x);if(pt==3)C=C*.940+cross(S,C)*.340;p+=C*cos(a)*cw+cross(S,C)*sin(a)*cw*.17;p.y-=.014*k*U;return spine(.30,p);}
// Flukes from tip to tip in one thin sheet: swept leading edges, a notch between, tips that trail.
vec3 fluke(float u,float a){float v=clamp(u,0.,1.)*2.-1.,av=abs(v),k=.5-.5*cos(a),r=pow(max(1.-av*av,1e-5),.80);
 float lead=.925+.135*pow(av*av+.004,.76),ch=.118*r*(1.-.26*exp(-av*av*60.))+.0008,L=lead+ch*k+.022*av*av*k;
 vec3 p=vec3(.42-L,sin(a)*ch*.05,.245*v*(1.-.10*av*av));p=spine(L,p);p.y+=av*av*.058*sin(2.6-T)+.008*k*av*sin(av*6.-T*2.);return p;}
// What it leaves behind: the air it has stirred, a veil that widens from the flukes and keeps the shape of the last strokes.
vec3 wake(float u,float a){float L=1.02+.62*u,v=cos(a);vec3 p=spine(1.,vec3(.42-1.,0.,0.));return p+vec3(1.-L,.050*sin(4.-T-(L-1.)*7.)-.050*sin(4.-T)-.10*(L-1.),v*(.20+.05*u));}
vec3 f(float l,float a){return pt==2?trunk(l,a):pt==1?fluke(l,a):pt==4?wake(l,a):flipper(l,a);}
void main(){int nx=int(uGridN.x)+1;float l=float(gl_VertexID%nx)/uGridN.x,a=float(gl_VertexID/nx)/uGridN.y*6.2831853,c=cos(uLvB.x),s=sin(uLvB.x);T=uLT*.50;pt=(gl_InstanceID+4)%5;
 sg=dot(vec2(-s,c),uCam.xz-uLvA.xz)>0.?1.:-1.;if(pt==0)sg=-sg;
 if(pt==2)l=l<.12?l*l/.24:(l-.06)/.94;else if(pt==1)l=.5-.5*cos(l*3.14159265);else if(pt!=4)l*=1.6-.6*l;
 float h=pt==2?.004:.012,l0=clamp(l,h+.0005,1.-h-.0005);vec3 p=f(l,a),x=f(l0+h,a)-f(l0-h,a),y=f(l0,a+.03)-f(l0,a-.03),n=normalize(cross(y,x)+vec3(0.,1e-9,0.));mat3 M=mat3(c,0.,s,0.,1.,0.,-s,0.,c);
 // The tail rolls further than the chest, so that the flukes show their breadth.
 float r=uLvB.z*(1.+.55*smoothstep(-.30,-.56,p.x)),cp=cos(uLvP),sp=sin(uLvP);mat3 K=mat3(cp,sp,0.,-sp,cp,0.,0.,0.,1.)*mat3(1.,0.,0.,0.,cos(r),sin(r),0.,-sin(r),cos(r));
 vB=p;vW=M*(K*p)*uLvA.w+uLvA.xyz;vN=M*(K*n);vI=vec3(l,a,float(pt));gl_Position=uVP*vec4(vW.x,vW.y*uFlip,vW.z,1.);}`;
// Real light on real skin, then miles of air in front of it: the sun on the back, the glow of the horizon under the belly, and the sky taking back the rest, first below and toward the tail.
SH.levF = ENV + `centroid in vec3 vN,vW,vI,vB;out vec4 o;uniform float uFlip,uLT,uLvP;uniform vec4 uLvA;uniform vec3 uLvB;
void main(){vec3 q=vW-vec3(uCam.x,uCam.y*uFlip,uCam.z);float dist=length(q),l=clamp(vI.x,0.,1.),a=vI.y,s=sin(a),k=cos(a),T=uLT*.50;vec3 d=q/dist,N=normalize(vN+vec3(0.,1e-5,0.));
 vec3 mist=pano(normalize(vec3(d.x,max(d.y,.03),d.z)),5.),hz=hazeAt(d);float st=min(1.,uLvB.y*1.14);
 if(vI.z>3.5){ // the wake: brighter air in slow strands, gone before its end
  float e=1.-k*k,x=k+.10*sin(l*5.-T),g=e*e*(.42+.58*pow(.5+.5*cos(x*9.+1.2*sin(l*4.-T*.5)),2.)),w=g*smoothstep(0.,.10,l)*pow(1.-l,2.)*.30*st;
  o=vec4(mix(mist,hz,.6)*1.25*w,w*.75);return;}
 if(dot(N,d)>0.)N=-N;
 float nv=abs(dot(N,d)),ppu=uLvA.w/(dist*uPx),al,oc=1.,thin=0.,la=0.;vec3 alb,back=vec3(.046,.112,.225),pale=vec3(.43,.45,.51);
 if(vI.z>1.5){if(vI.z<2.5){
  float cp=cos(uLvP),R=.076*(1.-.74*smoothstep(.30,.93,l))*ppu;vec3 ax=vec3(cos(uLvB.x)*cp,sin(uLvP),sin(uLvB.x)*cp),ar=cross(N,ax);
  // The throat: fine furrows from the chin to the navel, each catching the light on its lower lip.
  float g=a*30.+.9*sin(l*8.-.6)+.5*sin(l*21.+s*6.),w=30./(R*max(nv,.12)),m=smoothstep(1.7,.6,w)*smoothstep(-.10,-.45,s+.10-.5*max(l-.25,0.))*smoothstep(.015,.08,l)*smoothstep(.58,.36,l),fu=pow(.5+.5*cos(g),3.);
  N+=ar*sin(g)*fu*.42*m;oc-=.19*fu*m;
  // Broad folds where the body bends.
  N+=ax*(.050*sin(l*46.+2.2*sin(a*2.+l*5.))+.035*sin(l*83.-1.6*sin(a*3.)))*smoothstep(.20,.55,l)*smoothstep(1.,.80,l)*smoothstep(.03,.10,R/ppu*12.)*smoothstep(8.,22.,R);N=normalize(N);
  // Dark above, pale below, along a wandering line; the skin is never quite one tone.
  float v=s+.12*sin(l*9.+.6)+.05*sin(l*23.+k*3.);alb=mix(back,pale,smoothstep(.12,-.60,v)*smoothstep(.90,.52,l));
  alb*=1.+.07*sin(l*17.+s*4.+1.7*sin(k*3.+l*7.))+.05*sin(l*31.-s*7.+k*2.);
  // Three old scars, long and thin.
  float wd=max(.016,1.2/R);vec3 sc=vec3(a-(.70+.9*l),a-(2.35-1.1*(l-.4)),a-(.10+1.3*(l-.62)));sc=exp(-sc*sc/(wd*wd))*vec3(smoothstep(.34,.42,l)*smoothstep(.60,.48,l),smoothstep(.22,.30,l)*smoothstep(.52,.40,l),smoothstep(.55,.62,l)*smoothstep(.78,.70,l));alb+=.09*(sc.x+sc.y+sc.z)*min(1.,.016*R/.8+.3);
  // Jaw and eye; the jaw and the flipper lay soft shade on what lies under them.
  float ms=-.02-2.1*l+7.5*max(l-.12,0.)*max(l-.12,0.),t=ms-s,jw=smoothstep(.0,.04,l)*smoothstep(.225,.15,l);
  oc*=1.-.44*jw*smoothstep(-.07,.07,t)*exp(-max(t,0.)*6.);oc*=1.-.44*exp(-pow((l-.212)/max(.0065,2.2/ppu),2.)-pow((s+.36)/.060,2.));
  oc*=1.-.42*exp(-pow((l-.35)/.075,2.)-pow((s+.72)/.34,2.));
  la=exp(-pow((l-.30)/.10,2.)-pow((s+.40)/.50,2.))*nv*(.80+.20*sin(T*.5));
  al=smoothstep(0.,min(2.8,.50*R),R*(1.-sqrt(max(1.-min(nv*nv,1.),0.)))+.12*R*nv)*smoothstep(1.,.965,l); // opaque: rings and clouds end at its outline
 }}
 if(vI.z<1.5||vI.z>2.5){
  // Fins: e from the leading edge (0) to the trailing edge (1), t from root to tip.
  float e=.5-.5*k,t=vI.z<1.5&&vI.z>.5?abs(l*2.-1.):l;thin=smoothstep(.15,1.,e*.7+t*.4);
  alb=mix(back,pale,mix(.30,.70,smoothstep(.3,-.4,N.y))*(1.-.25*t));oc=.80+.20*smoothstep(0.,.35,t);
  al=(1.-.16*thin)*smoothstep(0.,.40,1.-abs(k))*smoothstep(1.,.82,t)*smoothstep(.03,.30,nv);if(vI.z<.5||vI.z>2.5)al*=smoothstep(.03,.30,t);
 }
 float up=.5+.5*N.y,nl=dot(N,uSun),sun=smoothstep(-.18,1.,nl)*uSunVis,fr=pow(1.-min(nv,1.),3.);
 vec3 fill=mix(hz*vec3(.43,.56,.82),mix(mist,hz,.30)*.9,smoothstep(.15,.95,up));
 // Low in the bright band it stands as a blue shape against the light; high in the deep sky it is the light one, lit from the sea and the horizon below.
 float E=smoothstep(.08,.22,d.y);vec3 c=alb*mix(vec3(.52,.72,1.),vec3(1.),E)*(uSunCol*mix(.22,.36,E)*sun*mix(1.,oc,.7)+fill*mix(1.15,2.9,smoothstep(.20,.42,d.y))*oc);
 c+=uSunCol*(.010*pow(max(dot(N,normalize(uSun-d)),0.),10.)*sun*smoothstep(1.,.55,vI.z>1.5?l:1.)+thin*.030*vec3(1.05,.74,.80)*smoothstep(.2,-.9,nl)*uSunVis)+(mist*.30+uSunCol*.085*sun*smoothstep(.55,.95,up))*fr*up;
 c+=dot(hz,vec3(.3,.5,.2))*vec3(.62,.24,.22)*la*.52;
 // The air between: thicker with distance, low down and toward the tail.
 float th=.98*exp(-max(dist-2400.,0.)/5200.)*(1.-.42*smoothstep(-.02,-.62,vB.x))*(1.-.40*smoothstep(.03,-.26,vI.z>2.5||vI.z<.5?-.05:vB.y))*mix(1.,.88,thin);
 c=mix(mix(mist,hz,.22*smoothstep(.0,-.3,vB.y)+.10),c,th);al*=st*(1.-.18*smoothstep(-.44,-.70,vB.x));o=vec4(c*al,al);}`;

// ---- The lanterns: a drift of small medusae that surfaces in the night ----
// The same animals as above, drawn from the same code: bell, stomach, arms and tentacles of one body are one mesh, ordered back to front,
// and every body is one instance, so each is finished before a nearer one covers it. World.lanternBodies places them, lanternMesh orders them.
// uBod, four a body: centre and size; stroke, seed, light wave, note glow; lean; teal, presence, glow in the water, tentacle width.
// Widths in pixels come from the size of the body here, not from fwidth: on triangles this small the driver's 2x2 differences would speckle.
{
  const N = 18, un = (s, head) => s.slice(head.length).replace(/^(\/\/.*\n|(?:centroid )?(?:in|out|uniform) [^;]+;)+/, ""), part = (s, head, name, q) => un(s, head).replace("void main()", `void ${name}()`).replace(/^[^\n]*?uniform float uPart;/, "")
    .replace(/\bvQ\b/g, q).replace(/gl_InstanceID/g, "iI").replace(/gl_VertexID/g, "iV"), sharp = s => s.replace(/uPxR\/uMed\.w/g, "uPxR*mix(.34,1.,uSp.y)/uMed.w"), Vh = ENV + MED, Fh = ENV + MEDF;
  SH.bloomV = ENV + MED.replace("uniform vec4 uMed,uMedB,uTilt;uniform vec3 uSp;", "vec4 uMed,uMedB,uTilt;vec3 uSp;").replace("uniform vec2 uGridN;", "vec2 uGridN;") + `
uniform vec4 uBod[${N * 4}],uLm,uLt;uniform float uOff;uniform vec4 uLg;
centroid out vec3 oN,oW,oQ;centroid out vec3 oC;flat out vec4 oA,oB,oK;flat out int oP;
// What trails is drawn together and straightened by every push, and opens again in the glide; the ends answer later. The bodies swim (World.lanternBodies), so this follows their speed.
float flow(float s){return cos(6.2831853*(uMedB.x-.36-.30*s));}
int iV,iI;float uPart,uCnt,uFirst,uSeg,thk;vec3 vN,vW,vP,aQ;vec3 tW;vec2 bQ,hQ,tQ;float vA,vD,vL,vY;
${part(SH.bellV, Vh, "bellM", "bQ")}
${sharp(part(SH.armV, Vh, "armM", "aQ")).replace("-.07*bt*(1.-s);", "-.07*bt*(1.-s);float fw=flow(s);rr*=1.-.26*s*fw;").replace("am*=1.+.55*ak;", "am*=(1.+.55*ak)*(1.-.24*fw);").replace("-s*L+", "-s*L*(1.+.05*fw)+")}
${part(SH.tentV, Vh, "tentM", "tQ").replace("p.xz*=mix(1.,sel(.62,.60,.88),S)", "float fw=flow(s);p.y-=.10*s*fw;p.xz*=mix(1.,sel(.62,.60,.88),S)*(1.-.24*s*fw)").replace("me=s*(", "me=(1.-.22*fw)*s*(").replace("*uMed.w,mn=", "*uMed.w*thk,mn=").replace("gl_Position=place(W)","tW=W;gl_Position=place(W)")}
${part(SH.haloV, Vh, "haloM", "hQ")}
// uLm: where bell, stomach, arms and outer bell begin. uLt: tentacles, joints of each; arms, their width. uLg: grids of bell and stomach.
void main(){int b=(gl_InstanceID+int(uOff+.5))*4,id=gl_VertexID;uMed=uBod[b];uMedB=uBod[b+1];uTilt=uBod[b+2];vec4 K=uBod[b+3];uSp=vec3(1.-K.x,K.x,0.);thk=K.w;
 oA=uMed;oB=uMedB;oK=K;oN=vec3(0.,1.,0.);oW=oQ=oC=vec3(0.);oP=0;iI=0;uFirst=0.;
 if(K.y<.002&&(id<4||id>7)||K.z<.002&&id>3&&id<8){gl_Position=vec4(2.,2.,2.,1.);return;}
 if(id<4){iV=id;haloM();oW=vP;oQ.xy=hQ;}
 else if(id<8){vec2 q=vec2(id&1,(id-4)>>1)*2.-1.;q*=vec2(2.1,1.9);vec3 c=vec3(uMed.x,0.,uMed.z),R=normalize(cross(c-uCam,vec3(0.,1.,0.)));vW=c+(R*q.x+vec3(0.,1.,0.)*q.y)*uMed.w;oP=1;oQ.xy=q;oW=vW;gl_Position=place(vW);}
 else if(id<int(uLm.x)){int n=int(uLt.y)*2;iV=(id-8)%n;iI=(id-8)/n;uCnt=uLt.x;uSeg=uLt.y-1.;tentM();oP=2;oQ.xy=tQ;oW=vec3(vA,vD,vL);oC.y=tW.y;}
 else if(id<int(uLm.y)){iV=id-int(uLm.x);uGridN=uLg.xy;uPart=1.;bellM();oP=3;oN=vN;oW=vW;oQ.xy=bQ;}
 else if(id<int(uLm.z)){iV=id-int(uLm.y);uGridN=uLg.zw;uPart=2.;bellM();oP=4;oN=vN;oW=vW;oQ.xy=bQ;}
 else if(id<int(uLm.w)){uGridN=vec2(uLt.w,floor((uLm.w-uLm.z)/uLt.z/(uLt.w+1.)+.5)-1.);int n=int((uGridN.x+1.)*(uGridN.y+1.));iV=(id-int(uLm.z))%n;iI=(id-int(uLm.z))/n;uCnt=uLt.z;armM();oP=5;oN=vN;oW=vW;oC=aQ;}
 else{iV=id-int(uLm.w);uGridN=uLg.xy;uPart=1.;bellM();oP=6;oN=vN;oW=vW;oQ.xy=bQ;}}`;
  SH.bloomF = ENV + MEDF.replace("uniform vec4 uMed,uMedB;uniform vec3 uSp,uAns;uniform float uFlip,uLT,uVis,", "vec4 uMed,uMedB;vec3 uSp,uAns;float uVis;uniform float uFlip,uLT,") + `
centroid in vec3 oN,oW,oQ;centroid in vec3 oC;flat in vec4 oA,oB,oK;flat in int oP;out vec4 o;
float uPart;vec3 vN,vW,vP,aQ;vec2 bQ,hQ,tQ;float vA,vD,vL,vY;
${sharp(part(SH.bellF, Fh, "bellM", "bQ")).replace(/fwidth\(bQ\.y\)\*8\./g, "(8.*px/(max(u,.12)*(nv+.08)))").replace("fwidth(bQ.x)", "px/(1.4*(nv+.08))").replace("smoothstep(.10,.03,px)", "smoothstep(.034,.012,px)").replace("mix(1.,.72,smoothstep(.009,.020,pr))", "mix(1.12,1.34,smoothstep(.009,.024,pr))").replace("tame(c*1.25,.80)*a,a*", "tame(c*mix(vec3(.80,.68,.60),vec3(1.),uSp.y),.80)*a,a*")}
${sharp(part(SH.armF, Fh, "armM", "aQ")).replace("float a=(1.-exp(-tau))*", "float a=(1.-exp(-tau))*smoothstep(.8,4.2,dot(uSp,vec3(.40,.25,.14))*pow(1.001-s,.75)*uMed.w/(dist*uPx)*nv)*")}
${part(SH.tentF, Fh, "tentM", "tQ").replace("float a=.42*", "float a=.30*")}
${part(SH.haloF, Fh, "haloM", "hQ").replace("float a=m*", "float a=.45*m*").replace("(.040+", "(.068+")}
void main(){uMed=oA;uMedB=oB;uSp=vec3(1.-oK.x,oK.x,0.);uAns=vec3(9.,0.,0.);uVis=oK.y;vN=oN;vW=vP=oW;bQ=hQ=tQ=oQ.xy;aQ=oC;vA=oW.x;vD=oW.y;vL=oW.z;o=vec4(0.);
 // Before it surfaces, a glow gathers in the water: mostly in the mirror image, so the waves carry it, and a breath of it above the waterline.
 if(oP==1){vec2 q=oQ.xy;float f=uFlip<0.?exp(-dot(q,q*vec2(1.6,1.1)))*.55:exp(-dot(q,q*vec2(1.6,9.)))*.16;f*=smoothstep(2.1,1.5,abs(q.x))*smoothstep(1.9,1.3,abs(q.y));o=vec4(mix(glowC(),warmC(),.5)*.8*f*oK.z*hazeT(distance(oW,uCam)),0.);return;}
 bool toward=gl_FrontFacing==(uFlip>0.);if(oP==3&&toward||oP==6&&!toward)discard;
 if(oP==0)haloM();else if(oP==2)tentM();else if(oP==5)armM();else{uPart=oP==4?2.:1.;bellM();}
 // What is still in the water stays there: the body comes up out of it softly.
 o*=smoothstep(-.05,.55,(oP==2?oC.y:oW.y)/uMed.w);}`;
}

// ---- Glowing spores drifting up from the water ----
SH.moteV = ENV + `uniform mat4 uVP;uniform float uPxH,uLT;out float vB,vH,vS;
float h(float n){return fract(sin(n)*43758.5453);}
void main(){float i=float(gl_VertexID);float a=h(i*1.31+.2),b=h(i*2.17+.7),c=h(i*3.71+.1),d=h(i*5.3+.9),e=h(i*.73+.4);float big=step(.965,e),life=fract(c+uLT*floor(4.+8.*d)/1256.63706);
 float r=big>.5?5.+13.*b:4.+82.*b,az=a*6.2831853;vec3 p=vec3(sin(az)*r,.15+life*(3.+20.*d*d)*(big>.5?.45:1.),-cos(az)*r);
 // Two crossed slow eddies, felt alike by neighbours.
 p.x+=2.2*sin(p.z*.17+uLT*.05+p.y*.21)+.9*sin(p.z*.41-uLT*.08+c*2.);p.z+=2.2*sin(p.x*.15-uLT*.045+p.y*.17)+.9*cos(p.x*.37+uLT*.07+d*2.);p.y+=.5*sin(p.x*.23+p.z*.19+uLT*.065);
 p.xz+=uCam.xz;gl_Position=uVP*vec4(p,1.);float ds=max(gl_Position.w,.5);
 // Circle of confusion against a focus at 30 m.
 float core=(.016+.026*d*d)*uPxH/ds,coc=.017*uPxH*abs(1./ds-1./26.),s=min(max(core*2.2,uPxH*.0036)+coc*(big>.5?3.2:1.),uPxH*.026);
 vS=clamp(coc/(core+.5)*.6,0.,1.);gl_PointSize=2.*s+2.;float tw=.5+.5*sin(uLT*(.12+.005*floor(25.*d))+i);
 vB=1.25*min(core*core/(s*s),1.)*min(core*core*1.2,1.)*smoothstep(0.,.16,life)*smoothstep(1.,.60,life)*(.25+.75*tw*tw)*smoothstep(1.5,5.,ds)*smoothstep(95.,55.,ds)*mix(1.,1.5,vS);float sw=sin(p.x*.11+uLT*.03)*sin(p.z*.09-uLT*.025)+.5*sin(p.x*.23-p.z*.19+uLT*.045);vec3 dv=normalize(p-uCam);vB*=smoothstep(.11,.015,dv.y)*smoothstep(.955,.93,dot(dv,uPl)); // they belong to the water, never to the sky
 vB*=.12+.88*smoothstep(-.15,.75,sw)*(1.+.4*h(i*9.1));vH=fract(i*.618034);}`;
SH.moteF = ENV + `in float vB,vH,vS;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float r=length(q);if(r>1.)discard;
 float g=mix(exp(-r*r*5.)*(1.-r*r)*(1.-r*r),smoothstep(1.,.55,r)*(.55+.45*r*r),vS);
 float k=vH;vec3 c=k<.55?vec3(.16,.90,.80):k<.82?vec3(1.,.66,.38):vec3(.95,.45,.62);c=mix(c,iri(k*3.),.12+.18*uDream);
 float dk=clamp(uNight+uEcl*.8,0.,1.);o=vec4(c*g*vB*(.10+.95*dk+uSunVis*.05*(1.-dk))*(1.+uPulse*.5),0.);}`;
