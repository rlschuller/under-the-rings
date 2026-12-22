// GLSL for the monuments: the gate (a broken stone ring with a membrane stretched inside it) and a few distant relics.
// Every monument is a raymarched SDF drawn as one premultiplied layer: stone with analytic edge coverage, plus anything translucent.
"use strict";
const STONE = ENV + `in vec3 vDir;out vec4 o;uniform float uFlip;uniform mat4 uVP;uniform vec3 uGate;uniform float uGateYaw;uniform sampler3D uN3;uniform sampler2D uN2;
float h1(float n){return fract(sin(n*91.17+4.1)*4375.85);}
mat2 r2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
// Trilinear noise at a world frequency, faded out before it can alias.
float n3(vec3 p,float f,float px){return texture(uN3,p*f).x*smoothstep(.45,.12,px*f*16.);}
vec4 n2(vec2 p,float f,float px){return textureLod(uN2,p*f,log2(max(px*f*1024.,1e-3)));}
// Depth for a world point; the mirrored pass flips the point before projecting.
float zAt(vec3 w){vec4 c=uVP*vec4(w.x,w.y*uFlip,w.z,1.);return clamp(c.z/c.w*.5+.5,0.,1.);}
const float FARZ=.9999998;
// Common light rig. al albedo, N normal, flat_ 1 on faces falling to 0 on arrises (keeps them from sparkling), e view ray, ao occlusion, sh sun shadow, wet 0..1
bool gSoft=false;// smooth bodies take the plain horizon colour: the haze beside a low sun would draw hot streaks on them
vec3 stoneLight(vec3 al,vec3 N,float flat_,vec3 e,float ao,float sh,float wet){
 float up=.5+.5*N.y,nv=dot(N,-e),fr=pow(1.-max(nv,0.),4.)*smoothstep(-.02,.14,nv)*flat_;vec3 sky=mix(gSoft?uHor:hazeAt(N+vec3(0.,0.,1e-4)),uZen,.35+.35*N.y);
 vec3 c=al*(mix(uAmb,sky,.55)*(.35+.9*up)*ao);
 c+=al*uSunCol*uSunVis*max(dot(N,uSun),0.)*sh*1.15*mix(.35,1.,flat_);
 c+=al*uShine*(max(dot(N,uPl)*.8+.2,0.)*(4.6+3.6*uNight)+.45+.5*uNight)*ao;
 // grazing light creeping round the silhouette from the sun or the eclipsed limb
 float back=pow(max(dot(e,uSun)*.5+.5,0.),3.);
 c+=(uGlow*.30+uSunCol*uSunVis*.16+vec3(1.,.46,.24)*uEcl*.22)*fr*back*smoothstep(-.35,.6,dot(N,uSun))*ao;
 vec3 R=reflect(e,N);R.y=abs(R.y);c+=pano(normalize(R+vec3(0.,1e-4,0.)),3.)*(fr*.8+.04)*mix(.12,.75,wet)*ao;
 return c;}
vec3 airOver(vec3 c,vec3 w,vec3 ro,vec3 rd,float reach){float d=length(w-ro),y=max(w.y,0.);
 return mix(c,hazeAt(rd),1.-exp(-d/reach*(1.+1.6*exp(-y/16.))));}
`;

