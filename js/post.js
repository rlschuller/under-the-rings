// GLSL for bloom and the final grade.
"use strict";
// ---- Post ----
SH.down = `in vec2 vUv;out vec4 o;uniform sampler2D uT;uniform float uFirst;
vec3 s(vec2 u){vec3 c=min(textureLod(uT,u,0.).rgb,vec3(40.));if(uFirst>.5){float l=max(c.r,max(c.g,c.b));c*=1./(1.+l*.25);c*=smoothstep(.12,1.1,l);}return c;}
void main(){vec2 p=.5*vUv/gl_FragCoord.xy;vec3 c=s(vUv)*.25;c+=(s(vUv+p*vec2(1,1))+s(vUv+p*vec2(-1,1))+s(vUv+p*vec2(1,-1))+s(vUv+p*vec2(-1,-1)))*.125;
 c+=(s(vUv+p*vec2(2,0))+s(vUv-p*vec2(2,0))+s(vUv+p*vec2(0,2))+s(vUv-p*vec2(0,2)))*.0625;o=vec4(max(c,0.),1.);}`;
SH.up = `in vec2 vUv;out vec4 o;uniform sampler2D uT;void main(){vec2 p=1./vec2(textureSize(uT,0));vec3 c=vec3(0);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)c+=textureLod(uT,vUv+p*vec2(x,y),0.).rgb*float((2-abs(x))*(2-abs(y)));o=vec4(c/16.,1.);}`;
// Dream echoes: a small feedback buffer. Light lingers, drifts outward on a slow flow and changes colour as it ages.
SH.echo = `in vec2 vUv;out vec4 o;uniform sampler2D uPrev,uT,uN2;uniform vec2 uCtr;uniform float uDt,uTime,uAsp,uBreath,uJump;
void main(){vec2 q=(vUv-uCtr)*vec2(uAsp,1.);vec2 w=vec2(texture(uN2,q*.22+vec2(uTime*.0016,0.)).r,texture(uN2,q*.22+vec2(.37,uTime*.0013)).g)-.5;
 vec2 v=q*(.085+.03*uBreath)+w*.17+vec2(-q.y,q.x)*.025;vec2 u=vUv-v*uDt/vec2(uAsp,1.);
 vec3 a=textureLod(uPrev,u,0.).rgb;
 float t=-uDt*.34,c=cos(t),n=sin(t)*.57735;a=a*c+vec3(a.z-a.y,a.x-a.z,a.y-a.x)*n+dot(a,vec3(.33333))*(1.-c); // turn the hue around the grey axis
 a=max(a,0.)*exp(-uDt*.36)*(1.-uJump);
 float g=dot(a,vec3(.3,.45,.25));a=mix(a,vec3(g),1.-exp(-uDt*.22)); // old light goes pearly, never neon
 a=mix(a,vec3(g),smoothstep(.55,1.,(max(a.r,max(a.g,a.b))-min(a.r,min(a.g,a.b)))/max(max(a.r,max(a.g,a.b)),1e-4))*.5);
 vec3 b=textureLod(uT,vUv,0.).rgb;b/=1.+max(b.r,max(b.g,b.b))*.35;o=vec4(a+b*(1.-exp(-uDt*.36)),1.);}`;
// From the scene's own resolution to the canvas. Twelve texels weighted by a round kernel that stretches along edges, so points stay round and
// thin lines unbroken; never brighter or darker than the texels around it. After a change of resolution the last frame of the old one
// is turned with the camera and dissolves away.
SH.upres = `in vec2 vUv;out vec4 o;uniform sampler2D uT,uHeld;uniform vec3 uR,uU,uF,uHR,uHU,uHF;uniform vec2 uTan,uHTan;uniform float uHeldK;uniform vec2 uOut;
float lm(vec3 c){return dot(c,vec3(.3,.55,.15));}
vec3 up(sampler2D T,vec2 uv){ivec2 n=textureSize(T,0);vec2 p=uv*vec2(n)-.5;if(n==ivec2(uOut))return textureLod(T,uv,0.).rgb;
 vec2 b=floor(p),f=p-b;ivec2 i=ivec2(b);vec3 c[12];float l[12];vec2 q[12];
 for(int k=0;k<12;k++){ivec2 g=k<4?ivec2(k&1,k>>1):k<6?ivec2(k-4,-1):k<8?ivec2(k-6,2):k<10?ivec2(-1,k-8):ivec2(2,k-10);
  vec3 x=texelFetch(T,clamp(i+g,ivec2(0),n-1),0).rgb;x=min(max(x,0.),vec3(300.));x/=1.+max(x.r,max(x.g,x.b));c[k]=x;l[k]=lm(x);q[k]=vec2(g)-f;}
 // the way brightness runs here, from the texels on either side
 vec2 gr=mix(mix(vec2(l[1]-l[8],l[2]-l[4]),vec2(l[10]-l[0],l[3]-l[5]),f.x),mix(vec2(l[3]-l[9],l[6]-l[0]),vec2(l[11]-l[2],l[7]-l[1]),f.x),f.y);
 float lo=min(min(l[0],l[1]),min(l[2],l[3])),hi=max(max(l[0],l[1]),max(l[2],l[3])),gl=length(gr),e=smoothstep(.10,.5,gl/(hi+lo+.02));vec2 a=gl>1e-5?gr/gl:vec2(1.,0.),t=vec2(-a.y,a.x);
 vec3 s=vec3(0),mn=min(min(c[0],c[1]),min(c[2],c[3])),mx=max(max(c[0],c[1]),max(c[2],c[3]));float W=0.;
 for(int k=0;k<12;k++){float u=dot(q[k],a)*(1.+.12*e),v=dot(q[k],t)*(1.-.35*e),r=u*u+v*v,z=max(0.,1.-r*.25);z*=z;float w=(1.-r*1.06)*z*z;s+=c[k]*w;W+=w;}
 s=clamp(s/W,mn,mx);return s/max(1.-max(s.r,max(s.g,s.b)),.003);}
void main(){vec3 c=up(uT,vUv);if(uHeldK>0.){vec2 p=vUv*2.-1.;vec3 d=uF+uR*p.x*uTan.x+uU*p.y*uTan.y;float z=max(dot(d,uHF),1e-3);vec2 h=vec2(dot(d,uHR),dot(d,uHU))/z/uHTan*.5+.5;
  vec2 g=smoothstep(vec2(-.002),vec2(.0),min(h,1.-h));c=mix(c,up(uHeld,clamp(h,0.,1.)),uHeldK*g.x*g.y);}
 o=vec4(c,1.);}`;
