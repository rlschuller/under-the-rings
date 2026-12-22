// GLSL for living things: sky medusae (three species), the far leviathan, and spores.
// Everything is stateless: shapes are functions of a stroke phase and of uLT, a wrapped clock whose
// period is 400*pi seconds, so every angular frequency used with it must be a multiple of .005.
"use strict";
// ---- Sky medusae ----
// uMed: centre, bell size. uMedB: stroke phase, seed, position of the light wave along the body, note glow.
// uTilt: lean (x,z) and how much the trailing parts lag it. uSp: one-hot species (mane, lantern, comb).
const MED = `uniform vec4 uMed,uMedB,uTilt;uniform vec3 uSp;uniform mat4 uVP;uniform float uFlip,uLT;uniform vec2 uGridN;
float h1(float n){return fract(sin(n*12.9898+4.1)*4375.5453);}
float sel(float a,float b,float c){return dot(uSp,vec3(a,b,c));}
// One stroke: draw in, let go, open a little past rest, settle.
float beat(float ph){float f=fract(ph),x=clamp((f-.32)/.68,0.,1.),o=sin(3.14159*clamp((x-.40)/.60,0.,1.));return smoothstep(0.,.32,f)*(1.-smoothstep(0.,.64,x))-.16*o*o;}
// Lean the body; trailing parts (s to 1) relax toward hanging straight and answer late.
vec3 lean(vec3 p,float s){vec2 T=uTilt.xy*(1.-.6*s)-uTilt.zw*s;float c=inversesqrt(1.+dot(T,T));vec3 k=vec3(T.y,0.,-T.x)*c;return p*c+cross(k,p)+k*dot(k,p)/(1.+c);}
// A round dome that turns under at the margin, where a ring of lappets curls in and out by turns.
vec3 bell(float u,float v,float ph,float inner){
 float c=beat(ph-u*.09),k=c-beat(ph-.10-u*.13),sd=uMedB.y*40.,th=u*sel(1.90,1.86,1.66),sn=max(sin(th),1e-4);
 float rim=smoothstep(.62,1.,u),r=sel(1.,.70,1.18)*pow(sn,sel(.94,.80,1.)),y=cos(th)*sel(.80,1.16,.30)+sel(.08,.06,.05)*exp(-u*u*9.);
 r*=1.-sel(.20,.24,.06)*c*u*u-rim*(sel(.02,.02,.01)+sel(.18,.16,.05)*k);y*=1.+sel(.30,.13,.30)*c;
 float n=sel(16.,12.,16.),lap=pow(.501+.499*cos(v*n),.65),cu=sin(v*n*.5+sd)*(.65+.35*sin(v*3.+uLT*.10+sd));
 y-=rim*rim*sel(.12,.10,.035)*lap;r*=1.+rim*rim*(sel(.075,.07,.03)*cu-sel(.05,.05,.02)*(1.-lap));y+=rim*rim*sel(.04,.03,.015)*cu*cu;
 r*=1.+sel(.020,.022,.010)*u*u*cos(v*n);
 y+=u*u*(sel(.06,.02,.075)*sin(v*2.+sd-ph*6.2831853)+sel(.045,.015,.04)*sin(v*3.-sd+uLT*.10));r*=1.+.035*u*sin(v*3.+sd*2.+uLT*.06);
 float j=mix(inner,1.,u*u*u);r*=j;y*=mix(inner*.72,1.,u*u*u);return vec3(cos(v)*r,y,sin(v)*r);}
vec4 place(vec3 W){return uVP*vec4(W.x,W.y*uFlip,W.z,1.);}
`;
// Light and colour shared by every part of the body.
const MEDF = `uniform vec4 uMed,uMedB;uniform vec3 uSp;uniform float uFlip,uLT;uniform sampler2D uN2;
// How much they shine by themselves: rises while the sun is still sinking, so no body dims through sunset.
float DK(){return clamp(max(uNight,smoothstep(.16,-.14,uSun.y))+uEcl*.75,0.,1.);}
// Pastel limit: pull saturation softly under a ceiling, and hold brightness below the giant and the sun.
vec3 tame(vec3 c,float k){float m=max(max(c.r,c.g),max(c.b,1e-5)),n=min(c.r,min(c.g,c.b)),s=(m-n)/m,t=s/pow(1.+pow(s/k,4.),.25);return (m-(m-c)*(t/max(s,1e-4)))/pow(1.+pow(m/.80,3.),.3333);}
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
 return uAmb*(.75+.35*N.y)+uZen*(.6+.7*N.y)*(1.-uNight)+vec3(1.,.66,.48)*(.52*smoothstep(.10,-.03,uSun.y)*smoothstep(-.42,-.02,uSun.y)*(1.-uEcl)+.20*exp(-pow(abs(uSun.y+.035)/.036,2.)))+uSunCol*uSunVis*(.09+.11*max(dot(N,uSun),0.)+.20*pow(s,6.))+uShine*(.5+1.6*g*g*g)+vec3(1.,.50,.26)*uEcl*(.05+.55*pow(g,10.));}
float waveAt(float q){float x=q-uMedB.z;return exp(-x*x*(x>0.?7.:2.2));}
float hazeT(float dist){return 1./(1.+pow(dist/1100.,1.8));}
// Inner light: the stomach is a real lamp. What it reaches falls off with distance; what lies deeper in the body is darker.
vec3 coreP(){return uMed.xyz+vec3(0.,uMed.w*dot(uSp,vec3(.12,.42,.03)),0.);}
float lamp(vec3 W){vec3 q=(W-coreP())/uMed.w;return 1./(1.+7.*dot(q,q));}
float near(vec3 W,vec3 d){return mix(1.18,.40,smoothstep(-.65,.60,dot(W-uMed.xyz,d)/uMed.w));}
// Aerial perspective: light is replaced by the sky's own colour, while the body still hides what is behind it.
vec4 air(vec3 c,float a,vec3 d,float dist,float k){float T=hazeT(dist);a=clamp(a,0.,.98);c=clamp(c,0.,2.);float oa=1.-pow(1.-a,1.2+k*DK());oa*=mix(.80,1.,T);
 return vec4(c*mix(T,1.,.12)+pano(normalize(vec3(d.x,max(d.y*.6,.012),d.z)),5.)*oa*(1.-T),oa);}
`;
SH.bellV = ENV + MED + `uniform float uPart;out vec3 vN,vW;out vec2 vQ;
// The stomach: a small soft cap under the crown; its four petals are drawn as light in the fragment shader.
vec3 organ(float u,float v,float ph){float c=beat(ph-.06),r=u*sel(.56,.38,.52)*(1.-.10*c);return vec3(cos(v)*r,sel(.40,.70,.14)*(1.+.15*c)-u*u*sel(.34,.42,.10),sin(v)*r);}
vec3 f(float u,float v){return uPart>1.5?organ(u,v,uMedB.x):bell(u,v,uMedB.x,uPart>.5?1.:.80);}
void main(){int nx=int(uGridN.x)+1;float v=float(gl_VertexID%nx)/uGridN.x*6.2831853,u=float(gl_VertexID/nx)/uGridN.y;float uu=clamp(u,.012,uPart>1.5?.988:1.);
 vec3 p=f(uu,v),a=f(uu+.008,v)-f(uu-.008,v),b=f(uu,v+.015)-f(uu,v-.015);if(u<.001)p=f(.0005,0.);
 vN=lean(normalize(cross(b,a)+vec3(0.,1e-7,0.)),0.);vW=lean(p,0.)*uMed.w+uMed.xyz;vQ=vec2(u,v);gl_Position=place(vW);}`;