SH.gate = STONE + `
const float GR=92.,SEG=24.,ST=6.2831853/SEG,BR=8.5*ST,RI=83.;
vec3 gQ;float gI,gL,gE;// local coordinates, id and looseness of the nearest block
// "The reflection remembers": gW goes 0..1 in the mirrored pass only, and closes the break: the three loose stones
// glide home and their fractures close. Always 0 in the world above.
uniform float uWhole;uniform vec4 uHush;float gW=0.;
float loose(float A){return (1.-smoothstep(.14,.53,abs(A-BR)))*(1.-gW);}
float vou(vec3 p,float id,out vec3 q,out float L,out float E){E=1.;float i=mod(id,SEG),h=h1(i),g=h1(i+40.),A=(id+.5)*ST;q=vec3(0);L=0.;
 // healing: the three loose stones go home one after another
 float hw=i>=7.&&i<=9.?smoothstep((9.-i)*.2,(9.-i)*.2+.6,gW):gW;
 float wA=A-6.2831853*floor(A/6.2831853);if(wA>3.5&&wA<5.9)return 1e3;
 float c=cos(A),s=sin(A);q=vec3(c*p.x+s*p.y-GR,-s*p.x+c*p.y,p.z);
 // Three broken voussoirs still belong to their slots, including their share of the lunar frieze.
 // Drift and turn about the original arc before unrolling it into carving coordinates.
 bool freeBlock=i>=7.&&i<=9.;
 if(freeBlock){float hm=1.-hw;L=.78*hm;float b=sin(uTime*(.021+g*.013)+i*2.3),t=sin(uTime*.018+i*4.);
  vec2 offset=i==7.?vec2(2.,3.8):i==8.?vec2(.8,1.6):vec2(.5,-2.3);
  vec3 tilt=i==7.?vec3(-.035,-.22,-.11):i==8.?vec3(-.31,-.52,.31):vec3(.12,-.19,-.11);
  q-=vec3(offset+vec2(b*1.2,t*.55),t*.8)*hm;tilt=(tilt+vec3(t*.074,b*.10,t*.11))*hm;
  q.xy=r2(tilt.x)*q.xy;q.yz=r2(tilt.y)*q.yz;q.xz=r2(tilt.z)*q.xz;}
 float w=max(q.x+GR,30.),k=q.y/w;q=vec3(length(vec2(w,q.y))-GR,GR*k*(1.-k*k*.333),q.z);
 vec3 bb=vec3(9.2+(h-.5)*.5,GR*ST*.5-.20,7.4+(g-.5)*.5);
 if(freeBlock)bb.y=mix(i==7.?8.5:i==8.?4.2:6.3,bb.y,hw);
 float pan=smoothstep(6.3,5.4,abs(q.x));bb.z-=1.15*pan;bb.x-=1.0*smoothstep(3.4,.6,abs(q.z))*step(q.x,0.);
 vec3 ed=abs(q)-bb;E=smoothstep(-4.,-.3,ed.x+ed.y+ed.z-max(ed.x,max(ed.y,ed.z))-min(ed.x,min(ed.y,ed.z)));
 float d=box(q,bb,.6);
 // Paired fracture planes leave a broad carved face, a sliver of the outer lip and a split wedge.
 if(i==6.)d=max(d,max(q.y+.24*q.x+.23*q.z-7.6,q.y-.42*q.x-10.)*.87-hw*18.);
 if(i==7.){d=max(d,max(q.y-.38*q.x+.28*q.z-7.1,-q.y+.16*q.x-.08*q.z-7.2)*.89-hw*18.);
  d=max(d,(-q.y-.62*q.x+.24*q.z-10.2)*.82-hw*18.);}
 if(i==8.)d=max(d,max(-q.x-.55*q.y-.12*q.z+.2,q.y+.58*q.x-.18*q.z-4.7)*.82-hw*18.);
 if(i==9.)d=max(d,max(q.x-.47*q.y+.32*q.z-6.6,-q.y-.29*q.x-.17*q.z-4.6)*.83-hw*18.);
 if(i==10.)d=max(d,max(-q.y-.34*q.x-.24*q.z-7.7,-q.y+.43*q.x-9.)*.86-hw*18.);
 // each block has lost a corner or two, the loose ones more
 vec3 n=normalize(vec3(h-.5+.01,(g-.5)*1.6,h1(i+7.)-.5));float hc=dot(abs(n),bb);d=max(d,dot(q,n)-hc*(.97-.20*L*g+hw));
 n=normalize(vec3(g-.5,.6*sign(h-.5),(h1(i+3.)-.5)*.9));hc=dot(abs(n),bb);d=max(d,dot(q,n)-hc*(.98-.2*L*h+hw));
 return d;}
float map(vec3 p){float a=atan(p.y,p.x),id=floor(a/ST),r=length(p.xy);float D=max(11.,abs(r-GR)*.7);gI=-1.;gL=0.;gE=1.;gQ=p;float side=fract(a/ST)<.5?-1.:1.;
 for(int j=0;j<2;j++){float k=j==0?0.:side;vec3 q;float L,E,d=vou(p,id+k,q,L,E);if(d<D){D=d;gE=E;gQ=q;gI=mod(id+k,SEG);gL=L;}}
 // a solid core behind the joints, so seams read as dark lines and never as slits of sky
 float da=abs(a-(a<-1.?-6.2831853:0.)-BR),core=max(abs(r-GR)-7.9,abs(p.z)-5.5);
 core=max(core,(.49-.6*gW-da)*GR)+1.6*(1.-gW)*(1.-smoothstep(.60,.75,da)); // inset at the fractured ends
 if(core<D){D=core;gQ=p;gI=200.;gL=0.;gE=0.;}
 return D;}
// Carving that belongs to the ring, not to its blocks: channels running the whole way round, and between them a procession of moons,
// waxing and waning with the angle. a: arc length along the ring, x: radial offset. Returns groove depth 0..1.
float carve(float a,float x,float px,out float moon){float f=max(px*.8,.12),w=.34,D=min(abs(abs(x)-4.5),abs(x-3.3));
 float c=floor(a/8.03+.5),ph=c*.2618;vec2 q=vec2(a-c*8.03,x+.55);float R=2.35,disc=length(q)-R;
 float cres=length(q-vec2(sin(ph)*R*1.55,0.))-R*1.12;moon=cos(ph)>.92?disc:max(disc,-cres);
 float g=smoothstep(w+f,max(w-f,-.1),D)*min(1.,1.6*w/f);moon=smoothstep(f,-f,moon)*smoothstep(1.9,.8,px);return max(g,moon*.8);}
float gPx;
float mapN(vec3 p){float d=map(p);if(d>2.8)return d-1.4;vec3 q=gQ+gI*13.7;
 float a=n3(q,.0085,gPx),b=n3(q*vec3(1.6,1.,1.),.031,gPx),c=n3(q,.115,gPx);
 float st=n3(vec3(q.x*.5,q.y*.5,q.z*1.6),.055,gPx);
 return d+a*1.0+max(b+.05,0.)*mix(.25,2.2,gE)+st*.3+c*mix(.22,.5,gE);}
float mapF(vec3 p){float d=mapN(p);if(uFlip>0.&&gI<50.&&gI>-.5&&d<3.){float mo;d+=carve(gQ.y+(gI+.5)*ST*GR,gQ.x,gPx,mo)*.6*smoothstep(4.8,5.4,abs(gQ.z));}return d;}

// --- what the membrane shows: the same arch on another sea, and through it another, for ever. One shared horizon; the way in
// drifts off to one side, and it is deep dusk near us and light only at the far end ---
// The horizon in there is the horizon out here: VP.y is our own eye height, set in main().
vec2 VP=vec2(.36,.053);const float SC=.42,WL=.012;
// sky (T) and horizon (H) of the n-th place: its own hour, leaning to the hour outside (gold in the eclipse, rose at dusk, petrol at night)
void hour(float n,out vec3 T,out vec3 H){vec3 w=.5+.5*cos(n*1.35+vec3(0.,2.1,4.2));w*=w;w/=w.x+w.y+w.z;
 vec3 h=w.x*vec3(.27,.120,.125)+w.y*vec3(.050,.175,.195)+w.z*vec3(.27,.175,.105),t=w.x*vec3(.026,.022,.048)+w.y*vec3(.006,.034,.050)+w.z*vec3(.030,.024,.042);
 float du=clamp(4.*uNight*(1.-uNight),0.,1.),nt=uNight*(1.-du);
 vec3 ph=uEcl*vec3(.30,.165,.10)+du*vec3(.28,.125,.120)+nt*vec3(.045,.150,.175);float k=.62*clamp(uEcl+du+nt,0.,1.);
 H=mix(h,ph/max(uEcl+du+nt,1.),k);T=mix(t,vec3(.008,.024,.040),k*.6);}
// s: scale of the arch we are looking through, 1 at the gate itself and shrinking towards the light
vec3 place(float n,vec2 x,float px,float s){vec3 T,H;hour(n,T,H);float v=(x.y-VP.y)/max(s,.06),far=smoothstep(.75,.06,s);
 H*=mix(.30,1.35,far);H=mix(H,vec3(.40,.245,.130),.80*smoothstep(.30,.05,s));T=mix(T*.9,mix(T*1.6,H*.45,.5),far);
 vec3 c=mix(H,T,1.-exp(-abs(v)*2.4));
 if(v>.02)return c;
 // the sea takes the sky's colour at the horizon, deepens towards us, and carries slow broad ripples
 float dp=max(-v,0.);vec3 pet=mix(vec3(.010,.031,.038)+T*.2,H*.45,far),sea=mix(mix(H,pet,.35),pet,1.-exp(-dp*11.));sea=mix(sea,vec3(.004,.013,.018)+T*.12,1.-exp(-dp*3.2));
 float rp=textureLod(uN2,vec2(x.x*.10/(dp+.05),.09/(dp+.05)+uTime*.0022),2.).g-.5;sea*=1.+rp*.9*smoothstep(0.,.10,dp);float gl=texture(uN2,vec2((x.x-VP.x)*.5/(.03-min(v,0.)),.05/(.02-min(v,0.))+uTime*.0035)).r;
 sea+=vec3(.26,.17,.10)*smoothstep(.45,.75,gl)*exp(-pow((x.x-VP.x)/(.03+.22*max(-v,0.)*s),2.))*smoothstep(.9,.05,-v)*.5;
 return mix(c,sea,smoothstep(px+.006,-px-.012,x.y-VP.y));}
vec4 membrane(vec2 p,float ndv,float px){vec2 u=p/RI;float r=length(u);if(r>1.05)return vec4(0);px/=RI;float t=uTime,dk=clamp(uNight+uEcl*.65,0.,1.);
 float gap=loose(atan(u.y,u.x+1e-5));
 // thin clear film gathered along the inner rim; by day this is all there is
 float rimf=smoothstep(.86,.97,r)*smoothstep(1.015,.98,r)*(1.-.8*gap);if(dk<.004&&rimf<=0.)return vec4(0);
 vec3 g=texture(uN3,vec3(u*.17,t*.0016)).xyz,g2=texture(uN3,vec3(u*.46+g.yz*.12,t*.0027+.4)).xyz;float th=g.x*1.1+g2.x*.45;
 vec3 film=max(iri(th*.5+r*.5+.1),0.);film=mix(film,vec3(dot(film,vec3(.3,.5,.2))),.5);film*=rimf*(dot(uAmb+uZen,vec3(.2,.4,.2))*.22*(1.-dk)+.010*dk)*(1.+.35*uPulse);
 if(dk<.004)return vec4(film,rimf*.05);
 float edge=smoothstep(1.015,.965-.04*gap,r+th*.05*gap+gap*.03);
 vec2 x=u+(g.yz*.030+g2.yz*.012)*(.35+.7*uDream)*smoothstep(.05,.9,length(u-VP));x=VP+(x-VP)*(1.+.045*(.5-uBreath));
 float z=t/95.,n=floor(z);z-=n;
 vec3 c=vec3(0);float nn=n,ss=1.;bool due=true;// a place is only painted once we know the next arch does not cover it
 // ri: inner edge of the stone; we stand off its axis, so the thickness of the left side shows. nr: 0 as an arch reaches the ring
 // itself, where it hands over to the next one: everything of it that shows must be gone by then, or the picture jumps every 95 s
 int K=uFlip<0.?3:4;for(int k=0;k<K;k++){float s=pow(SC,float(k)+1.-z),wl=VP.y-(VP.y-WL)*s;vec2 q=x;float m=1.;
  if(q.y<wl){float dy=wl-q.y;q.y=wl+dy;q.x+=(texture(uN2,vec2(q.x*.8,dy*3./s-t*.004)).r-.5)*.5*min(dy,s*.4);m=.34*exp(-dy/s*2.6);}
  q=(q-VP*(1.-s))/s;float rr=length(q);if(rr>1.4)break;float f=max(px/s,.010),an,ga,w,nr=smoothstep(1.,.90,s),ri=1.-.085*nr*max(-q.x/max(rr,.01),0.);if(rr<ri-f&&m>=1.){nn=n+float(k)+1.;ss=s;due=true;continue;}
  if(due){c=place(nn,x,px,ss);due=false;}an=atan(q.y,q.x+1e-5);ga=loose(an);w=mix(1.19,1.01,ga*ga);
  float ring=smoothstep(ri-f,ri+f,rr)*smoothstep(w+f,w-f,rr)*(1.-ga*.8)*nr,sof=smoothstep(1.+f,1.-f,rr);
  if(ring*m>.004){vec3 T,H,T1,H1;hour(n+float(k),T,H);hour(n+float(k)+1.,T1,H1);
   // the same carved ring, further off: blocks, moons and channels, its inner face lit by the place beyond, sinking into that place's haze
   float mo=0.,cv=0.,pu=px/s*RI,jt=an/ST;jt=abs(fract(jt)-.5)*ST*GR;if(k<2)cv=carve(an*GR,rr*RI-GR,pu,mo);
   float tn=.75+.5*h1(floor(an/ST)+3.)*smoothstep(3.,.8,pu);
   vec3 st=(T*.8+H*.09+vec3(.008))*tn*(1.-.55*smoothstep(12.045-max(.25,pu*.8),12.045,jt)*smoothstep(3.,1.,pu));
   st+=(H1*.16+vec3(.030,.018,.010))*exp(-max(rr-1.,0.)*42.);st*=1.-.35*max(cv-mo,0.);st+=mix(H1,vec3(.10,.42,.38),.6)*(cv*.10+mo*.10);
   st=mix(st,vec3(dot(st,vec3(.3,.5,.2)))*vec3(1.12,1.,.90),.55)*.36;st+=sof*(H1*.13+vec3(.030,.019,.011))*(.4+.6*smoothstep(ri-.01,1.,rr))*tn;
   c=mix(c,mix(st,mix(H,c,.6)*.62,.03+.36*smoothstep(.8,.06,s)),ring*.99*m);}
  c=mix(c,place(n+float(k)+1.,x,px,s),smoothstep(ri+f,ri-f,rr)*m);}
 if(due)c=place(nn,x,px,ss);
 // the marbling of the film itself, broad and faint, away from the light
 float mar=.5+.5*sin(th*9.-t*.045);c*=1.+(mar-.5)*(.18+.30*uDream)*smoothstep(.15,.8,length(u-VP));
 // opaque enough in the dark that no star shows through
 float a=edge*smoothstep(0.,.75,dk)*.985;
 return vec4(c*a*(.94+.12*uBreath+.28*uPulse)*1.15+film,max(a,rimf*.05));}
vec3 glowTint(){vec3 T,H;hour(floor(uTime/95.)+1.,T,H);float f=fract(uTime/95.);vec3 T2,H2;hour(floor(uTime/95.)+2.,T2,H2);return mix(mix(H,H2,f*f*(3.-2.*f)),vec3(.42,.27,.17),.55);}
float gSh=-1.,gAo=1.;// sun shadow and occlusion, traced once per pixel and shared by its sub-samples
// One ray against the stone: premultiplied colour, and the distance it was found at. sc: footprint of the ray in pixels.
uniform vec3 uR,uU;
vec4 stone(vec3 ro,mat3 M,vec3 p0,vec3 r,float t0,float e,float sc,out float t){bool lo=uFlip<0.;float cov=0.,mc=1e9,tc=t0;int N=lo?24:56;gPx=uPx*t0*sc;t=t0;
 for(int i=0;i<N;i++){float d=mapN(p0+r*t),c=d/(uPx*t*sc);if(c<mc){mc=c;tc=t;}if(c<.05){cov=1.;break;}t+=d*.82;if(t>e)break;}
 if(cov<.5){cov=smoothstep(1.75,.05,mc);t=tc;}if(cov<=0.)return vec4(0);
 vec3 rd=M*r,p=p0+r*t,wp=M*p+uGate;float px=uPx*t;gPx=px*(lo?2.:1.);float eps=max(.18,px*.6);vec2 k=vec2(1,-1)*eps;
  vec3 n=k.xyy*mapF(p+k.xyy)+k.yyx*mapF(p+k.yyx)+k.yxy*mapF(p+k.yxy)+k.xxx*mapF(p+k.xxx)+1e-6;float fl=smoothstep(.86,.985,length(n)/(4.*eps*eps));n=normalize(n);
  mapN(p);vec3 lq=gQ;float id=gI,L=gL;
  if(gSh<0.){gAo=lo?.8:clamp(.25+.3*mapN(p+n*2.5)/2.5+.45*mapN(p+n*8.)/8.,.12,1.);
  vec3 Ls=transpose(M)*uSun;float sh=1.;if(uSunVis>.01&&!lo){float s=1.5;for(int i=0;i<11;i++){float d=mapN(p+Ls*s);sh=min(sh,d*8./s);s+=clamp(d,1.8,18.);if(sh<.01||s>150.)break;}sh=clamp(sh,0.,1.);}gSh=sh;}float ao=gAo,sh=gSh;
  vec3 Nw=M*n;vec3 fq=lq+id*13.7;
  // stone: dark basalt, paler where weather has bleached the skin, bedding planes, hairline fractures, drip stains
  float w1=n3(fq,.011,gPx),w2=n3(fq,.06,gPx),bed=n3(vec3(fq.x*.7+fq.y*.25,fq.y*.35,fq.z*.5),.045,gPx);vec2 fc=abs(n.z)>.6?fq.yx:fq.yz;
  float crk=n2(fc,.0085,gPx).b;crk=smoothstep(.80,.93,crk)*smoothstep(1.6,.5,gPx);
  float drip=n2(vec2(p.x+p.z*.7,p.y*.07),.012,gPx).g;
  vec3 al=mix(vec3(.045,.048,.058),vec3(.185,.170,.165),smoothstep(-.30,.45,w1+w2*.6+bed*.45));
  al*=mix(.62,1.12,smoothstep(.35,.6,drip));al*=1.-.65*crk;al=mix(al,al*vec3(.55,.85,.80),smoothstep(.1,.4,w2)*.5);
  float mz=0.,mo=0.;if(id<50.&&id>-.5){float f=smoothstep(4.6,5.4,abs(lq.z));mz=carve(lq.y+(id+.5)*ST*GR,lq.x,gPx,mo)*f;mo*=f;}al*=1.-.45*mz;
  // tide line and the living crust above it
  float y=wp.y+w2*5.+w1*4.,wet=smoothstep(9.,3.,y);al*=mix(1.,.34,wet);
  float moss=smoothstep(17.,5.,y)*smoothstep(-.02,.30,n3(fq+5.,.05,gPx)+n3(fq,.16,gPx)*.5+.12*n.y);al=mix(al,vec3(.045,.085,.060),moss*.75);
  vec3 c=stoneLight(al,Nw,fl,rd,ao,sh,wet);
  float dk=clamp(uNight+uEcl*.6,0.,1.);
  // the portal lights the inside of the ring
  vec3 toC=normalize(vec3(-p.xy,-p.z*.6)+vec3(0.,20.,0.)+1e-4);vec3 pc=glowTint();float nearC=smoothstep(135.,70.,length(p.xy));
  c+=al*pc*max(dot(n,toC)*.85+.15,0.)*ao*nearC*(.02+.75*dk)*(.85+.15*uBreath+.3*uPulse);
  // and its far, bright end lies along the water: warm light on whatever stone stands nearest the sea
  vec3 tf=vec3(VP.x*RI*.4,7.,0.)-p;float tl=length(tf);c+=al*vec3(1.,.60,.34)*dk*max(dot(n,tf/tl)*.8+.2,0.)*ao*exp(-max(wp.y,0.)/26.)*nearC*(.85+.15*uBreath+.3*uPulse)*.8;
  // light travelling through the carved channels
  float ga=atan(p.y,p.x),run=pow(.5+.5*cos(ga*2.-uTime*.10),5.)*.8+pow(.5+.5*cos(ga*3.+uTime*.061+2.),9.)*.5;
  vec3 lc=mix(vec3(.10,.72,.66),max(iri(ga*.16+.15),0.),.45);
  float seam=exp(-pow(lq.z/1.6,2.))*step(lq.x,-6.)*step(id,50.);
  c+=mix(lc,vec3(.80,.50,.24),.62*gW)*((mz-mo*.8)*.45+mo*.32+seam*.10)*(run*(1.-.4*gW)+.05+1.1*gW)*(1.+.35*uPulse)*(.03+.62*dk)*(1.-.5*L);
  c+=mix(vec3(.03,.42,.40),vec3(.16,.70,.38),w2+.5)*moss*(.008+.11*dk)*(.7+.3*sin(uTime*.21+p.x*.05+w1*6.)+uBass*.4);
  c*=mix(vec3(1.),vec3(1.9,1.5,1.12),gW);c=airOver(c,wp,ro,rd,3800.);return vec4(c,1.)*cov;}

void main(){vec3 rd=normalize(vDir),ro=uCam;rd.y*=uFlip;ro.y*=uFlip;float cy=cos(uGateYaw),sy=sin(uGateYaw);mat3 M=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy),W=transpose(M);
 vec3 r=W*rd,p0=W*(ro-uGate);bool lo=uFlip<0.;gW=lo?smoothstep(0.,1.,uWhole):0.;VP.y=clamp((uCam.y-uGate.y)/RI,.03,.09);
 // bounds: a slab around the ring plane, a cylinder, and the waterline
 float rz=abs(r.z)<1e-4?1e-4:r.z,ta=(-13.5-p0.z)/rz,tb=(13.5-p0.z)/rz,t0=max(min(ta,tb),0.),e=max(ta,tb);
 float A=dot(r.xy,r.xy)+1e-8,B=dot(p0.xy,r.xy),C=dot(p0.xy,p0.xy)-120.*120.,q=B*B-A*C;if(q<0.)discard;q=sqrt(q);t0=max(t0,(-B-q)/A);e=min(e,(-B+q)/A);
 if(ro.y<0.){if(rd.y<=1e-5)discard;t0=max(t0,(-1.-ro.y)/rd.y);}else if(rd.y<-1e-5)e=min(e,(-2.-ro.y)/rd.y);
 if(e<=t0)discard;
 float tm=-p0.z/rz;vec4 mb=vec4(0);if(tm>0.){vec3 pm=p0+r*tm;if(pm.y>-40.)mb=membrane(pm.xy,abs(r.z),uPx*tm*(lo?2.:1.));}
 // the open middle and the sky outside: does the ray's path through the slab stay clear of the annulus the stone lives in?
 vec2 pa=p0.xy+r.xy*t0,pb=p0.xy+r.xy*e,ab=pb-pa;float far2=max(dot(pa,pa),dot(pb,pb)),h=clamp(-dot(pa,ab)/max(dot(ab,ab),1e-6),0.,1.);pa+=ab*h;
 float z=FARZ;o=vec4(0);
 if(far2>79.*79.&&dot(pa,pa)<109.*109.){int NS=lo?1:4;float sc=lo?2.-1.2*uHush.y*smoothstep(-1400.,-100.,uHush.x):.6,zs=0.,w=0.,ns=0.;vec4 o1=vec4(0);
  for(int i=0;i<NS;i++){vec2 j=lo?vec2(0):vec2(i==0?.125:i==1?-.125:i==2?.375:-.375,i==0?-.375:i==1?.375:i==2?.125:-.125);
   vec3 g=uR*j.x+uU*j.y;g.y*=uFlip;float t;vec4 st=stone(ro,M,p0,normalize(r+W*g*uPx),t0,e,sc,t);
   vec4 k=tm<t?mb+st*(1.-mb.a):st+mb*(1.-st.a);o+=k;ns+=1.;if(st.a>.01){zs+=t*st.a;w+=st.a;}
   // two samples that agree are enough: only edges and carving pay for four
   if(i==0)o1=k;else if(i==1){vec4 d=abs(k-o1);if(max(d.x,max(d.y,d.z))<(st.a>.99?.45:.12)*(o1.x+o1.y+o1.z)/3.+.002&&d.a<.01&&(st.a>.99||w<.01))break;}}
  o/=max(ns,1.);if(w>.45*ns)z=zAt(ro+rd*(zs/max(w,1e-3)));}
 else o=mb;
 // below eye level the dark membrane hides the real sea behind it, so it has to hold depth there (and one row above:
 // the sea is multisampled, and its horizon would otherwise show through as a thin dash)
 if(z==FARZ&&!lo&&mb.a>.5&&rd.y<max(.004,uPx*1.5))z=zAt(ro+rd*tm);
 if(o.a<.002)discard;gl_FragDepth=z;}`;

