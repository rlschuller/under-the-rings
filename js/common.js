// GLSL shared by everything: fullscreen vertex shaders, noise bakes, and the ENV block of common uniforms.
"use strict";
const SH = {};
SH.full = `out vec2 vUv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.-1.,1.,1.);}`;
SH.ray = `out vec2 vUv;out vec3 vDir;uniform vec3 uR,uU,uF;uniform vec2 uTan;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;p=p*2.-1.;vDir=uF+uR*p.x*uTan.x+uU*p.y*uTan.y;gl_Position=vec4(p,1.,1.);}`;

const HASH = `
uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
vec3 h3(ivec3 p){return vec3(pcg(uvec3(p+32768)))/4294967295.;}
float gn(vec3 p,int per,int seed){ivec3 i=ivec3(floor(p));vec3 f=fract(p),w=f*f*f*(f*(f*6.-15.)+10.);float r=0.;
 for(int k=0;k<8;k++){ivec3 o=ivec3(k&1,(k>>1)&1,(k>>2)&1);ivec3 c=((i+o)%per+per)%per;
  vec3 g=normalize(h3(c+seed*131)*2.-1.+1e-4);vec3 a=mix(1.-w,w,vec3(o));r+=a.x*a.y*a.z*dot(g,f-vec3(o));}return r;}
`;
// Tiling 2D noise: two fbm fields, a ridged field, and fine grain.
SH.noise2 = HASH + `in vec2 vUv;out vec4 o;
float fb(vec2 u,int per,int s,float ridge){float a=.5,r=0.,n=0.;for(int i=0;i<6;i++){float v=gn(vec3(u*float(per),.37),per,s+i);
 v=mix(v*1.3,.5-abs(v)*2.2,ridge);r+=a*v;n+=a;a*=.52;per*=2;}return clamp(r/n*.9+.5,0.,1.);}
void main(){o=vec4(fb(vUv,5,1,0.),fb(vUv,5,17,0.),fb(vUv,6,33,1.),fb(vUv,48,51,0.));}`;
// Tiling 3D noise: value in x, gradient in yzw (used for curl flow).
SH.noise3 = HASH + `in vec2 vUv;out vec4 o;uniform float uZ;
float f(vec3 p){return gn(p*4.,4,3)+.5*gn(p*8.,8,9)+.25*gn(p*16.,16,21);}
void main(){vec3 p=vec3(vUv,uZ);float e=.008;float c=f(p);
o=vec4(c,(f(p+vec3(e,0,0))-c)/e,(f(p+vec3(0,e,0))-c)/e,(f(p+vec3(0,0,e))-c)/e);o.yzw*=.12;}`;

// ---- Shared environment ----
const ENV = `uniform float uNoon,uTime,uNight,uSunVis,uEcl,uPx,uAur,uPulse,uBass,uLevel;
// uNoon: 1 through the long middle of the day, 0 at dawn and from the eclipse on.
// Dream state: uBreath 0..1 slow breathing, uDream 0..1 how deep the trip is right now, uHue a slowly drifting colour phase (cycles).
uniform float uBreath,uDream,uHue;
uniform vec3 uSun,uSunCol,uZen,uHor,uGlow,uAnti,uAmb,uCam,uPl,uRingN,uMoonA,uMoonB,uShine;uniform sampler2D uPano;
// Shared iridescent palette: soap-film colours that stay in the piece's family (teal, rose, gold, violet).
vec3 iri(float t){t+=uHue;return vec3(.52,.50,.56)+vec3(.46,.38,.42)*cos(6.2831853*(vec3(1.,1.,.9)*t+vec3(.02,.36,.60)));}
vec2 panoUv(vec3 d){return vec2(atan(d.x,-d.z)/6.2831853+.5,sqrt(clamp(asin(clamp(d.y,0.,1.))/1.5707963,0.,1.)));}
vec3 pano(vec3 d,float l){return textureLod(uPano,panoUv(d),l).rgb;}
vec3 hazeAt(vec3 d){return pano(normalize(vec3(d.x,.012,d.z)),4.5);}
`;