SH.bellF = ENV + MEDF + `in vec3 vN,vW;in vec2 vQ;out vec4 o;uniform float uPart;
void main(){vec3 c0=vec3(uCam.x,uCam.y*uFlip,uCam.z),d=vW-c0;float dist=length(d);d/=dist;vec3 N=normalize(vN+vec3(0.,1e-5,0.));float nv=abs(dot(N,d)),u=clamp(vQ.x,0.,1.),v=vQ.y,vt=v/6.2831853;
 float dk=DK(),gl=uMedB.w,px=dist*uPx/uMed.w;vec3 B=body(),G=glowC(),W=warmC();if(dot(N,d)>0.)N=-N;
 float n1=texture(uN2,vec2(vt*3.+uMedB.y,u*.55)).r,n2=texture(uN2,vec2(vt*6.,u*.8+uMedB.y)).g;
 if(uPart>1.5){// Each petal is a frilled horseshoe of light, brightest along its fold, with no outline anywhere.
  float far=smoothstep(.009,.020,px),ang=(fract(v/1.5707963+.28+atan(uMed.z,uMed.x)/1.5707963)-.5)*1.5707963;vec2 q=u*vec2(cos(ang),sin(ang))-vec2(.54,0.);
  float t=atan(q.y,q.x+1e-4),D=length(q)+(1.-far)*.020*sin(t*9.+n1*4.),z=(D-.23)/mix(.10,.16,far),loop=exp(-z*z)*(.55+.45*smoothstep(-1.,.1,cos(t))),I=loop+.50*smoothstep(.40,.0,D)+.30*exp(-u*u*6.);
  I*=smoothstep(1.,.70,u)*(.75+.5*n2);float a=(1.-exp(-I*.85))*smoothstep(0.,.30,nv);
  vec3 c=mix(W*vec3(1.10,.72,.60),W*vec3(1.12,.96,.74),clamp(loop,0.,1.))*(lightIn(d,N)*.5+(.40+.70*dk)*(.85+.25*uBreath+gl*.3));o=air(tame(c*1.25,.80)*a,a*mix(.62,.50,far),d,dist,.4);return;}
 float w=v+(n1-.5)*.10,soft=smoothstep(.04,.55,nv)*(1.-.85*smoothstep(.955,1.,u)),thick=mix(.85,.30,smoothstep(0.,.9,u));
 // Fibres: broad pigment rays, fine canals, faint muscle rings. Each fades out before it gets thinner than a pixel.
 float fine=smoothstep(.10,.03,px),rays=.5+.5*cos(w*dot(uSp,vec3(8.,16.,24.))),can=pow(.5+.5*cos(w*dot(uSp,vec3(48.,48.,24.))),6.);
 float pig=smoothstep(.25,.85,rays*.55+n1*.75)*smoothstep(.08,.45,u);
 float tau=(uPart>.5?.32:.26)*(thick+.55*pig+can*.30*fine*smoothstep(.15,.6,u)+smoothstep(.86,1.,u)*.7)/(nv+.16)*(.65+.7*n2);
 float a=(1.-exp(-tau))*soft;
 float film=.5+.5*uDream;vec3 ir=iri(nv*1.1+u*.45+uMedB.y*3.+n1*.35);
 vec3 al=mix(B,B*B*vec3(1.15,1.,1.1),pig*.7);al=mix(al,W,exp(-u*u*9.)*.35);float irk=dot(uSp,vec3(.45,1.,1.));al=mix(al,ir,.20*film*irk);
 vec3 lit=al*lightIn(d,N)*(1.05-.35*pig);
 // Its own light: a warm heart shining up into the crown, colour toward the hem, the travelling wave.
 float heart=exp(-u*u*5.),hem=smoothstep(.80,1.,u),wv=waveAt(u);
 vec3 e=G*(.03+.16*a+pig*.13+can*.09*fine)*(1.-.45*heart)+W*W*heart*.26+mix(G,ir,.5*irk)*hem*.26+mix(G,ir,irk)*film*(1.-nv)*(1.-nv)*.20;
 e+=mix(G,vec3(.9,.95,.9),.25)*wv*(.22+.30*can+.25*pig);
 if(uSp.z>.5){float rb=mix(pow(.5+.5*cos(v*12.),14.),.21,smoothstep(.012,.05,px)),run=.5+.5*sin(u*11.-uLT*.45+1.5707963*floor(vt*12.+.5));rb*=smoothstep(.10,.3,u)*mix(1.,.6,smoothstep(.06,.12,px));
  e+=iri(u*.9-uLT*.1/6.2831853+vt)*rb*(.10+1.05*run*run*run)*(uPart>.5?1.:.2);a=min(a+rb*.10,1.);}
 e*=(.11+.95*dk)*(.72+gl*.26+.12*uBreath)*(uPart>.5?1.:.7)*soft;float far=gl_FrontFacing==(uFlip>0.)?1.:.52;
 vec3 qc=coreP()-c0;float bl=length(cross(d,qc))/uMed.w;vec3 thru=W*vec3(1.,.86,.72)*(exp(-bl*bl*9.)*.50+lamp(vW)*.16)*(.16+.60*dk)*(.85+.2*uBreath+gl*.3);e+=thru*soft;
 o=air(tame((lit*a+e*(.25+.75*a))*mix(1.,far,.8)*(1.62-.74*pig)*mix(1.,.72,smoothstep(.009,.020,px))*mix(1.12,.80,smoothstep(.2,.9,nv)),satK()),a*.90,d,dist,1.5);}`;