// ---- Relics: other works of the same builders, far off in the directions you only find by turning round ----
// body supplies: const float MOT (0 smooth carved stone .. 1 rough and stained), const vec3 HB (half extents, y = height), float map(vec3), float detail(vec3),
// vec3 skin(p,n,al) albedo, vec3 extra(p,n,al,dk,r) added light (r: view ray), vec4 veil(p0,r) translucent layer behind the stone, vec4 mist(p0,r) one in front
const RELIC = (reach, body) => STONE + `uniform vec3 uR,uU;float gPx;` + body + `
float mapN(vec3 p){float d=map(p);return d>6.?d-2.5:d+detail(p);}
vec4 stone(vec3 ro,mat3 M,vec3 p0,vec3 r,float t0,float e,float sc,out float t){bool lo=uFlip<0.;float cov=0.,mc=1e9,tc=t0;int N=lo?28:52;t=t0;gPx=uPx*t0*sc;
 for(int i=0;i<N;i++){float d=mapN(p0+r*t),c=d/(uPx*t*sc);if(c<mc){mc=c;tc=t;}if(c<.05){cov=1.;break;}t+=d*.8;if(t>e)break;}
 if(cov<.5){cov=smoothstep(1.75,.05,mc);t=tc;}if(cov<=0.)return vec4(0);
 vec3 rd=M*r,p=p0+r*t,wp=M*p+uGate;float eps=max(.2,uPx*t*.7);vec2 k=vec2(1,-1)*eps;
 vec3 n=k.xyy*mapN(p+k.xyy)+k.yyx*mapN(p+k.yyx)+k.yxy*mapN(p+k.yxy)+k.xxx*mapN(p+k.xxx)+1e-6;float fl=smoothstep(.6,.95,length(n)/(4.*eps*eps));n=normalize(n);
 float ao=lo?.8:clamp(.3+.3*mapN(p+n*4.)/4.+.4*mapN(p+n*14.)/14.,.15,1.);
 vec3 Ls=transpose(M)*uSun;float sh=1.;if(uSunVis>.01&&!lo){float s=2.;for(int i=0;i<9;i++){float d=mapN(p+Ls*s);sh=min(sh,d*8./s);s+=clamp(d,4.,34.);if(sh<.01||s>220.)break;}sh=clamp(sh,0.,1.);}
 float w1=n3(p,.0045,gPx),w2=n3(p,.024,gPx),bed=n3(p*vec3(.2,1.,.2),.03,gPx),drip=n2(vec2(p.x+p.z*.7,p.y*.07),.007,gPx).g;
 vec3 al=mix(vec3(.050,.053,.062),vec3(.180,.168,.162),smoothstep(-.55,.60,(w1+w2*.6+bed*.4)*MOT))*mix(1.-.35*MOT,1.+.1*MOT,smoothstep(.35,.6,drip));
 float y=wp.y+w2*6.+w1*4.,wet=smoothstep(10.,3.,y);al*=mix(1.,.36,wet);float moss=smoothstep(20.,5.,y)*smoothstep(0.,.3,n3(p+5.,.03,gPx)+.12*n.y);al=mix(al,vec3(.045,.085,.060),moss*.7);
 al=skin(p,n,al);gSoft=MOT<.5;
 vec3 c=stoneLight(al,M*n,fl,rd,ao,sh,wet);float dk=clamp(uNight+uEcl*.6,0.,1.);
 c+=mix(vec3(.03,.42,.40),vec3(.16,.70,.38),w2+.5)*moss*(.006+.08*dk)*(.7+.3*sin(uTime*.21+p.x*.05));c+=extra(p,n,al,dk,r);
 return vec4(airOver(c,wp,ro,rd,${reach.toFixed(1)}),1.)*cov;}
void main(){vec3 rd=normalize(vDir),ro=uCam;rd.y*=uFlip;ro.y*=uFlip;float cy=cos(uGateYaw),sy=sin(uGateYaw);mat3 M=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy),W=transpose(M);
 vec3 r=W*rd,p0=W*(ro-uGate),iv=1./(sign(r+1e-9)*max(abs(r),vec3(1e-5)));vec3 a=(vec3(-HB.x,-2.,-HB.z)-p0)*iv,b=(HB-p0)*iv,mn=min(a,b),mx=max(a,b);
 float t0=max(max(mn.x,max(mn.y,mn.z)),0.),e=min(mx.x,min(mx.y,mx.z));if(e<=t0)discard;
 bool lo=uFlip<0.;int NS=lo?1:4;float sc=lo?2.:.6,zs=0.,w=0.,ns=0.;vec4 o1=vec4(0);o=vec4(0);
 for(int i=0;i<NS;i++){vec2 j=lo?vec2(0):vec2(i==0?.125:i==1?-.125:i==2?.375:-.375,i==0?-.375:i==1?.375:i==2?.125:-.125);vec3 g=uR*j.x+uU*j.y;g.y*=uFlip;
  float t;vec4 k=stone(ro,M,p0,normalize(r+W*g*uPx),t0,e,sc,t);o+=k;ns+=1.;if(k.a>.01){zs+=t*k.a;w+=k.a;}
  if(i==0)o1=k;else if(i==1){vec4 d=abs(k-o1);if(max(d.x,max(d.y,d.z))<.12*(o1.x+o1.y+o1.z)/3.+.0015&&d.a<.01)break;}}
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

// Someone vast, asleep on their back in the shallows, drawn from one explicit human profile (there is only one place to see it from).
// Stations along the body, in head lengths from the chin (0) to the crown (1):
// top: height of the midline over the water; base: the same without nose, lips and chin; wide: half width; lane: half width of the features.
const SLEEPER = {
  N: 1024, x0: -1.45, x1: 1.09,
  top: [-1.45, -.12, -1.36, .02, -1.24, .125, -1.05, .180, -.80, .215, -.55, .268, -.38, .262, -.18, .218, -.08, .212, -.03, .238, .0, .290, .025, .342, .058, .374, .090, .373, .118, .364, .143, .371, .166, .382, .188, .376, .208, .387, .230, .394, .262, .387, .28, .395, .298, .432, .316, .462, .336, .474, .362, .466, .395, .447, .44, .424, .49, .405, .525, .414, .57, .440, .63, .444, .70, .432, .78, .398, .86, .335, .93, .238, .98, .13, 1.01, .02, 1.04, -.10, 1.09, -.16],
  base: [-1.45, -.12, -1.36, .02, -1.24, .125, -1.05, .180, -.80, .215, -.55, .268, -.38, .262, -.18, .218, -.08, .212, -.03, .238, .0, .285, .03, .338, .07, .360, .2, .364, .3, .372, .42, .390, .49, .396, .57, .433, .63, .441, .70, .432, .78, .398, .86, .335, .93, .238, .98, .13, 1.01, .02, 1.04, -.10, 1.09, -.16],
  wide: [-1.45, .30, -1.1, .50, -.6, .56, -.35, .47, -.18, .25, -.05, .215, .03, .21, .2, .27, .45, .35, .7, .37, .88, .31, .98, .20, 1.09, .10],
  lane: [-1.45, .2, 0, .13, .08, .12, .14, .100, .2, .095, .262, .085, .31, .080, .35, .070, .41, .058, .49, .070, .57, .19, 1.09, .2],
  data() {
    const at = (k, x) => {
      let i = 0; while (i < k.length - 4 && k[i + 2] < x) i += 2;
      const slope = j => j <= 0 || j >= k.length - 2 ? 0 : (k[j + 3] - k[j - 1]) / (k[j + 2] - k[j - 2]);
      const h = k[i + 2] - k[i], t = Math.min(1, Math.max(0, (x - k[i]) / h)), a = 1 - t;
      return k[i + 1] * a * a * (1 + 2 * t) + k[i + 3] * t * t * (3 - 2 * t) + h * slope(i) * t * a * a - h * slope(i + 2) * t * t * a;
    }, d = new Float32Array(this.N * 4);
    for (let i = 0; i < this.N; i++) { const x = this.x0 + (this.x1 - this.x0) * (i + .5) / this.N; d.set([at(this.top, x), at(this.base, x), at(this.wide, x), at(this.lane, x)], i * 4); }
    return d;
  },
};
SH.sleeper = RELIC(3400, `uniform sampler2D uProf;const float MOT=.25;const vec3 HB=vec3(345.,172.,150.);const float U=270.,OX=38.,D=.26;
// head space: the head has rolled a little towards us, the chest lies flat
vec3 hs(vec3 p){vec3 u=vec3((p.x-OX)/U,p.y/U+.012-(uBreath-.5)*.006*smoothstep(-.1,-.5,(p.x-OX)/U),p.z/U);float a=.36*smoothstep(-.25,.05,u.x),c=cos(a),s=sin(a);u.y+=D*(1.-c)*.5;return vec3(u.x,c*u.y+s*u.z,c*u.z-s*u.y);}
float eye(vec3 u,float sx,float sz){vec2 e=vec2((u.x-.478)/sx,(abs(u.z)-.140)/sz);return exp(-dot(e,e));}
float map(vec3 p){vec3 u=hs(p);vec4 k=textureLod(uProf,vec2((u.x+1.45)/2.54,.5),0.);float z=abs(u.z),f=z/k.w;
 float T=mix(k.y,k.x,exp(-f*f))-.046*eye(u,.060,.085)+.036*eye(u,.034,.052);
 vec2 q=vec2((u.y+D)/max(T+D,.02),z/k.z);float l=length(q),d=(l-1.)*min(max(T+D,.02),k.z)*(l>1.3?.72:.50);
 // the side of the face: cheekbone, the hollow under it, and the jaw running back from the chin above the throat
 if(d<.12&&z>.08){float J=.150-.30*u.x;d+=-.026*exp(-pow((u.x-.385)/.085,2.)-pow((u.y-.205)/.060,2.))+.016*exp(-pow((u.x-.235)/.060,2.)-pow((u.y-.190)/.070,2.))
  +.024*smoothstep(.045,-.045,u.y-J)*smoothstep(.62,.40,u.x)*smoothstep(-.08,.16,u.x)-.010*exp(-pow((u.y-J-.03)/.028,2.))*smoothstep(.55,.35,u.x)*smoothstep(-.02,.06,u.x)
  +.006*exp(-pow((u.x-.60)/.05,2.)-pow((u.y-.27)/.06,2.));}
 // the near arm lying along the body: a round shoulder, then a long soft ridge with a faint groove above it
 if(d<.14&&z>.10&&u.x<.0){float a=u.x+.40,sh=exp(-pow(a/.17,2.)-pow((u.y-.10)/.12,2.)),ar=smoothstep(-.22,-.55,u.x)*smoothstep(-1.20,-.75,u.x),yy=.075+.05*sin((u.x+.4)*3.);
  d+=-.022*sh-ar*(.012*exp(-pow((u.y-yy)/.075,2.))-.009*exp(-pow((u.y-yy-.105)/.040,2.)));}
 return d*U;}
