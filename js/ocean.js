// GLSL for the ocean: FFT wave simulation and surface shading.
"use strict";
// ---- Ocean: spectrum evolution and inverse FFT ----
// The three cascades lie side by side in one 768x256 sheet, so every pass serves all of them at once.
SH.spectrum = `uniform sampler2D uH0;uniform vec3 uLen;uniform float uTime;layout(location=0)out vec4 A;layout(location=1)out vec4 B;
vec2 cm(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}vec2 I(vec2 a){return vec2(-a.y,a.x);}
void main(){ivec2 g=ivec2(gl_FragCoord.xy);int n=textureSize(uH0,0).y;ivec2 c=ivec2(g.x%n,g.y);vec2 m=vec2(c)-vec2(greaterThanEqual(c,ivec2(n/2)))*float(n);
 vec2 k=m*6.2831853/uLen[g.x/n];float l=max(length(k),1e-5),w=sqrt(9.81*l*(1.+l*l*7.5e-5))*(g.x/n==2?.6:g.x/n==1?.85:1.);w=floor(w/.0069813+.5)*.0069813;vec4 h0=texelFetch(uH0,g,0);
 vec2 e=vec2(cos(w*uTime),sin(w*uTime));vec2 h=cm(h0.xy,e)+cm(h0.zw,vec2(e.x,-e.y));vec2 ih=I(h),u=k/l;
 vec2 dx=-ih*u.x,dz=-ih*u.y;vec2 sx=ih*k.x,sz=ih*k.y;vec2 xx=h*k.x*u.x,zz=h*k.y*u.y,xz=h*k.x*u.y;
 A=vec4(dx+I(dz),h+I(xx));B=vec4(sx+I(sz),zz+I(xz));}`;
// Stockham FFT, four inputs at a time, which halves the number of passes. uBand: in the first pass along an axis, waves beyond this
// index are known to be empty and are not read (their texels may hold old data). uTile: which cascade the last pass writes out, else 0.
const FFT = `uniform sampler2D uA,uB;uniform int uNs,uVert,uBand,uTile;
vec4 cm(vec2 w,vec4 b){return vec4(w.x*b.x-w.y*b.y,w.x*b.y+w.y*b.x,w.x*b.z-w.y*b.w,w.x*b.w+w.y*b.z);}
void pass(out vec4 A,out vec4 B){int n=textureSize(uA,0).y;ivec2 g=ivec2(gl_FragCoord.xy)+ivec2(uTile*n,0),c=ivec2(g.x%n,g.y);int o=g.x-c.x,i=uVert==1?c.y:c.x,h=uNs/4,e=(i/uNs)*h+i%h,q=n/4;
 float a=6.2831853*float(i%uNs)/float(uNs);A=vec4(0);B=vec4(0);
 for(int m=0;m<4;m++){int p=e+m*q;if(min(p,n-p)>uBand)continue;ivec2 u=uVert==1?ivec2(g.x,p):ivec2(o+p,c.y);float t=a*float(m);vec2 w=vec2(cos(t),sin(t));A+=cm(w,texelFetch(uA,u,0));B+=cm(w,texelFetch(uB,u,0));}}`;
SH.fft = FFT + `layout(location=0)out vec4 A;layout(location=1)out vec4 B;void main(){pass(A,B);}`;
// The last pass also turns the result into displacement and slopes.
SH.fftEnd = FFT + `layout(location=0)out vec4 D;layout(location=1)out vec4 S;const float CH=1.05;
void main(){vec4 a,b;pass(a,b);
 float jx=1.-CH*a.w,jz=1.-CH*b.z,xz=CH*b.w;D=vec4(CH*a.x,a.z,CH*a.y,jx*jz-xz*xz);S=vec4(b.xy/max(vec2(jx,jz),.35),dot(b.xy,b.xy),a.z);}`;   // w: height, so that light can follow the crests

// ---- Interactive waves ----
// One 128 m patch around the viewer, kept in the frequency domain. Each wavenumber is an oscillator that is rotated
// exactly by its own angular speed, so it is unconditionally stable for any dt, disperses properly and interferes for free.
const OCN = `const float WL=128.;`;
SH.ripStep = OCN + `uniform sampler2D uSt;uniform float uDt;uniform int uDropN;uniform vec4 uDrop[12];layout(location=0)out vec4 st;layout(location=1)out vec4 A;
void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=textureSize(uSt,0);vec2 m=vec2(c)-vec2(greaterThanEqual(c,n/2))*vec2(n);
 vec2 k=m*6.2831853/WL;float l=length(k);vec4 s=texelFetch(uSt,c,0);
 float w=sqrt(2.3*l+.034*l*l*l),a=w*uDt,cs=cos(a),sn=sin(a);
 for(int i=0;i<12;i++){if(i>=uDropN)break;vec4 D=uDrop[i];float q=l*D.z;q*=q;float g=D.w*6.2831853*D.z*D.z/(WL*WL)*q*exp(-.5*q),p=dot(k,D.xy+WL*.5);s.zw+=g*vec2(cos(p),-sin(p));}
 s=vec4(s.xy*cs+s.zw*sn,s.zw*cs-s.xy*sn)*exp(-uDt*(.09+.021*l*l));
 if(l<1e-4||any(isnan(s))||any(isinf(s)))s=vec4(0);
 st=s;vec2 sx=vec2(-s.y,s.x)*k.x,sz=vec2(-s.y,s.x)*k.y,v=s.zw*w;
 A=vec4(s.x-sx.y,s.y+sx.x,sz.x-v.y,sz.y+v.x);}`;                 // two real fields per complex pair: (height, slope x), (slope z, rise speed)
SH.fft1 = `uniform sampler2D uA;uniform int uNs,uVert,uRad;out vec4 A;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);int n=textureSize(uA,0).x,i=uVert==1?c.y:c.x,h=uNs/uRad,e=(i/uNs)*h+i%h,q=n/uRad;
 float a=6.2831853*float(i%uNs)/float(uNs);A=vec4(0);
 for(int m=0;m<8;m++){if(m>=uRad)break;int p=e+m*q;float t=a*float(m);vec2 w=vec2(cos(t),sin(t));vec4 b=texelFetch(uA,uVert==1?ivec2(c.x,p):ivec2(p,c.y),0);
  A+=vec4(w.x*b.x-w.y*b.y,w.x*b.y+w.y*b.x,w.x*b.z-w.y*b.w,w.x*b.w+w.y*b.z);}}`;

// ---- Disturbed plankton: r = fresh glow, g = lingering afterglow, b = colour tag, a = where it was pushed. Carried along by a slow curl flow ----
SH.stir = OCN + `in vec2 vUv;out vec4 o;uniform sampler2D uG,uW,uN2;uniform float uDt,uTime;uniform int uDropN;uniform vec4 uDrop[12];
float psi(vec2 u){return texture(uN2,u*2.+vec2(uTime*.0011,0.)).r+.5*texture(uN2,u*3.+vec2(0.,uTime*.0017)).g;}
void main(){float e=1./128.;vec2 v=vec2(psi(vUv+vec2(0,e))-psi(vUv-vec2(0,e)),psi(vUv-vec2(e,0))-psi(vUv+vec2(e,0)))/(2.*e)*.05;
 vec2 u=vUv-v*uDt*.55/WL,p=1./vec2(textureSize(uG,0));vec4 g=texture(uG,u);
 vec4 b=(texture(uG,u+p*vec2(1.5,.5))+texture(uG,u+p*vec2(-1.5,-.5))+texture(uG,u+p*vec2(-.5,1.5))+texture(uG,u+p*vec2(.5,-1.5)))*.25;
 g=mix(g,b,1.-exp(-uDt*1.1));
 vec4 w=texture(uW,vUv);float en=dot(w.yz,w.yz)*70.+w.w*w.w*9.;float tgt=en/(en+.36);
 vec2 P=(vUv-.5)*WL;float hit=0.,src=0.;for(int i=0;i<12;i++){if(i>=uDropN)break;vec4 D=uDrop[i];vec2 q=P-D.xy;float d2=dot(q,q)/(D.z*D.z);hit+=abs(D.w)*exp(-min(d2/1.6,40.));src=max(src,smoothstep(7.,1.,d2));}
 g.r=g.r*exp(-uDt*.85);g.r+=max(tgt-g.r,0.)*(1.-exp(-uDt*3.5));
 g.g=g.g*exp(-uDt*.062);g.g+=(g.r*.62*uDt+hit*.35)*(1.-clamp(g.g,0.,1.));
 g.b=mix(g.b,clamp(g.r*1.2,0.,1.),1.-exp(-uDt*.6));
 g=clamp(g,0.,1.5);g.a=max(g.a*exp(-uDt*.45),src);o=any(isnan(g))?vec4(0):g;}`;