// Oral arms and veils: ruffled sheets, far richer along their free edges than at the root.
SH.armV = ENV + MED + `uniform float uCnt;out vec3 vN,vW;out vec3 vQ;
vec3 arm(float w,float s,float n){float fine=1.-.75*smoothstep(.009,.022,distance(uMed.xyz,uCam)*uPx/uMed.w),v=(n+.5)/uCnt*6.2831853+uMedB.y*7.,h=h1(n+uMedB.y*31.),ph=uMedB.x,aw=abs(w);float L=sel(3.0,4.3,1.35)*(.72+.45*h);
 float bt=beat(ph-.16-s*.55),rr=sel(.26,.10,.09)+sel(.62,.22,.10)*s*(1.-s*.55)-.07*bt*(1.-s);
 vec3 p=vec3(cos(v)*rr,sel(.10,.42,.0)-s*L+.13*bt*s,sin(v)*rr);
 float am=s*(.10+.42*s)*sel(1.,1.15,.6);p.x+=am*sin(s*3.8-uLT*.23+v*.35+uMedB.y*9.)+.3*s*s*sin(uLT*.085+uMedB.y*20.);p.z+=am*cos(s*3.3-uLT*.195+h*2.5);
 float W=sel(.56,.25,.14)*smoothstep(-.06,.20,s)*pow(max(1.-s*.97,0.),.75)*(.75+.35*sin(s*7.+n*2.1));
 float g=v+1.2+s*sel(1.6,3.2,2.)+.7*sin(s*2.6-uLT*.11+n*1.7);vec3 A=vec3(cos(g),0.,sin(g)),B=vec3(-A.z,0.,A.x);
 float k=sel(19.,38.,20.),q=s*k+2.2*sin(s*5.+n*1.9)+n*2.4-uLT*.30,rf=fine*pow(aw+1e-5,1.4)*W*sel(.55,.62,.6)*(.55+.45*sin(s*9.+n*2.7+w*1.5-uLT*.09)),sg=w<0.?1.9:0.;
 p+=A*w*W+B*(rf*(sin(q+w*1.1+sg)+.45*sin(q*2.+sg*2.+w*2.))+W*.38*sin(w*2.6+s*6.-uLT*.16+n));p.y+=rf*.09*cos(q+w*1.1+sg);return p;}
void main(){int nx=int(uGridN.x)+1;float w=float(gl_VertexID%nx)/uGridN.x*2.-1.,s=float(gl_VertexID/nx)/uGridN.y,n=float(gl_InstanceID);
 vec3 p=arm(w,s,n),a=arm(w+.03,s,n)-arm(w-.03,s,n),b=arm(w,s+.003,n)-arm(w,s-.003,n);
 vN=lean(normalize(cross(a,b)+vec3(1e-7,0.,0.)),s);vW=lean(p,s)*uMed.w+uMed.xyz;vQ=vec3(w,s,n);gl_Position=place(vW);}`;