float detail(vec3 p){return n3(p,.0055,gPx)*.6+max(n3(p,.018,gPx)+.02,0.)*.25;}
// weathered alabaster: pale, faintly veined, stained where the tide reaches; the mouth and the closed lids are soft lines that turn up at the ends
vec3 skin(vec3 p,vec3 n,vec3 al){vec3 u=hs(p);float z=abs(u.z),b=z-.14;
 float m=.45*exp(-pow((u.x-.188-.8*z*z)/.008,2.))*smoothstep(.10,.05,z),e=.42*exp(-pow((u.x-.446-3.2*b*b)/.012,2.))*smoothstep(.066,.030,abs(b));
 float v=n3(p*vec3(1.,.5,1.)+n3(p,.004,gPx)*60.,.0075,gPx);vec3 c=mix(vec3(.47,.45,.42),vec3(.34,.335,.335),smoothstep(-.1,.35,v)*.7);
 c*=.80-.10*smoothstep(.05,.30,n3(p*vec3(1.,.4,1.)+7.,.02,gPx));c=mix(c,al*1.5+.05,smoothstep(26.,4.,p.y+n3(p,.02,gPx)*22.)*.75);
 float ns=.6*exp(-pow((u.x-.302)/.011,2.)-pow((z-.045)/.018,2.));// nostrils
 return c*(1.-max(max(m,e),ns)*step(0.,u.y));}