// ---- Living pattern: Gray-Scott reaction-diffusion whose feed and kill rates wander through the coral, labyrinth and spot regimes ----
SH.reactSeed = `in vec2 vUv;out vec4 o;uniform sampler2D uN2;void main(){float n=texture(uN2,vUv*3.).a*.5+texture(uN2,vUv*2.).r*.5;float s=smoothstep(.54,.60,n);o=vec4(1.-.5*s,.27*s,0.,1.);}`;
SH.react = `in vec2 vUv;out vec4 o;uniform sampler2D uA,uG,uN2;uniform float uClock;uniform vec4 uSeed[3];
vec2 T(ivec2 c,ivec2 d,ivec2 n){return texelFetch(uA,(c+d)&(n-1),0).xy;}   // the size is a power of two
void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=textureSize(uA,0);vec2 a=texelFetch(uA,c,0).xy;
 vec2 L=.2*(T(c,ivec2(1,0),n)+T(c,ivec2(-1,0),n)+T(c,ivec2(0,1),n)+T(c,ivec2(0,-1),n))+.05*(T(c,ivec2(1,1),n)+T(c,ivec2(-1,1),n)+T(c,ivec2(1,-1),n)+T(c,ivec2(-1,-1),n))-a;
 float t=uClock;vec4 m=textureLod(uN2,vUv+vec2(t*.00041,t*.00023),4.),m2=textureLod(uN2,vUv*2.-vec2(t*.00031,-t*.00053),4.);
 float F=mix(.028,.056,smoothstep(.30,.70,m.r+.10*sin(t*.013)));
 float dl=mix(-.0002,.0036,smoothstep(.32,.68,m.g+.08*sin(t*.0091+2.)));     // labyrinth .. coral .. dividing spots
 dl+=.0075*smoothstep(.60,.70,m2.r+.05*sin(t*.017+1.));                       // wandering tides that dissolve the pattern
 float K=(sqrt(F)-2.*F)*.5+dl,r=a.x*a.y*a.y;vec3 g=texture(uG,vUv).rgb;K-=.0022*clamp(g.g,0.,1.);
 a+=vec2(.150*L.x-r+F*(1.-a.x),.075*L.y+r-(F+K)*a.y);
 float ex=g.g>0.?clamp(g.g*1.6,0.,1.)*smoothstep(.56,.66,textureLod(uN2,vUv*6.,2.584963).a)*.010:0.;
 if(uSeed[0].w>0.)for(int i=0;i<3;i++){vec2 q=fract(vUv-uSeed[i].xy+.5)-.5;float z=max(uSeed[i].z,1e-3);ex+=uSeed[i].w*exp(-min(dot(q,q)/(z*z),40.));}
 a=mix(a,vec2(.5,.30),clamp(ex,0.,.5));o=any(isnan(a))?vec4(1.,0.,0.,1.):vec4(clamp(a,0.,1.),0.,1.);}`;
SH.reactPack = `out vec4 o;uniform sampler2D uA;void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=textureSize(uA,0);float s=0.;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=texelFetch(uA,(c+ivec2(x,y))&(n-1),0).y*float((2-abs(x))*(2-abs(y)));s/=16.;
 float v=smoothstep(.06,.34,s);o=vec4(v,4.*v*(1.-v),0.,1.);}`;     // r = body, g = membrane

// ---- Reflection prefilter: the sky (or the mirrored objects) smeared vertically by four widths, one per band of an atlas ----
SH.smear = `in vec2 vUv;out vec4 o;uniform sampler2D uSrc;uniform float uSky,uSpan,uSpanX;
void main(){float b=floor(min(vUv.y*4.,3.999)),y=clamp((vUv.y*4.-b)*(1.+1./127.)-.5/127.,0.,1.),sg=.022*pow(2.2,b);vec4 s=vec4(0);float W=0.;float sz=float(textureSize(uSrc,0).y);
 // For objects the taps sit about one texel apart at the level they read; the sky is smooth enough for fewer, spread over two columns at least, or the columns show in the water. Each is also set a little sideways, so nothing ends in a ruled vertical edge.
 if(uSky>.5)for(int i=0;i<11;i++){float k=(float(i)-5.)/5.*2.4,w=exp(-.5*k*k),hx=float((i*4)%11-5)*max(.068*sg,.0033)/uSpanX;W+=w;
  float e=abs(y*1.3+k*sg);float v=sqrt(e/1.5707963);float rows=sg*.24/(max(v,.05)*3.14159)*sz;s+=w*vec4(textureLod(uSrc,vec2(vUv.x+hx,v),max(log2(rows*1.4),0.)).rgb,1.);}
 else{float l=max(log2(sg/uSpan*.24*sz*1.4),0.);for(int i=0;i<15;i++){float k=(float(i)-7.)/7.*2.4,w=exp(-.5*k*k),hx=float((i*7)%15-7)*.0485714*sg/uSpanX;W+=w;
  float d=k*sg/uSpan;s+=w*textureLod(uSrc,vec2(vUv.x+hx,clamp(y+d,.001,.999)),l);}}
 o=s/W;}`;

const CUB = `// A smooth cubic read of mip level l: no texels show however much it is magnified, for four taps.
vec4 cub(sampler2D s,vec2 uv,float l){vec2 m=vec2(textureSize(s,int(l))),x=uv*m-.5,f=fract(x),b=x-f,a=1.-f,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,g0=a*a*a/6.+w1,g1=1.-g0,h0=(b-.5+w1/g0)/m,h1=(b+1.5+w3/g1)/m;
 return g0.y*(g0.x*textureLod(s,h0,l)+g1.x*textureLod(s,vec2(h1.x,h0.y),l))+g1.y*(g0.x*textureLod(s,vec2(h0.x,h1.y),l)+g1.x*textureLod(s,h1,l));}
`;
// The mirrored sky, softened once here to what calm water near us would leave of it (about .006 rad). So smooth a map shows no texels, and the sea needs one plain tap.
SH.soften = `in vec2 vUv;out vec4 o;uniform sampler2D uSrc;uniform float uLv;
${CUB}void main(){o=cub(uSrc,vUv,uLv);}`;