SH.armF = ENV + MEDF + `in vec3 vN,vW,vQ;out vec4 o;
void main(){vec3 d=vW-vec3(uCam.x,uCam.y*uFlip,uCam.z);float dist=length(d);d/=dist;vec3 N=normalize(vN+vec3(0.,1e-5,0.));float nv=abs(dot(N,d)),w=min(abs(vQ.x),1.),s=clamp(vQ.y,0.,1.);float dk=DK(),far=smoothstep(.009,.022,dist*uPx/uMed.w);
 vec2 q=vec2(vQ.x*.16+vQ.z*.37,s*dot(uSp,vec3(1.1,1.8,.7)));float n1=texture(uN2,q).r,n2=texture(uN2,q*2.7+.3).b;
 float st=texture(uN2,vec2(vQ.x*.20+vQ.z*.37,s*.22)).a*.7+texture(uN2,vec2(vQ.x*.45+vQ.z*.21,s*.40)).a*.3;st=smoothstep(.25,.75,st);
 float end=1.-smoothstep(.40,.97,s+(n1-.5)*.30),lace=smoothstep(1.,mix(.66,.30,far),w+(n2-.5)*.16*w),spine=exp(-w*w*16.);
 float tau=(.17+.30*spine*(1.-s)+.22*st)*(1.-.45*s)/(nv+.20);float a=(1.-exp(-tau))*end*lace*smoothstep(0.,mix(.26,.60,far),nv)*smoothstep(0.,mix(.05,.22,far),s)*smoothstep(1.,.88,s);
 vec3 B=veilB(),G=veilG(),W=warmC(),ir=iri(nv*.9+s*.8+w*.3+uMedB.y*3.+.3);float film=.5+.5*uDream;
 vec3 deepB=B*B*vec3(1.,.72,.86);float facing=mix(smoothstep(.10,.85,nv),.5,far*.7),nr=near(vW,d),lm=lamp(vW);
 vec3 al=mix(mix(B,W,.30*(1.-s)),deepB,facing*.45+.25*min(tau,1.));al=mix(al,ir,.14*film);
 float shade=mix(1.28,.42,facing)*(.74+.40*st);vec3 lit=al*lightIn(d,N)*shade;
 // Folds seen edge-on gather light, faces stay clear and deep; the lamp warms whatever hangs close to it.
 vec3 e=mix(mix(W,G,smoothstep(0.,.30,s)),vec3(1.,.70,.66),.25)*(.13+.36*(1.-facing)+.20*smoothstep(.45,.92,w)+.18*spine*(1.-s))+W*vec3(1.,.82,.80)*lm*.95+ir*film*(1.-nv)*.12+mix(G,vec3(1.,.9,.8),.35)*waveAt(1.+s*2.2)*.50;
 e*=(.14+1.0*dk)*(.72+uMedB.w*.26+.12*uBreath)*(.55+.45*shade);float hv=.62+.60*fract(vQ.z*.618+.2);
 o=air(tame((lit+e)*1.42*nr*hv,.68)*a,a*mix(.95,.62,facing),d,dist,.45);}`;