SH.final = HASH + `in vec2 vUv;out vec4 o;uniform sampler2D uT,uBloom,uEcho,uN2;uniform float uTime,uExpo,uFade,uDream,uBreath,uHue,uStill;uniform vec2 uRes;
vec3 tm(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
// The picture between its pixels. The lens below moves it by fractions of a pixel, and plain filtering would soften every edge it moves. A cubic
// keeps them: with this one the middle tap is the plain sample itself, and the four around it give back what filtering took, nothing where nothing
// was moved and nothing in the middle of the view. The result may leave the range of its surroundings only where they are nearly even, so nothing gets a rim, and points of light
// keep the plain sample, which twinkles least.
vec3 crisp(vec2 u,vec3 c,float on){vec2 z=vec2(textureSize(uT,0)),p=u*z-.5,b=floor(p),f=p-b,g=1.-f,k=f*g;if(on*(k.x+k.y)<.02)return c;
 vec2 m=1.+k,t0=(b-.5)/z,t3=(b+2.5)/z;vec4 w=-vec4(k*g*m.yx,k*f*m.yx);
 vec3 l=textureLod(uT,vec2(t0.x,u.y),0.).rgb,r=textureLod(uT,vec2(t3.x,u.y),0.).rgb,d=textureLod(uT,vec2(u.x,t0.y),0.).rgb,h=textureLod(uT,vec2(u.x,t3.y),0.).rgb;
 vec3 lo=min(c,min(min(l,r),min(d,h))),hi=max(c,max(max(l,r),max(d,h))),v=hi-lo,e=v/(1.+4.*v/(lo+.01));float pt=max(v.r,max(v.g,v.b))/(max(lo.r,max(lo.g,lo.b))+.02),q=m.x*m.y;
 return mix(clamp((c*q+l*w.x+d*w.y+r*w.z+h*w.w)/(q+w.x+w.y+w.z+w.w),max(lo-e,0.),hi+e),c,1.-on*(1.-smoothstep(.5,1.5,pt)));}
void main(){vec2 c=vUv-.5;float r=dot(c,c),as=uRes.x/uRes.y;
 // The periphery breathes: a slow liquid lens that leaves the centre of gaze untouched.
 vec2 q=c*vec2(as,1.);vec2 w=vec2(texture(uN2,q*.16+vec2(uTime*.0011,.2)).r,texture(uN2,q*.16+vec2(.6,-uTime*.0009)).g)-.5;
 vec2 eg=min(vUv,1.-vUv);eg=smoothstep(vec2(0.),vec2(.10),eg);
 vec2 u=vUv+eg*uStill*smoothstep(.02,.42,r)*uDream*(w*.026-c*(uBreath-.5)*.010);u=clamp(u,.0005,.9995);
 vec2 ca=c*smoothstep(.08,.5,r)*(.0004+.0007*uDream);vec3 n=textureLod(uT,u,0.).rgb,s=crisp(u,n,smoothstep(.05,.10,r));
 if(r>.08){s.r=max(s.r+textureLod(uT,u-ca,0.).r-n.r,0.);s.b=max(s.b+textureLod(uT,u+ca,0.).b-n.b,0.);} // the colour fringe towards the corners
 vec3 bl=textureLod(uBloom,u,0.).rgb,ec=textureLod(uEcho,u,0.).rgb;
 s+=bl*(.13+.06*uDream);float le=dot(ec,vec3(.3,.5,.2));
 ec=mix(vec3(le),ec,1.12);s+=max(ec,0.)*(.08+.27*uDream)*(.82+.18*uBreath)/(1.+le*1.2);
 s*=uExpo*(1.-r*.66);
 float dl=dot(s,vec3(.3,.55,.15));s*=mix(.80,1.,smoothstep(0.,.34,dl));
 float l=dot(s,vec3(.25,.6,.15));s=mix(s,vec3(l),smoothstep(1.5,9.,l)*.5);s=pow(tm(s),vec3(1./2.2));
 float g=dot(s,vec3(.3,.59,.11));s=mix(vec3(g),s,1.06+.10*uDream);
 // Shadows and highlights lean gently apart in hue, and the lean drifts over minutes.
 vec3 tint=vec3(.5)+.5*cos(6.2831853*(uHue*.5+vec3(.0,.33,.67)));s+=(tint-.5)*uDream*.030*(1.-g)*smoothstep(0.,.25,g);
 s*=uFade*uFade*(3.-2.*uFade);s+=(h3(ivec3(gl_FragCoord.xy,7))-.5)*.008;o=vec4(s,1.);}`;