// ---- Ocean surface ----
const OCS = OCN + `uniform vec3 uLen;uniform float uSea;uniform sampler2D uW;
const mat2 R1=mat2(.8253,.5647,-.5647,.8253),R2=mat2(.3090,-.9511,.9511,.3090);   // each cascade is turned, so tiles never line up
vec4 bicL(sampler2D s,vec2 uv,float n,float l){uv=uv*n-.5;vec2 f=fract(uv),i=uv-f;vec2 a=1.-f,w0=a*a*a/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,w2=1.-w0-w1-w3;
 vec2 g0=w0+w1,g1=w2+w3,h0=(i-.5+w1/g0)/n,h1=(i+1.5+w3/g1)/n;
 return g0.y*(g0.x*textureLod(s,h0,l)+g1.x*textureLod(s,vec2(h1.x,h0.y),l))+g1.y*(g0.x*textureLod(s,vec2(h0.x,h1.y),l)+g1.x*textureLod(s,h1,l));}
vec4 bic(sampler2D s,vec2 uv,float n){return bicL(s,uv,n,0.);}
float near(vec2 p){vec2 q=abs(p)/(WL*.5);return smoothstep(1.,.86,max(q.x,q.y));}
// The hush of totality, and the one long swell that ends it. uHush: x where the swell stands (metres out from the viewer), y how hushed the water
// it has not reached yet is, z height of the swell. The waves keep their own clocks throughout; only their height changes.
uniform vec4 uHush;const vec2 SWD=vec2(-.1987,-.9801);   // points out to sea, a little toward the gate
// The sleeper's dream. uDrm: xy bearing of the closed eye, z how calm the water toward it is, w how far the dream has risen.
uniform vec4 uDrm;
// Distance along the swell's path. The front comes in aslant and is bent by broad lobes, more so further out, so it never draws a ruled line.
float swS(vec2 p){float l=dot(p,vec2(-SWD.y,SWD.x)),r=length(p),a=l/max(r,1.);return dot(p,SWD)+l*.34+(sin(l*.021+1.3)*.6+sin(l*.047+dot(p,SWD)*.012+.4)*.4)*(7.+.16*min(r,400.))+r*.22*sin(a*5.1+.7);}
float drmAt(vec2 p){return uDrm.z<=0.?0.:uDrm.z*smoothstep(.80,.955,dot(p,uDrm.xy)/max(length(p),1.));}
float seaAt(vec2 p){float u=uSea;if(uDrm.z>0.)u=mix(u,min(u,.13),drmAt(p));if(uHush.y<=0.)return u;float s=swS(p);return mix(u,min(u,.055),uHush.y*smoothstep(-.7,1.1,(uHush.x-s)/(60.+.12*abs(uHush.x))));}
// height and its slope along SWD
vec2 swell(vec2 p){if(uHush.z<=0.)return vec2(0);float w=56.+.09*abs(uHush.x),u=(swS(p)-uHush.x)/w;if(abs(u)>3.6)return vec2(0);
 float g=uHush.z*exp(-u*u),h=g*(1.-.35*u*u);return vec2(h,-u*g*(2.7-.70*u*u)/w);}
`;
SH.oceanV = ENV + OCS + `uniform mat4 uVP;uniform sampler2D uD0,uD1,uD2;uniform ivec2 uGrid;uniform vec2 uFan;centroid out vec3 vW;centroid out vec2 vP;centroid out float vH;
void main(){int nx=uGrid.x+1;float a=float(gl_VertexID%nx)/float(uGrid.x)*2.-1.,r=float(gl_VertexID/nx)/float(uGrid.y);
 r=.35*pow(40000.,r);a=uFan.x+a*uFan.y;vec2 p=uCam.xz+vec2(sin(a),-cos(a))*r;vP=p;
 float l=r*.0055;vec3 d=textureLod(uD0,p/uLen.x,max(log2(l*256./uLen.x),0.)).xyz*smoothstep(3500.,500.,r);
 vec3 d1=textureLod(uD1,R1*p/uLen.y,max(log2(l*256./uLen.y),0.)).xyz*smoothstep(500.,80.,r),d2=textureLod(uD2,R2*p/uLen.z,max(log2(l*256./uLen.z),0.)).xyz*smoothstep(70.,12.,r);
 d.xz+=d1.xz*R1+d2.xz*R2;d.y+=d1.y+d2.y;d*=seaAt(p);d.y+=swell(p).x;float n=near(p);if(n>0.)d.y+=textureLod(uW,p/WL+.5,0.).x*n;
 vH=d.y;vW=vec3(p.x+d.x,d.y,p.y+d.z);gl_Position=uVP*vec4(vW,1.);}`;