// Marginal tentacles: hair-thin ribbons, never narrower than a pixel or so; thinner ones fade instead.
SH.tentV = ENV + MED + `uniform float uCnt,uFirst,uSeg;out vec2 vQ;out float vA,vD;
void main(){float k=float(gl_InstanceID)+uFirst,s=float(gl_VertexID/2)/uSeg,sd=float(gl_VertexID%2)*2.-1.;
 // Slots are visited from the far side of the bell toward the viewer.
 float fv=atan(uMed.z-uCam.z,uMed.x-uCam.x)/6.2831853*uCnt,n=mod(floor(fv)+(mod(k,2.)<.5?k*.5:-(k+1.)*.5),uCnt);
 float h=h1(n+uMedB.y*9.),h2=h1(n*1.7+uMedB.y*3.+8.),h3=h1(n*2.3+uMedB.y*5.+2.),v=(n+.5+(h-.5)*.9)/uCnt*6.2831853,ph=uMedB.x;vec3 rt=bell(.97,v,ph,1.);
 // No two alike: many short, a few very long. Each meanders, then coils toward its tip, all in one slow current.
 float L=sel(3.5,3.5,1.7)*(.22+.95*h*h*h+.30*h2),coil=.35+.65*h3*h3,S=s*s*(3.-2.*s);vec3 p=rt;
 p.y-=L*(s-.22*h3*s*s*s)-.16*beat(ph-.2-s*.7)*s;p.xz*=mix(1.,sel(.62,.60,.88),S)+.16*sin(s*3.1416)*h2+.10*beat(ph-.14-s*.8)*s;
 float a1=s*(2.2+2.6*h2)*L*.55-uLT*(h>.5?.20:.165)+h*6.2831853,a2=s*(1.8+2.2*h3)*L*.55-uLT*(h2>.5?.175:.215)+h3*6.2831853,me=s*(.16+.30*s);
 p.xz+=me*vec2(sin(a1)+.35*sin(a1*1.9+2.),cos(a2)+.35*sin(a2*1.7+4.));
 float cr=.012+.115*coil*s*s,ca=(5.+9.*s)*s*L*(h>.3?1.:-1.)+h2*6.2831853-uLT*.31;p.xz+=cr*s*vec2(cos(ca),sin(ca));p.y+=cr*s*.8*sin(ca*.5+h3*6.);
 p.x+=.36*s*s*sin(uLT*.085+uMedB.y*20.)+.22*s*s;p.z+=.20*s*s*cos(uLT*.065+uMedB.y*11.);
 vec3 W=lean(p,s)*uMed.w+uMed.xyz,c0=vec3(uCam.x,uCam.y*uFlip,uCam.z),view=W-c0;float dist=length(view);view/=dist;
 // The ribbon turns slowly about its own axis, so its width breathes along the length.
 vec3 side=normalize(cross(view,vec3(.05,1.,.02)));
 float wd=sel(.0125,.012,.008)*(1.-s*.80)*(.55+.9*h2)*(.72+.28*sin(s*(9.+6.*h)+h*20.-uLT*.12))*uMed.w,mn=dist*uPx*1.25,ww=max(wd,mn);vA=wd/ww;vA*=smoothstep(.12,.42,vA);W+=side*sd*ww;vQ=vec2(s,sd);vD=dist;vA*=mix(1.,.42,smoothstep(-.7,.7,dot(W-uMed.xyz,view)/uMed.w));gl_Position=place(W);}`;