// a low warm light creeping over the lids, the nose and the cheek; after dark a thin cool rim draws the profile
vec3 extra(vec3 p,vec3 n,vec3 al,float dk,vec3 r){float x=(p.x-OX)/U,hd=smoothstep(-.25,.10,x);
 vec3 L=normalize(vec3(-.62,.50,.60));float g=max(dot(n,L)*.85+.15,0.),up=clamp(n.y*.5+.5,0.,1.);
 float fr=pow(1.-max(dot(n,-r),0.),3.)*smoothstep(-.1,.5,n.y);
 return al*vec3(1.,.62,.38)*g*g*g*mix(.30,1.,hd)*(.09*(1.-dk)+.24*dk)*(.9+.1*uBreath)+al*vec3(.17,.34,.40)*dk*up*up*.5*mix(.6,1.,hd)+vec3(.30,.46,.50)*fr*dk*.22*mix(.6,1.,hd);}
vec4 veil(vec3 p0,vec3 r){return vec4(0);}
// breath of mist lying on the water in front
vec4 mist(vec3 p0,vec3 r){float rz=abs(r.z)<1e-4?1e-4:r.z,t=(HB.z*.9*sign(p0.z)-p0.z)/rz;if(t<0.)return vec4(0);vec3 q=p0+r*t;float n=textureLod(uN2,vec2(q.x*.0011+uTime*.0009,q.y*.004-uTime*.0004),2.).g;
 float a=exp(-max(q.y,0.)/(9.+34.*smoothstep(.35,.7,n)))*smoothstep(HB.x,HB.x*.62,abs(q.x))*smoothstep(HB.y,HB.y*.6,q.y)*.62;
 return vec4(mix(uHor,uAmb,.5)*mix(1.,.9,uNight)+vec3(.012,.026,.032)*uNight,1.)*a;}
`);