// Three builds of the same sea. RARE: the events under the water and the hush (what comes often, the far rings, the bloom and the answer to a note, is in all three: skipping it costs nothing); NIGHT: the softer night treatment. World.seaProgram
// picks a build without them only while they would add exactly nothing, so the picture is the same and the common frame is cheaper.
const oceanF = (rare, night) => ENV + OCS + `const bool RARE=${rare},NIGHT=${night};uniform float uDawnL;uniform vec3 uKey;uniform vec2 uAwake;centroid in vec3 vW;centroid in vec2 vP;centroid in float vH;out vec4 o;uniform sampler2D uS0,uS1,uS2,uRefl,uReflB,uPanoB,uN2,uG,uRD;uniform mat4 uRVP;uniform vec4 uLev,uFar[4];uniform vec3 uR,uU,uF;uniform vec2 uTan,uRes;uniform sampler2D uWinT;uniform float uFine,uFineO;uniform vec3 uWin;uniform vec4 uGlwP[4],uGlwC[4];uniform sampler2D uGiant,uRing;uniform highp samplerCube uNeb;uniform float uDrmS;uniform vec4 uPlk,uBen;uniform float uWhole,uShp,uDown;uniform vec4 uFlo;
// What the sleeper dreams: the ringed giant hanging far below, seen through the water and not in it. q: planet radii, in the planet's own upright frame.
// px: footprint in the same units. Premultiplied light and coverage.
vec4 dreamt(vec2 q,float px){float so=max(-dot(uRingN,uPl),.05),r=length(vec2(q.x,q.y/so)),b=length(q);vec4 g=vec4(0),t=vec4(0);
 if(b<1.+px*2.){vec2 u=q/max(b,1.)*min(b,.995);float z=sqrt(max(1.-dot(u,u),0.));vec3 c=textureLod(uGiant,u/2.04+.5,clamp(log2(px*.49*float(textureSize(uGiant,0).x))-.2,0.,6.)).rgb;
  float li=.20+.80*smoothstep(-.75,.95,dot(vec3(u,z),vec3(-.35,-.45,.82)));   // lit from the eye above
  c=c*li*(.35+.65*pow(z,.6))+vec3(.05,.22,.27)*pow(1.-z,2.6)*.8;g=vec4(c,1.)*smoothstep(1.+px*1.6,1.-px*1.6,b);}
 if(r>1.2&&r<2.7){float w=px*mix(1.,1./so,abs(q.y)/so/r);t=textureLod(uRing,vec2((r-1.2)/1.5,.5),clamp(log2(max(w,1e-5)*1365.)+.2,0.,10.));
  float sh=q.y>0.?smoothstep(.92,1.12,length(vec2(q.x+.25,q.y*.8))):1.;t=vec4(t.rgb*(.55+.45*sh)*.62,1.)*t.a*.92;t.rgb*=mix(1.,sh,.75);}
 return q.y<0.?t+g*(1.-t.a):g+t*(1.-g.a);}
// The one beneath: something immense and asleep passes far below while the mirror is whole. No face: a long back with a soft edge of light along the top, dark
// below, and one line of slow lights along the flank. k: azimuth from the giant and depth below the horizon, radians.
// uBen: where its middle is, presence, how far it has sunk, seconds. Light in rgb, how much of the water above it darkens in a.
vec4 beneath(vec2 k,float px){float t=uBen.w,x=(k.x-uBen.x)/.80,y=k.y-uBen.z;if(abs(x)>=1.)return vec4(0);   // x: -1 at the head, 1 at the end of the tail
 float n=textureLod(uN2,vec2(x*.55,y*.8)+.21,3.5).r-.5,sw=.010*sin(x*2.6-t*.22);
 float hd=smoothstep(-1.,-.55,x),tl=smoothstep(-.30,1.,x),g=max(-(x+.12)/.88,0.),top=.098+.165*pow(g,1.9)+.130*tl*tl+sw*(.4+tl),th=(.175*(1.-.86*tl))*sqrt(max(hd,0.));
 float d=y-top,ends=smoothstep(1.,.62,abs(x+.04));if(d<-.045||ends<.002)return vec4(0);   // d: how far under the line of the back
 float in_=smoothstep(-.004,.050,d+n*.012)*smoothstep(th+.05,th*.55,d)*ends;
 float edge=smoothstep(-.034,.014,d+n*.010)*exp(-max(d,0.)/.017),fall=in_*exp(-max(d,0.)/.075);
 vec3 c=vec3(.185,.260,.270)*edge*(.75+.5*n)*(1.-.45*tl)+vec3(.016,.046,.056)*fall*(.8+.8*n);
 // the lights: long soft lamps under the skin, in one line that follows the back, breathing in turn from the head to the tail
 float u=(x+.76)*9.,id=floor(u),f=u-id-.5;if(id>=0.&&id<13.){float h=fract(sin(id*12.9898+4.1)*43758.5453),X=(f-(h-.5)*.16)*.80/9.,Y=d-(.052-.026*tl);
  float br=.5+.5*sin(t*.62-id*.55),q=X*X/(.0170*.0170)+Y*Y/(.0068*.0068);c+=mix(vec3(.26,.60,.62),vec3(.52,.55,.50),h*.5)*(exp(-min(q,40.))*.120+exp(-min(q*.20,40.))*.060)*(.38+.62*br*br)*(1.-.5*tl);}
 return vec4(c*ends,in_);}
// Sky seen in the water: azimuth, elevation, and how far wave slopes smear the elevation.
// shp: 1 near us. There the waves themselves are drawn, so only what is finer than they are may blur; a share of the wide smear laid over it all looked greasy.
// A read about as soft as mip level l+.5, from four taps of the finer level l half a texel apart: their edges fall between each other, so no grid shows.
vec4 sof(sampler2D s,vec2 uv,float l){vec2 h=.5*exp2(l)/vec2(textureSize(s,0));return(textureLod(s,uv+h,l)+textureLod(s,uv-h,l)+textureLod(s,uv+vec2(h.x,-h.y),l)+textureLod(s,uv+vec2(-h.x,h.y),l))*.25;}
// The mirrored sky itself. uWinT holds it, already softened (SH.soften), as the camera would see it in a perfect mirror, with a margin for the waves; what they throw further out comes from the coarse round map.
vec3 panS(vec3 d,float el,float sg){vec3 c=vec3(dot(d,uR)/uTan.x,dot(d,uU)/uTan.y,dot(d,uF));vec2 p=c.xy/max(c.z,.02)*uWin.xy;float w=c.z<.05?0.:smoothstep(1.,.93,max(abs(p.x),abs(p.y)));vec3 r=vec3(0);
 if(w<1.)r=textureLod(uPano,vec2(atan(d.x,-d.z)/6.2831853+.5,sqrt(min(el/1.5707963,1.))),clamp(log2(sg/.004),1.,3.)).rgb;
 if(w>0.)r=mix(r,sof(uWinT,p*.5+.5,clamp(log2(sg*uWin.z)-1.5,.5*uFine,2.5+uFine)).rgb,w);return r;}
// How much of the smeared maps to take. Where that is nothing, near us, they are not read.
float smK(float sg,float shp){return sg>=.022?1.:mix(clamp(sg/.022,0.,1.),smoothstep(.014,.030,sg),shp);}
vec3 skyR(vec3 d,float el,float sg,float shp){el=abs(el);float k=smK(sg,shp);vec3 B=vec3(0);
 if(k>0.){float t=log2(max(sg,.0001)/.022)/1.1375,b=clamp(t,0.,2.999),i=floor(b),v=clamp(el/1.3,.004,.996)*.25+i*.25;b-=i;
  float u=atan(d.x,-d.z)/6.2831853+.5;B=mix(textureLod(uPanoB,vec2(u,v),0.).rgb,textureLod(uPanoB,vec2(u,v+.25),0.).rgb,b);if(k>=1.)return B;}
 return mix(panS(d,el,sg),B,k);}
vec4 objR(vec2 q,float sg,float shp){float k=smK(sg,shp);q=clamp(q,.003,.997);vec4 B=vec4(0);
 if(k>0.){float b=clamp(log2(max(sg,.0001)/.022)/1.1375,0.,2.999),i=floor(b),y=clamp(q.y,.01,.99)*.25+i*.25;b-=i;B=textureLod(uReflB,vec2(q.x,y),0.);if(b>0.)B=mix(B,textureLod(uReflB,vec2(q.x,y+.25),0.),b);if(k>=1.)return B;}
 float l=shp*clamp(log2(sg/.0029),1.4,3.);return mix(sof(uRefl,q,max(l-.55+uFineO,0.)),B,k);}   // near us never quite sharp, even on glass
void main(){vec3 V=uCam-vW;float dist=length(V);V/=dist;float nr=near(vP);
 vec2 sc=gl_FragCoord.xy/uRes*2.-1.;vec3 eye=normalize(uF+uR*sc.x*uTan.x+uU*sc.y*uTan.y);if(dot(eye,V)>-.99)V=-eye;   // slivers on the horizon can extrapolate behind us
 vec4 s0=texture(uS0,vP/uLen.x),s1=texture(uS1,R1*vP/uLen.y),s2=texture(uS2,R2*vP/uLen.z);
 float lw=log2(uPx*dist*1024./sqrt(max(V.y,.02)));   // mip level for what lies under the surface: one soft tap there instead of eight along the footprint
 float dk=clamp(uNight+uEcl*.75,0.,1.);
 // slow patches of still air: the sea is glass inside them
 float ln=texture(uN2,vP*.0017+vec2(uTime*.00031,uTime*.00012)).r*.65+texture(uN2,vP*.0061-uTime*.0004).g*.35;float w2=mix(.80,.55,dk),sea=seaAt(vP),lull=mix(.28,1.45,smoothstep(.36,.64,ln))*mix(.6,1.,sea);
 // Near us the short waves never quite die, however calm the hour: they are what the eye takes for water there. Their share is added as energy, so it
 // grows out of the middle distance without a seam. nw: how near, in even steps of distance; only the hush and the dream still them.
 float nw=clamp(log2(58./max(dist,1.))/3.8,0.,1.);nw*=nw*(3.-2.*nw);nw*=min(sea/max(uSea,.05),1.)*(.72+.28*uSea)*mix(.72,1.12,smoothstep(.34,.66,ln));
 float a1=lull*sea,a2=a1*lull*w2,b1_=1.1*nw,b2_=2.1*nw,hk=0.,m1=a1,m2=a2;a1=sqrt(sqrt(a1*a1*a1*a1+b1_*b1_*b1_*b1_));a2=sqrt(sqrt(a2*a2*a2*a2+b2_*b2_*b2_*b2_));
 vec2 S=s0.xy*sea+(s1.xy*R1)*a1+(s2.xy*R2)*a2,Sx;float sq=smoothstep(.20,.42,V.y),lo=mix(.50,.84,sq);{float cm=smoothstep(95.,19.,dist)*mix(.35,1.,sq);Sx=s0.xy*sea*.38*cm+(s1.xy*R1)*((a1-m1)*lo+m1*.70*cm)+(s2.xy*R2)*((a2-m2)*lo+m2*.84*cm);}if(RARE)S+=SWD*swell(vP).y;
 float var=max(s0.z-dot(s0.xy,s0.xy),0.)*sea*sea+max(s1.z-dot(s1.xy,s1.xy),0.)*a1*a1+max(s2.z-dot(s2.xy,s2.xy),0.)*a2*a2;
 // Capillaries: a breath of wind on the skin of the near water, in drifting patches. A turned, tighter copy of the shortest waves; mipmaps hand whatever is too fine to the spread.
 float cq0=(1.-uEcl)*max(uNight,smoothstep(.16,.42,uSun.y))*smoothstep(44.,15.,dist);
 if(max(cq0,nw)>.002){float br=smoothstep(.40,.66,textureLod(uN2,vP*.031+vec2(uTime*.0032,-uTime*.0021),lw-5.01).r*.7+ln*.3),ca=cq0*(1.-.2*uNight)*mix(.10,1.,br)*mix(.30,1.,sea)*(1.-.85*drmAt(vP));
  vec4 k1=textureLod(uS2,(R1*vP)*(2.3/uLen.z)+.37,lw-4.);ca=length(vec2(ca*mix(.45,.20,uNight),.7*nw));hk=k1.w*ca;S+=(k1.xy*R1)*ca;Sx+=(k1.xy*R1)*ca*lo*min(nw*1.6,1.);var+=max(k1.z-dot(k1.xy,k1.xy),0.)*ca*ca;}
 vec4 rw=vec4(0);if(uAwake.x>0.&&nr>0.){rw=bic(uW,vP/WL+.5,512.)*nr;float f=smoothstep(75.,25.,dist);S+=rw.yz*mix(.35,1.,f);var+=dot(rw.yz,rw.yz)*(1.-f)*.5;}
 vec2 fr=vec2(0);for(int i=0;i<4;i++){vec4 D=uFar[i];if(D.w<=0.)continue;vec2 e=vP-D.xy;float k=1.+length(D.xy)*.028,r=length(e)/k,x=r-D.z*.95;if(r>9.)continue;
  float en=exp(-min(x*x*2.2,40.))*exp(-D.z*.55)*smoothstep(0.,.9,D.z)*D.w;fr+=vec2(en*(.35+.65*smoothstep(-.2,.9,cos(x*5.5))),exp(-min(r*r*.35,40.))*smoothstep(0.,1.2,D.z)*exp(-D.z*.22)*D.w);S+=e/max(length(e),.1)*cos(x*5.5)*en*.03;}
 float shp=smoothstep(48.,12.,dist);var=clamp(var,0.,.02)+mix(.000012,.000004,shp);float sg=sqrt(var);
 float hu=RARE&&uHush.y>0.?uHush.y*smoothstep(-.7,1.1,(uHush.x-swS(vP))/(60.+.12*abs(uHush.x))):0.;
 // the hushed mirror still breathes: two long, very slow undulations, bent by noise so that no crest runs straight
 if(hu>0.){float n1=texture(uN2,vP*.011+uTime*.0004).r*7.,p1=dot(vP,vec2(.13,.31))+n1-uTime*.42,p2=dot(vP,vec2(-.29,.20))+n1*1.3+uTime*.31;
  S+=(vec2(.13,.31)*cos(p1)*.0085+vec2(-.29,.20)*cos(p2)*.0065)*hu*smoothstep(80.,14.,dist);
  S*=1.-.55*hu*uWhole*smoothstep(.86,.97,dot(vP,vec2(-.430,-.903))/max(length(vP),1.));}   // stiller still where the mended ring lies, so its outline runs true
 // Mean and spread of the slopes that actually face us (projected-area weighting): this is what stretches reflections toward the horizon.
 vec2 vd=V.xz/max(length(V.xz),1e-4);vec3 N=normalize(vec3(-S.x,1.,-S.y));float nv=dot(N,V),a=clamp(nv/sg,-3.,40.);
 float ph=.39894*exp(-.5*a*a),Ph=1./(1.+exp(clamp(-1.65*a,-30.,30.))),ar=max(a*Ph+ph,.02),mt=Ph/ar,vt=max((a*Ph+2.*ph)/ar-mt*mt,.08);
 float mu=max(sg*ar,.004);                       // average cosine toward the visible facets
 vec2 Sm=S-vd*mt*sg;vec3 Nm=normalize(vec3(-Sm.x,1.,-Sm.y)),R;
 // The mirror follows the long swell and only a part of the shorter waves, less the more steeply we look down (sq, lo: the share left out) and least of all sideways: images sway and stretch, but bell, arch and planet hold together.
 // What it leaves out softens their edges a little instead. Sx: the slopes left out.
 // In the middle distance a wavelet is only a few rows tall. Were it to bend the image row by row, slanted lines (the rings, the planet's rim) would break into saw teeth.
 // There most of it draws the image out along the line of sight instead, the way a rippled sea pulls every light into a soft ribbon. rib: how much, rs_: how far, in radians. Only round the mirrored planet and its rings, and only while the sun is hidden and its bright rim shows every tooth; at other hours the livelier water is the better one.
 float rib=smoothstep(.20,.85,uEcl)*smoothstep(8.,17.,dist)*smoothstep(130.,60.,dist)*(1.-hu)*smoothstep(.76,.88,dot(vec3(-V.x,V.y,-V.z),uPl)),rs_=0.;vec2 Sw=Sx;
 if(rib>0.){vec2 sh=(S-s0.xy*sea-Sx)*.62;Sx+=sh*rib;rs_=rib*.007;}
 vec3 Ro;   // what floats and stands near us is mirrored as before
 {vec2 cx=vec2(-vd.y,vd.x),So=Sm-Sw;So-=cx*dot(So,cx)*.35*nw;Ro=reflect(-V,normalize(vec3(-So.x,1.,-So.y)));}
 {vec2 Sr=Sm-Sx,cx=vec2(-vd.y,vd.x);Sr-=cx*dot(Sr,cx)*.35*nw;R=reflect(-V,normalize(vec3(-Sr.x,1.,-Sr.y)));}
 R.y*=1.+.075*hu;Ro.y*=1.+.075*hu;   // drawn up a little, so the lowest part of the mended circle stays inside a wide frame
 float sel=sqrt(4.*var*vt*mix(1.,.25,sq)+.00004*nw),el=asin(clamp(R.y,-1.,1.));el=sqrt(el*el+.000009);
 // What one pixel spans of the sky on a bent facet: read no finer than that, or thin lines in the mirror sparkle as the water turns.
 {vec2 ds=vec2(dFdx(el),dFdy(el));sel=sqrt(sel*sel+dot(ds,ds)*mix(.4,1.,shp)+uShp*uShp*shp);}
 float F=.055+.945*pow(clamp(1.-max(dot(Nm,V),0.),0.,1.),mix(2.9,3.6,clamp(uNight+uEcl,0.,1.)));
 F+=(1.-F)*.64*hu*uEcl;   // the hushed sea gives back more of the sky than water should
 vec3 re=skyR(vec3(R.x,-sqrt(R.y*R.y+.000009),R.z),el,sel,shp);
 if(rs_>.002&&sel<.022){vec3 d=vec3(R.x,-abs(R.y),R.z),c=vec3(dot(d,uR)/uTan.x,dot(d,uU)/uTan.y,dot(d,uF));
  float cz=max(c.z,.02),l=clamp(log2(sel*uWin.z)-1.5,.5*uFine,2.5+uFine);vec2 p=c.xy/cz*uWin.xy,h=vec2(0.,rs_*1.15*uWin.y/(uTan.y*cz));float w=c.z<.05?0.:smoothstep(1.,.93,max(abs(p.x),abs(p.y)));
  if(w>0.)re=mix(re,(textureLod(uWinT,(p+h)*.5+.5,l).rgb+textureLod(uWinT,(p-h)*.5+.5,l).rgb)*.5,w*.62*(1.-smK(sel,shp)));}
 vec3 Rm=vec3(Ro.x,-abs(Ro.y),Ro.z),dm=normalize(mix(-V,Rm,clamp(1.-dist/600.,.12,1.)));vec4 cq=uRVP*vec4(uCam+dm*2000.,1.);vec2 q=cq.xy/max(cq.w,1.)*.5+.5;
 vec4 ob=objR(q,.007-.0050*shp*(1.-hu)-.0040*hu-.0024*hu*smoothstep(60.,260.,dist)+.0035*hu*smoothstep(40.,9.,dist)+sel*clamp(1.-dist/600.,.12,1.),shp);re=re*(1.-min(ob.a,1.))+ob.rgb;
 float rx=max(re.r,max(re.g,re.b)),rs=(rx-min(re.r,min(re.g,re.b)))/max(rx,1e-4);re=mix(re,vec3(dot(re,vec3(.3,.5,.2))),smoothstep(.5,.95,rs)*.42*smoothstep(500.,40.,dist));   // the sea mutes the loudest colours
 {float rl=max(re.r,max(re.g,re.b));re*=mix(1.,min(1.,(.45+.25*max(rl-.45,0.))/max(rl,1e-3)),shp*uNight*(1.-uEcl));}   // at night a bright light broken by the wavelets stays a soft glint
 // film of oil thinner than light
 float dream=uDream,film=textureLod(uN2,vP*.0043+S*.35+vec2(-uTime*.0006,uTime*.0004),lw-6.86).r+.35*textureLod(uN2,vP*.017+S*.9,lw-4.88).g;
 float fa=smoothstep(.50,.95,film)*(.08+.20*dream)*smoothstep(600.,40.,dist);vec3 fi=iri(film*1.7+nv*1.4);fi=mix(vec3(dot(fi,vec3(.3,.5,.2))),fi,.62);re*=mix(vec3(1.),fi*1.7,fa);
 // Sun glitter
 vec3 H=normalize(V+uSun);float lowS=smoothstep(.30,.03,uSun.y);vec2 z=-H.xz/max(H.y,.02)-S*(1.+2.2*lowS);float hv=max(dot(H,V),0.);
 // Near the horizon the path is drawn long toward us and kept narrower across: liquid gold, not sparkle.
 float zl=dot(z,vd),zc=dot(z,vec2(-vd.y,vd.x)),vl=var+mix(.00035,.0060,lowS),vc=var+mix(.00035,.0042,lowS);float D=exp(-min(zl*zl/(2.*vl)+zc*zc/(2.*vc),40.))/(6.2831853*sqrt(vl*vc));
 vec3 spec=uSunCol*uSunVis*min(D*(.045+.955*pow(max(1.-hv,0.),4.3))/(4.*mu*pow(max(H.y,.05),4.))*.0011,14.);
 spec=mix(spec,uSunCol*vec3(1.,.92,.80)*uSunVis*mix(.24,.50,smoothstep(8.,70.,dist))*exp(-min(zl*zl/(2.*vl)+zc*zc/(2.*vc),40.)),lowS);
 // ---- inside the water ----
 float day=1.-dk;vec3 T=refract(-V,N,.75);vec2 tr=T.xz/max(-T.y,.35);
 float sunL=uSunVis*smoothstep(-.02,.25,uSun.y);vec3 Ld=normalize(mix(uPl,uSun,sunL)+vec3(0.,.25,0.));vec2 Lt=Ld.xz/max(Ld.y,.3);
 vec3 Lc=uSunCol*uSunVis*.16+uAmb*.35+vec3(.035,.075,.085)*dk*(.4+uShine.r*4.);
 Lc=mix(vec3(dot(Lc,vec3(.3,.5,.2)))*vec3(.80,.95,1.04),Lc,.52);
 vec3 vol=vec3(0);float vq=(1.-F)*smoothstep(170.,8.,dist);if(vq>.004)for(int i=0;i<3;i++){float d=.9+float(i)*1.9+float(i*i)*.35;vec2 w=vP+tr*d-Lt*d*.55+S*1.5;
  float c1=textureLod(uN2,w*.021+vec2(uTime*.0011,0.),lw-5.2+float(i)*.3).b,c2=textureLod(uN2,w.yx*.027-vec2(0.,uTime*.0014),lw-4.8+float(i)*.3).b;float ca=smoothstep(.42,.86,c1*.5+c2*.5);ca=ca*ca*2.4;
  vol+=ca*exp(-d*vec3(.62,.15,.19));}
 float up=smoothstep(-.45,.75,vH),toL=pow(clamp(dot(-V,normalize(vec3(uSun.x,.10,uSun.z)))*.5+.5,0.,1.),5.);
 vec3 deep=vec3(.007,.029,.040),shal=vec3(.082,.190,.203);
 vec3 body=deep*(dot(uAmb,vec3(.8,1.4,.6))+dk*.32)+shal*Lc*(.11+up*(.28+1.1*toL*sunL))+vec3(.16,.27,.285)*Lc*vol*.27*smoothstep(170.,8.,dist);
 // Looking down into the day's water: turquoise where the sun comes through the lifted water, petrol in the troughs, and a soft play of sunlight below.
 // It comes in with the angle of the view ray alone, from uDown on, which lies just below the lowest ray of the resting view: there the sea is untouched.
 float sv=NIGHT&&!RARE?0.:uNoon*smoothstep(-.70,-.35,uSun.z)*smoothstep(uDown,uDown+.20,V.y);
 if(sv>0.){float face=clamp(.5-dot(S,vd)*(3.2+5.*nw),0.,1.),lf=smoothstep(-.40,.60,vH+s1.w*a1*2.+s2.w*a2*4.);
  sv*=1.-.40*smoothstep(.955,.973,dot(normalize(vec3(R.x,abs(R.y),R.z)),uPl));   // calmer over the mirrored planet, so its disc still reads
  vec3 tq=mix(vec3(.010,.078,.092),vec3(.030,.150,.142),lf*face);
  body=mix(body,body*.72+tq*1.02*(.27+.62*lf*(.35+.65*face)+.55*toL*lf+.22*smoothstep(.34,.66,ln)),sv);
  // two smooth, slow fields drift through each other, and the light gathers, broad and round, where they agree
  vec2 w=vP+tr*1.7+S*2.;float cl=max(lw-5.,4.);vec2 a1=bicL(uN2,w*.118+vec2(uTime*.0032,uTime*.0012),64.,cl).rg,a2=bicL(uN2,w.yx*.097-vec2(uTime*.0015,uTime*.0029),64.,cl).gr;
  float n=1./(1.+pow((a1.x-a2.x)*9.,2.)),m=1./(1.+pow((a1.y-a2.y)*7.,2.));body+=vec3(.028,.092,.086)*(n*m*1.15-.34)*sv;}
 // ---- plankton ----
 float ns=smoothstep(95.,30.,dist);vec3 em=vec3(0);vec2 wp=vec2(textureLod(uN2,vP*.013+uTime*.0005,lw-6.27).r,textureLod(uN2,vP*.013+vec2(.37,-uTime*.0006),lw-6.27).g)-.5;
 // Everything that glows hangs in the water: it is looked up where the ray, bent by the wave it enters through, meets its depth. ls: metres the light is shifted per
 // unit of slope and metre of depth, more than water would, so that even these low waves visibly bend it. thru: a front that leans toward us lets the light out, a back mirrors the sky.
 float ls=mix(1.,3.4,ns),fl=dot(S,vd),thru=mix(1.,.50+.95*smoothstep(.050,-.064,fl),ns);
 vec4 gl=vec4(0);if(uAwake.y>0.&&nr>0.)gl=textureLod(uG,(vP+tr*.9+S*ls*1.6)/WL+.5,0.)*nr;
 // Blooms: a few drifting patches with thick hearts and ragged thin edges; most of the water stays empty.
 vec2 bp=vP+wp*9.;float b1=textureLod(uN2,bp*.0047+vec2(uTime*.0006,-uTime*.0003),lw-7.73).g,b2=textureLod(uN2,bp*.0151-vec2(uTime*.0005,uTime*.0008),lw-6.05).r;
 float field=b1*.72+b2*.28,zone=smoothstep(.455,.655,field+.02*uBreath),zb=smoothstep(.47,.74,textureLod(uN2,bp.yx*.0041+vec2(.5,uTime*.0005),lw-7.93).r*.75+(1.-b2)*.25);
 zone=max(zone,smoothstep(.02,.45,gl.g));
 float nq=NIGHT?smoothstep(.15,.85,uNight)*(1.-smoothstep(0.,.1,uEcl)):0.;   // the softer night treatment; the eclipse and sunset sea are left alone
 vec2 pa=vP+tr*(.35+1.2*nq)+wp*3.2+S*ls*mix(.9,1.8,nq),pb=vP+tr*3.1+wp.yx*6.+S*ls*2.8;float far=smoothstep(16.,58.,dist),soft=far*3.+nq*6.8;   // at night the reaction pattern is only a soft unevenness of the glow, never a drawing
 vec2 A=texture(uRD,pa/WL+.5,soft*.6).rg,B=texture(uRD,(R2*pb)/97.+.31,2.1+soft*.5).rg,C=textureLod(uRD,(R1*(vP+tr*6.5+wp*8.))/163.+.63,lw-3.95).rg;
 B.r=mix(B.r,.35,.40);float flat_=max(far*.75,nq*.55);A.g=mix(A.g,.34,flat_);A.r=mix(A.r,.35,flat_);
 if(nq>.003)zone*=mix(1.,smoothstep(.36,.60,textureLod(uN2,bp*.043+uTime*.0009,lw-4.54).r)*.8,nq);
 // Crests: the light gathers where the shorter waves lift the water and thins out in their troughs. Heights come with their own mipmaps, so it calms down by itself far away.
 float cre=1.;if(nq>.003){float h=s1.w*a1*23.+s2.w*a2*70.+hk*80.;cre=mix(1.,.42+1.30*smoothstep(-1.25,1.5,h),nq);}
 float live=.05*day+dk*(.55+.35*dream+.35*uBass+.25*uPulse);
 float tag=textureLod(uN2,vP*.0061+uTime*.0004,lw-7.36).r;vec3 cA=mix(vec3(.04,.50,.53),vec3(.16,.78,.62),smoothstep(.35,.65,tag)),cB=mix(vec3(.03,.24,.32),vec3(.17,.16,.36),smoothstep(.50,.74,tag));
 // light wanders through the filaments; a wide soft halo sits them in the water instead of on it
 float wander=textureLod(uN2,vP*.021+wp*.2+vec2(uTime*.0021,-uTime*.0013),lw-5.57).g,lum=.22+1.6*pow(smoothstep(.34,.74,wander),2.),halo0=textureLod(uRD,pa/WL+.5,4.5).r;
 vec3 pat=(cA*(A.g*A.g*.74*mix(.45,1.,zone)+A.r*.08)+mix(cA,cB,.6)*halo0*.20)*lum*zone*(1.-far*.70)+cB*(B.r*.34+B.g*.12)*(.3+.7*lum)*zb*(1.-far*.4)+vec3(.02,.12,.17)*C.r*.24*mix(zb,zone,.5);
 em+=pat*live*.42*mix(.25,1.,ns)*cre*(1.-.45*nq)/(1.+dot(re,vec3(.3,.5,.2))*F*12.);
 // Threads: near us a slow current is drawn out into bundles of fine strands, lines of one smooth stream function, so they flow side by side and never cross.
 // Where they would be finer than a pixel they melt into their mean. thr: strands, cur: the currents that carry them.
 // Two depths of them: the upper ones a metre or two down, and under them, slower to the eye, dimmer, bluer and out of focus, the glow of a lower current.
 float thr=0.,cur=0.;if(nq>.003&&dist<150.){vec2 f0=vP+tr*1.5+wp*7.+S*ls*2.2,f1=vP+tr*5.+wp*7.+S*ls*4.5;const vec2 fk=vec2(.0085,.0185);vec2 ft=vec2(uTime*.0007,uTime*.0002);
  float ps=bicL(uN2,f0*fk+ft,128.,3.).r,ph=ps*185.+(wander-.5)*5.,fw=fwidth(ph);
  float band=smoothstep(.40,.60,b1*.6+b2*.4),cud=0.;cur=exp(-pow((ps-.47)/.050,2.))*band;
  // no strand is like its neighbour: each has its own strength, and all of them widen and thin out along their way
  thr=.36;if(band>.004||uPlk.y>0.){float c=.5+.5*cos(ph);thr=mix(.36,c*mix(c*c,1.,smoothstep(.36,.66,wander))*(.66+.44*cos(ph*.381+1.3)),.75*smoothstep(2.4,.7,fw));
   vec2 g=(f1*fk*.8+ft*.8+.23)*64.+.5,gi=floor(g);g-=gi;g*=g*(3.-2.*g);float pd=textureLod(uN2,(gi+g-.5)/64.,4.).r;   // one tap, its corners rounded
   cud=exp(-pow((pd-.47)/.060,2.))*(.55+.45*cos(pd*74.+2.))*band;}
  em+=((mix(cA,vec3(.12,.80,.74),.4)*thr*.62+vec3(.02,.17,.20)*.45)*cur+vec3(.012,.150,.215)*.7*cud)*cre*(.55+.6*smoothstep(-.35,.45,vH))*nq*.30*(.62+.3*dream+.3*uBass+.25*uPulse)*smoothstep(150.,50.,dist)/(1.+dot(re,vec3(.3,.5,.2))*F*9.);}
 // Currents: faint veins along the streamlines of a slow flow, a few metres down, lit where the swell lifts and shears the water.
 if(nq>.003&&dist<150.){vec2 c0=vP+tr*2.4+S*(2.+ls*2.6),c1=vP+tr*5.5+S*(2.+ls*4.5);vec2 sw=textureLod(uN2,c0*.0036+uTime*.0004,lw-7.5).gr-.5;
  float p0=textureLod(uN2,c0*vec2(.0068,.0092)+sw*.30+vec2(uTime*.0005,0.),lw-5.9).r,p1=textureLod(uN2,c1*vec2(.0068,.0092)+sw*.30+vec2(uTime*.0005,0.),lw-4.7).r;
  float brk=b2,fine=textureLod(uN2,c0*vec2(.06,.11)+sw*2.+uTime*.0013,lw-3.4).r,w=mix(.007,.022,smoothstep(.35,.68,brk));
  float v=exp(-pow((p0-.455+(fine-.5)*.022)/w,2.))+.8*exp(-pow((p0-.565+(fine-.5)*.026)/(w*.8),2.)),vg=exp(-pow((p1-.455)/.050,2.))+.8*exp(-pow((p1-.565)/.045,2.));
  float lift=cre*(.40+1.0*smoothstep(-.35,.45,vH)+min(dot(S,S)*160.,.5)),on=smoothstep(.36,.60,brk)*(.55+.75*smoothstep(.35,.65,fine))*(.65+.7*A.g);
  em+=(mix(cA,cB,.25+.4*far)*v*on*.135+vec3(.02,.17,.20)*vg*(.35+.65*smoothstep(.34,.62,brk))*.13)*lift*nq*(.62+.3*dream+.3*uBass+.25*uPulse)*smoothstep(150.,30.,dist)/(1.+dot(re,vec3(.3,.5,.2))*F*9.);}
 // The night's bloom: one long front of light comes across the water toward us, wakes the pattern as it passes, and leaves it glowing for a while behind.
 // uPlk: where the front stands (metres), how much of it there is.
 if(uPlk.y>0.){float rr=length(vP),aa=dot(vP,vec2(-.12,-.993))/max(rr,1.),lg=log(max(rr,1.)/uPlk.x)+(b1-.5)*2.1+(b2-.5)*1.0+S.y*2.;   // even steps in distance, as the eye measures it
  float ld=exp(-pow(max(-lg,0.)/.16,2.))*exp(-max(lg,0.)*3.4),tl=smoothstep(-.12,.25,lg)*exp(-max(lg,0.)*.95),wk=smoothstep(.10,.80,aa)*uPlk.y;
  if(wk>.002){float pt=texture(uN2,(vP+tr*1.6+wp*5.)*vec2(.045,.075)+uTime*.0012).r,th=(smoothstep(.40,.66,pt)*.45+thr*(.62+1.1*cur))*(.55+.9*A.g),lf=(.55+.75*smoothstep(-.35,.45,vH))*cre;
   em+=(mix(vec3(.05,.55,.55),vec3(.16,.72,.58),smoothstep(.35,.65,tag))*(ld*(.03+.25*th)+tl*th*.10)+mix(vec3(.02,.17,.22),vec3(.10,.12,.30),smoothstep(.4,.65,b2))*(ld*.31+tl*.18))*lf*wk*(.22+1.05*smoothstep(.34,.62,b1*.55+pt*.25+b2*.2))*(1.+.3*uPulse);}}
 // The far water answers a held or a bright note: one wide soft glow that wanders sideways and dies away. uFlo: azimuth, log distance, strength, tint.
 if(uFlo.z>0.){float lr=log(max(length(vP),1.))-uFlo.y+(b1-.5)*1.1,az=atan(vP.x,-vP.y)-uFlo.x;az=az-6.2831853*floor(az/6.2831853+.5)+(b2-.5)*.10;
  em+=mix(vec3(.07,.42,.45),vec3(.22,.30,.50),uFlo.w)*exp(-min(az*az/.034+lr*lr/.26,40.))*(.45+.75*smoothstep(.36,.64,b1*.5+b2*.5))*(.65+.5*smoothstep(-.35,.45,vH))*uFlo.z;}
 // touch: bright young rings, then a drifting afterglow that lights the pattern up
 if(uAwake.y>0.&&nr>0.){vec3 g1=mix(vec3(.05,.72,.72),vec3(.32,.95,.74),smoothstep(.1,.9,gl.r));vec3 ir=iri(rw.x*2.2+gl.g*.5+.15);
 float amp=.010+.035*gl.r,cr=smoothstep(-.1,1.,rw.x/amp)*smoothstep(2.8,1.,rw.x/amp)*smoothstep(.3,2.6,length(rw.yz)/amp)*(1.-.92*clamp(gl.a,0.,1.));float pl=textureLod(uN2,vP*.16+wp,lw-2.64).a;pl=smoothstep(.50,.72,pl);
 em+=(g1*gl.r*(.03+1.05*cr+.26*pl*mix(.2,1.,ns))+mix(vec3(.03,.42,.52),ir*.6,.35)*gl.g*(.04+.8*A.g+.35*B.r+.40*pl))*(.10+.62*dk);}
 em+=(vec3(.10,.80,.72)*fr.x*.55+vec3(.03,.34,.40)*fr.y*.30)*(.10+.62*dk);
 // ---- light of the medusae: each one lays a wide pool on the sea, drawn out toward us the way all low light on water is ----
 float gq=nq;if(gq>.003){float D0=length(vP);for(int i=0;i<4;i++){vec4 M=uGlwP[i];if(uGlwC[i].w<=0.)continue;float md=length(M.xy);vec2 u=M.xy/max(md,1.);
   float al=dot(vP,u),la=dot(vP,vec2(-u.y,u.x)),wd=M.w*(.55+.45*clamp(al/md,0.,1.3))*max(al,0.)/md+3.+M.w*.05,r=(la+(b1-.5)*M.w*.16)/wd;
   float ax=smoothstep(-6.,md*.22,al)*smoothstep(md*2.2,md*.9,al);em+=uGlwC[i].rgb*uGlwC[i].w*exp(-min(r*r,40.))*ax*(.62+.55*up+.35*(b2-.5))*cre*gq*(1.-smoothstep(.35,.95,F));}}
 // Light in the depths: two sheets of slow, broad glow far below, sliding over each other, with a ghost of caustic threads where they cross. Only seen looking down into it.
 if(nq>.003){float dn=smoothstep(.05,.42,V.y)*nq;if(dn>.002){vec2 d1=vP+tr*13.+S*10.,d2=vP+tr*26.+S*16.;
  float g1=textureLod(uN2,d1*.0105+vec2(uTime*.0011,uTime*.0006),lw-5.4).r,g2=textureLod(uN2,d2.yx*.0071-vec2(uTime*.0008,-uTime*.0005),lw-5.8).g,cs=textureLod(uN2,d1*.031+(g2-.5)*.22+vec2(-uTime*.0012,uTime*.0009),lw-3.7).b;
  float a1=smoothstep(.44,.72,g1),a2=smoothstep(.42,.70,g2);em+=(vec3(.018,.110,.125)*a1+vec3(.050,.052,.120)*a2+vec3(.06,.26,.25)*smoothstep(.50,.90,cs)*a1*(.25+a2)*.55)*dn*(.22+.10*uBreath);}}
 // ---- something vast ----
 if(RARE&&uLev.w>0.){vec2 c=vP+tr*5.5+S*4.-uLev.xy;float ch=cos(uLev.z),sh=sin(uLev.z);vec2 e=vec2(c.x*ch+c.y*sh,-c.x*sh+c.y*ch);float s=e.x/17.;
  e.y+=sin(e.x*.13-uTime*.22)*1.6*smoothstep(.4,-1.2,s);float wd=3.4*sqrt(max(1.-s*s,0.))*mix(.35,1.,smoothstep(-1.,.35,s))+.05;float r=abs(e.y)/wd;
  float bd=exp(-min(r*r*.9,40.))*smoothstep(1.,.45,abs(s)),sp=pow(.5+.5*cos(e.x*1.5-uTime*.12),6.)*exp(-min(pow(abs(r-.62)*5.,2.),40.))*smoothstep(1.,.75,abs(s));
  float halo=exp(-min((s*s*1.5+e.y*e.y*.018)*1.4,40.));em+=(vec3(.03,.25,.30)*bd*.125+vec3(.16,.62,.56)*sp*.115+vec3(.02,.12,.16)*halo*.13)*uLev.w*(.25+.75*dk);}
 em*=(1.-.75*hu)*mix(1.,thru,nq);vec3 c=mix(body+em,re,F)+spec+em*F*.35;
 if(RARE&&uDrm.w>0.){   // the mirror opens: no sky, no figure, only depth, and what hangs in it
  vec3 e=normalize(-V+vec3(S.x,0.,S.y)*.50);float dep=asin(clamp(-e.y,0.,1.)),az=atan(e.x*-uDrm.y+e.z*uDrm.x,e.x*uDrm.x+e.z*uDrm.y);const float RD=.067;
  vec2 k=vec2(az,dep-.099);float wv=texture(uN2,k*.55+vec2(uTime*.0013,-uTime*.0009)).r-.5,wn=texture(uN2,k.yx*.7+vec2(.4+uTime*.0007,uTime*.0011)).g-.5;
  float win=smoothstep(1.,.38,length(vec2(k.x/.47,k.y/(k.y>0.?.36:.17)))+wv*.22)*smoothstep(.002,.030,dep)*min(uDrm.w*1.9,1.);
  if(win>.001){float rp=textureLod(uN2,vec2(az*.9+uTime*.0008,.16/max(dep,.02)-uTime*.0045),3.5).r-.5;   // long ripples on the surface above it, closing up toward the horizon
   vec2 p=k/RD+vec2(wv,wn)*.13+vec2(rp*.17,rp*.03);p.y+=.10*(uBreath-.5)-(1.-uDrm.w)*1.1;const float c0=.9553,s0=.2955;p=vec2(c0*p.x-s0*p.y,s0*p.x+c0*p.y);p.x+=uDrmS;   // it lies as in a mirror: below is above
   vec4 g=dreamt(p,uPx/RD+.05);g*=smoothstep(.15,.95,uDrm.w);   // a little out of focus: there is a lot of water in between
   float far2=length(k/RD);vec2 nq=(vec2(.18+k.x*.35,.12+k.y*.5)+vec2(wv,wn)*.02)*vec2(6.2831853,3.1415927);vec3 neb=textureLod(uNeb,vec3(cos(nq.y)*sin(nq.x),sin(nq.y),-cos(nq.y)*cos(nq.x)),1.).rgb;
   vec3 dw=vec3(.0045,.0190,.0290)*(1.2-.5*smoothstep(0.,.35,dep))+neb*vec3(.05,.11,.14)+vec3(.008,.040,.050)*exp(-far2*.55)*(.85+.3*uBreath)
    +vec3(.050,.058,.052)*exp(-pow(az/(.030+.16*dep),2.))*smoothstep(.15,.02,dep)*(.8+.4*uBreath);   // a thread of light from the closed eye down to its dream
   vec3 lt=mix(g.rgb,vec3(dot(g.rgb,vec3(.3,.5,.2)))*vec3(.26,.94,1.34),.66)*vec3(.165,.225,.255)*(1.+rp*1.7)*mix(1.10,.50,smoothstep(.05,.21,dep))*clamp(1.+dot(S,vec2(uDrm.x,uDrm.y))*14.,.45,1.6)*(.86+.14*uBreath+.25*uPulse);
   float veil=.16+.34*smoothstep(-.12,.24,wn+wv*.6);dw=mix(dw*(1.-g.a*.35)+lt+vec3(.006,.026,.038)*g.a,dw,veil);
   dw*=1.+(wn+wv)*.35;c=mix(c,dw+re*.10+em*.35,win*.93);}}
 if(RARE&&uBen.y>0.){vec3 e=normalize(-V+vec3(S.x,0.,S.y)*.30);vec2 g=normalize(uPl.xz);vec2 k=vec2(atan(e.z*g.x-e.x*g.y,dot(e.xz,g)),asin(clamp(-e.y,0.,1.)));
  vec4 b=beneath(k,uPx);b*=uBen.y*smoothstep(-.47,-.33,k.x)*smoothstep(.012,.045,k.y);float lr=dot(re,vec3(.3,.5,.2));c=c*(1.-b.a*.66/(1.+lr*1.6))+b.rgb*(1.-.45*F)/(1.+lr*2.2);}
 // First light on the water: gold where a slope turns to it, a cool shade where the water lies low.
 if(uDawnL>0.){vec2 kd=normalize(uKey.xz);float hw=smoothstep(-.35,.50,vH+(s1.w*lull*2.+s2.w*lull*lull*4.)*sea),fc=smoothstep(.0,.16,-dot(S,kd)),nd=smoothstep(420.,40.,dist);c*=mix(vec3(1.),mix(vec3(.70,.84,.96),vec3(1.04,1.,.97),hw),uDawnL*nd);c+=vec3(.52,.250,.085)*hw*fc*uDawnL*nd*(.35+.65*F);}
 float fog=1.-exp(-pow(dist/1500.,1.25));c=mix(c,hazeAt(eye),fog);o=vec4(min(max(c,0.),vec3(40.)),1.);}`;
SH.oceanF = oceanF(true, true); SH.oceanCalmF = oceanF(false, true); SH.oceanDayF = oceanF(false, false);