SH.tentF = ENV + MEDF + `in vec2 vQ;in float vA,vD;out vec4 o;
// Multisampled edges of a thin ribbon can extrapolate far outside it: clamp, or single pixels flash.
void main(){float s=clamp(vQ.x,0.,1.),e=max(1.-vQ.y*vQ.y,0.),dk=DK();vec3 G=glowC(),W=warmC();float f=(1.-s)*(1.-.4*s)*smoothstep(0.,.03,s);
 float a=.42*e*f*clamp(vA,0.,1.);vec3 lit=mix(body(),W,.15)*lightIn(normalize(uMed.xyz-uCam),vec3(0.,.3,0.))*1.2;
 vec3 em=mix(G,iri(s*.7+uMedB.y*3.),.25)*(.34+1.5*waveAt(1.+s*2.2))*(.05+1.*dk)*(.72+uMedB.w*.26);o=air(tame(lit+em,satK())*a,a*.8,normalize(uMed.xyz-uCam),vD,.8);}`;
// Light spilled into the damp air around a body.
SH.haloV = ENV + MED + `out vec3 vP;out vec2 vQ;void main(){vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec3 c=uMed.xyz+vec3(uTilt.x,1.,uTilt.y)*uMed.w*sel(-.35,-.1,-.05);
 vec3 r=normalize(cross(c-uCam,vec3(0.,1.,0.)));c+=(r*vQ.x*sel(2.7,2.2,2.6)+vec3(0.,1.,0.)*vQ.y*sel(2.4,2.6,1.7))*uMed.w;vP=c;gl_Position=place(c);}`;
SH.haloF = ENV + MEDF + `in vec3 vP;in vec2 vQ;out vec4 o;void main(){float r=dot(vQ,vQ),g=max(1.-r,0.);g=g*g*g*(.35+.65*exp(-r*7.));
 vec3 d=normalize(vP-vec3(uCam.x,uCam.y*uFlip,uCam.z));float a=min(g*1.1,.55)*DK();
 o=vec4(pano(vec3(d.x,max(d.y,.012),d.z),4.5)*a+tame(mix(glowC(),warmC(),.30*exp(-r*14.)),.7)*g*DK()*(.036+.010*uMedB.w+.010*uBreath)*hazeT(length(uMed.xyz-uCam)),a);}`;

// ---- The leviathan: something enormous, mostly haze ----
// uLvA: centre, length. uLvB: heading, strength, roll.
SH.levV = ENV + `uniform mat4 uVP;uniform float uFlip,uLT;uniform vec4 uLvA;uniform vec3 uLvB;uniform vec2 uGridN;out vec3 vN,vW;out vec3 vI;
// A slender whale-bodied ray: long swept wings that row in slow time, small pelvic fins, a tail that keeps going.
vec3 f(float l,float a){float c=cos(a),s=sin(a),ac=abs(c),t=uLT*.20,L=clamp(l,0.,1.);
 float w=.086*pow(max(sin(3.14159*pow(L,.60)),0.),.72)*(1.-.80*L)*(1.+.12*smoothstep(.12,.0,L))+.0022,hh=w*(s>0.?.86:1.02);
 float e=ac*ac*ac*ac;e*=e;float fin=.165*smoothstep(.17,.30,L)*smoothstep(.52,.30,L)+.030*smoothstep(.56,.62,L)*smoothstep(.73,.63,L)+.080*smoothstep(.885,.94,L)*smoothstep(1.,.945,L);
 float x=c*w+sign(c)*fin*e,ax=abs(x),y=hh*s*(1.-.8*e*smoothstep(0.,.05,fin))+.055*L*L*sin(L*4.2-t)+.016*sin(L*3.-t+.6)-.02*(1.-L)*(1.-L);
 y+=e*fin*(.50*sin(L*3.-t*1.5-ax*4.)+.05)-ax*ax*1.1;return vec3(.42-L-fin*e*(.45+fin*2.2),y,x);}
void main(){int nx=int(uGridN.x)+1;float l=float(gl_VertexID%nx)/uGridN.x,a=float(gl_VertexID/nx)/uGridN.y*6.2831853;l=l*l*(1.6-.6*l);
 vec3 p=f(l,a),x=f(l+.004,a)-f(l-.004,a),y=f(l,a+.03)-f(l,a-.03),n=normalize(cross(y,x)+vec3(0.,1e-8,0.));float c=cos(uLvB.x),s=sin(uLvB.x);mat3 M=mat3(c,0.,s,0.,1.,0.,-s,0.,c);
 float r=uLvB.z;mat3 K=mat3(1.,0.,0.,0.,cos(r),sin(r),0.,-sin(r),cos(r));vW=M*(K*p)*uLvA.w+uLvA.xyz;vN=M*(K*n);vI=vec3(l,a,0.);gl_Position=uVP*vec4(vW.x,vW.y*uFlip,vW.z,1.);}`;
SH.levF = ENV + `in vec3 vN,vW,vI;out vec4 o;uniform float uFlip,uLT;uniform vec4 uLvA;uniform vec3 uLvB;
void main(){vec3 d=normalize(vW-vec3(uCam.x,uCam.y*uFlip,uCam.z)),N=normalize(vN+vec3(0.,1e-5,0.));float nv=abs(dot(N,d)),dk=clamp(uNight+uEcl*.6,0.,1.),l=vI.x;
 vec3 c=vec3(.20,.27,.31)*(uAmb*(.7+.5*N.y)+uSunCol*uSunVis*.16*max(dot(N,uSun),0.)+uShine*(.5+1.5*max(dot(N,uPl),0.)))+vec3(.006,.014,.018)*(.6+.4*N.y)*dk;
 // Bands of cold light breathing along the flank.
 float s=sin(vI.y),ac=abs(cos(vI.y)),row=exp(-pow(abs(s+.35)*7.,2.))*smoothstep(.985,.93,ac)*(.35+.65*smoothstep(.36,.20,l)+.65*smoothstep(.45,.6,l)),bead=.55+.45*cos(l*210.);bead*=bead;float go=.5+.5*sin(l*9.-uLT*.25);
 c+=mix(vec3(.10,.75,.80),iri(l+.2),.35)*row*bead*go*go*smoothstep(.04,.12,l)*smoothstep(.95,.6,l)*.55*dk;c+=iri(l*.7+nv)*(1.-nv)*(1.-nv)*.035*dk;
 // At night the giant hangs over its back: the upper side takes that light, the belly sinks into the dark.
 if(dot(N,d)>0.)N=-N;float up=smoothstep(-.70,.50,N.y),nt=clamp(max(uNight,uEcl*.9),0.,1.),skin=.82+.18*sin(l*46.+sin(vI.y*3.)*2.)*smoothstep(.95,.5,ac);
 c=mix(c,c*mix(.18,1.,up)+(uShine*vec3(1.90,1.55,1.26)+vec3(.070,.072,.074)*(1.-uEcl*.6))*up*up*skin+(uShine*.8+vec3(.06,.08,.09)+vec3(.55,.24,.13)*uEcl)*pow(1.-nv,2.5)*up,nt);
 c=mix(c,pano(normalize(vec3(d.x,.03,d.z)),5.),mix(.30,.10,nt));float a=uLvB.y*mix(smoothstep(0.,.45,nv)*(1.-.45*smoothstep(.5,1.,l)),smoothstep(0.,.16,nv)*1.12*(1.-.30*smoothstep(.65,1.,l)),nt);a=min(a,.985);o=vec4(c*a,a);}`;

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
