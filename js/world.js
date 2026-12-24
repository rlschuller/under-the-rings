// The world: owns GPU resources, celestial mechanics, creatures, and the frame graph.
"use strict";
class World {
  constructor(canvas, [scale, eco] = [1, 0], safe = false) {
    this.canvas = canvas;
    const gl = this.gl = GLX.init(canvas);
    if (!gl) throw new Error("This piece needs WebGL2 with floating-point render targets.");
    this.scale = scale; this.maxPixels = safe ? 1280 * 720 : 3.2e6; this.eco = eco; this.heldK = 0;
    this.mirror = 1.25; // size of the mirrored creatures and stones against the picture: finer than it, so thin rims and tentacles do not flicker as they pass from pixel to pixel; the water softens them all the same
    this.phase = 0.385; this.time = 40; this.frame = 0;
    this.yaw = 0; this.pitch = this.pitch0 = 0.225; this.vfov = this.vfov0 = 0.95;
    this.pulse = this.pulseGoal = 0; this.bass = 0; this.level = 0; this.whole = this.wholeT = 0;
    this.ripples = Array.from({ length: 28 }, () => [0, 0, 99, 0]); this.ripNext = 0;
    this.meteors = Array.from({ length: 3 }, () => ({ a: [0, 1, 0], b: [0, 1, 0], k: 1, dur: 1, s: 0 }));
    this.nextMeteor = 9; this.auroraSurge = 0;
    this.resize(); this.build(); this.spawn();   // size first: resizing a canvas waits for all queued GPU work
  }
  // Every program of the frame graph; also asked for by World.sources, which lets the page compile them ahead without freezing.
  programs(P) {
    return {
      spectrum: P("spectrum", SH.full, SH.spectrum), fft: P("fft", SH.full, SH.fft), fftEnd: P("fftEnd", SH.full, SH.fftEnd),
      giant: P("giant", SH.full, SH.giant), giantF: P("giantF", SH.full, SH.giantF), veil: P("veil", SH.full, SH.veil), pano: P("pano", SH.ray, SH.skyPano), soften: P("soften", SH.full, SH.soften), bank: P("bank", SH.full, SH.bank), sky: P("sky", SH.ray, SH.skyView),
      ripStep: P("ripStep", SH.full, SH.ripStep), fft1: P("fft1", SH.full, SH.fft1), stir: P("stir", SH.full, SH.stir),
      react: P("react", SH.full, SH.react), reactPack: P("reactPack", SH.full, SH.reactPack), smear: P("smear", SH.full, SH.smear),
      gate: P("gate", SH.ray, SH.gate), gateR: P("gateR", SH.ray, SH.gateR), gateM: P("gateM", SH.ray, SH.gateM), gateA: P("gateA", SH.ray, SH.gateA), gateB: P("gateB", SH.gateBV, SH.gateB), gateC: P("gateC", SH.full, SH.gateC), stair: P("stair", SH.ray, SH.stair), sleeper: P("sleeper", SH.ray, SH.sleeper), ocean: P("ocean", SH.oceanV, SH.oceanF), oceanCalm: P("oceanCalm", SH.oceanV, SH.oceanCalmF), oceanDay: P("oceanDay", SH.oceanV, SH.oceanDayF),
      bell: P("bell", SH.bellV, SH.bellF), tent: P("tent", SH.tentV, SH.tentF), mote: P("mote", SH.moteV, SH.moteF),
      arm: P("arm", SH.armV, SH.armF), halo: P("halo", SH.haloV, SH.haloF), pool: P("pool", SH.poolV, SH.poolF), lev: P("lev", SH.levV, SH.levF), bloomers: P("bloomers", SH.bloomV, SH.bloomF),
      down: P("down", SH.full, SH.down), up: P("up", SH.full, SH.up), echo: P("echo", SH.full, SH.echo), final: P("final", SH.full, SH.final), upres: P("upres", SH.full, SH.upres),
    };
  }
  static sources() {
    const list = []; World.prototype.programs((n, v, f) => { list.push([v, f]); });
    for (const k of ["noise2", "noise3", "nebula", "rings", "reactSeed", "flVort", "flFft", "flSolve", "flTrace", "flFlow", "flPair", "ringStep", "aurLine", "sculpt"]) if (SH[k]) list.push([SH.full, SH[k]]);
    list.push([SH.aurV, SH.aurF], [SH.aurV, SH.aurG]);
    return list;
  }
  build() {
    const gl = this.gl, P = (n, v, f) => GLX.program(n, v, f);
    this.pr = this.programs(P);
    // Noise bakes
    const R = gl.REPEAT, bake = (vs, fs, tex, u) => {
      const p = P("bake", vs, fs), t = GLX.target(tex); GLX.bind(t); GLX.use(p, u); GLX.tri();
      gl.deleteFramebuffer(t.f); gl.deleteProgram(p.p); if (tex.mips) GLX.mips(tex); return tex;
    };
    const n2 = GLX.tex(1024, 1024, { mips: true, wrap: R, aniso: 8 }); n2.mips = true;
    this.n2 = bake(SH.full, SH.noise2, n2);
    const S = 96, n3 = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, n3); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, S, S, S);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, R);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const f3 = gl.createFramebuffer(), p3 = P("noise3", SH.full, SH.noise3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f3); gl.viewport(0, 0, S, S);
    for (let z = 0; z < S; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, n3, 0, z); GLX.use(p3, { uZ: (z + .5) / S }); GLX.tri(); }
    this.n3 = { tex: n3 };
    { // its value alone, for the stone shaders, which read it dozens of times a pixel
      const t = gl.createTexture(), p = P("noise3x", SH.full, "out vec4 o;uniform sampler3D uN3;uniform int uL;void main(){o=texelFetch(uN3,ivec3(gl_FragCoord.xy,uL),0);}");
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R16F, S, S, S);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, R);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (let z = 0; z < S; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, z); GLX.use(p, { uN3: this.n3, uL: z }); GLX.tri(); }
      gl.deleteProgram(p.p); this.n3x = { tex: t };
    }
    gl.deleteFramebuffer(f3);
    {   // The gas and dust of the whole sky, as fine as a screen shows it: a cube of 1792 texels a side, in 8-bit sRGB (103 MB with its smaller copies).
      const n = Math.min(1792, gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)), T = gl.TEXTURE_CUBE_MAP, t = gl.createTexture(), f = gl.createFramebuffer(), p = P("nebula", SH.full, SH.nebula);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T, t); gl.texStorage2D(T, Math.floor(Math.log2(n)) + 1, gl.SRGB8_ALPHA8, n, n);
      gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, n, n);
      [[[0, 0, -1], [0, -1, 0], [1, 0, 0]], [[0, 0, 1], [0, -1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[1, 0, 0], [0, -1, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, -1]]].forEach(([uX, uY, uZ], i) => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, t, 0); GLX.use(p, { uN3: this.n3, uN3x: this.n3x, uX, uY, uZ }); GLX.tri(); });
      gl.deleteFramebuffer(f); gl.deleteProgram(p.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T, t); gl.generateMipmap(T); this.neb = { tex: t };
    }
    const rt = GLX.tex(2048, 1, { mips: true }); rt.mips = true; this.ringT = bake(SH.full, SH.rings, rt);
    this.ice = new RingIce(this.n3, this.time);
    this.giant = null; // the visible face, see drawGiant
    this.weather = new Weather(this.n3); this.curtain = new Aurora(); this.bankT = [0, 1, 2].map(() => GLX.target(GLX.tex(2048, 640))); this.bankN = this.bankHas = 0;
    this.veil = GLX.target(GLX.tex(2048, 420, { wrapS: R })); this.skyStrip = -1; // -1: draw the slow sky layers anew
    GATE.bake(gl); // the dice of the arch's blocks
    this.sleeperBody = SLEEPER.bake(gl); // the sleeping figure, sculpted into a 3D texture
    this.buildOcean();
    // Index buffers for the ocean fan and the creature bells
    this.gridO = this.grid(360, 300, 30, 15); this.gridB = this.grid(192, 44); this.gridBs = this.grid(96, 20);
    this.gridA = this.grid(16, 150); this.gridAs = this.grid(8, 72); this.gridAh = this.grid(26, 300); this.gridBh = this.grid(320, 72); this.gridL = this.grid(96, 40);
    this.lanM = [this.lanternMesh(14, 30, 48, 10, 4, 6, 44), this.lanternMesh(22, 50, 80, 16, 6, 10, 90), this.lanternMesh(28, 64, 128, 26, 6, 12, 110)];
  }
  // bx, by: the cells are listed block by block, so that a part of the grid can be drawn (see drawSeaGrid)
  grid(nx, ny, bx = nx, by = ny) {
    const gl = this.gl, a = new Uint32Array(nx * ny * 6); let k = 0;
    for (let y0 = 0; y0 < ny; y0 += by) for (let x0 = 0; x0 < nx; x0 += bx) for (let y = y0; y < y0 + by; y++) for (let x = x0; x < x0 + bx; x++) {
      const i = y * (nx + 1) + x; a.set([i, i + 1, i + nx + 1, i + 1, i + nx + 2, i + nx + 1], k); k += 6;
    }
    const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, a, gl.STATIC_DRAW);
    return { b, n: a.length, dim: [nx, ny], block: [bx, by] };
  }
  // The sea's fan reaches past every edge of the picture; only its blocks that can touch the picture are drawn. A block counts as outside when all of it,
  // moved as far as the waves ever move it (their clock repeats after 900 s: at most .87 m sideways, 1.01 up, .95 down; a touch adds up to .5 near us, the
  // returning swell uHush.z), lies beyond one side of the view. The radii are those of SH.oceanV.
  drawSeaGrid(g, fan, vp, pos, env) {
    const gl = this.gl, [nx, ny] = g.dim, [bx, by] = g.block, n = nx / bx, touch = this.awake[0] * .6, up = 1.15 + touch + 1.1 * env.uHush[2], down = -1.1 - touch - .4 * env.uHush[2], side = 1.1;
    const rad = i => .35 * 40000 ** (i / ny), sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => [0, 1, 2, 3].map(c => vp[c * 4 + 3] + x * vp[c * 4] + y * vp[c * 4 + 1]));
    const past = (x0, r0, r1) => {      // the sector lies inside the hull of its inner corners and of its outer ones pushed out by the arc
      const a0 = fan[0] + (x0 / n * 2 - 1) * fan[1], a1 = fan[0] + ((x0 + 1) / n * 2 - 1) * fan[1], R = r1 / Math.cos((a1 - a0) / 2), P = [[a0, r0], [a1, r0], [a0, R], [a1, R]].map(([a, r]) => [pos[0] + Math.sin(a) * r, pos[2] - Math.cos(a) * r]);
      return sides.some(s => { const h = Math.max(s[1] * up, s[1] * down) + side * Math.hypot(s[0], s[2]) + s[3]; return P.every(p => s[0] * p[0] + s[2] * p[1] + h < 0); });
    };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b);
    for (let y = 0; y < ny / by; y++) {
      const r0 = rad(y * by), r1 = rad((y + 1) * by); let a = 0, b = n; while (a < b && past(a, r0, r1)) a++; while (b > a && past(b - 1, r0, r1)) b--;
      if (b > a) gl.drawElements(gl.TRIANGLES, (b - a) * bx * by * 6, gl.UNSIGNED_INT, (y * n + a) * bx * by * 24);
    }
  }
  drawGrid(g) { const gl = this.gl; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); }

  // Three overlapping wave cascades, each a 256x256 inverse FFT on the GPU every frame.
  buildOcean() {
    const gl = this.gl, N = 256, L = [423, 61.7, 9.1], cut = [0, 0.42, 2.8, 1e9];
    let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2831853 * rnd());
    const wd = V3.norm([0.55, 0, 0.83]), Lw = 8.5;
    // Slope steepness (rms) of each cascade is set directly: long lazy swell, a silky mid range, and almost no chop.
    const steep = [.026, .030, .013], roll = [1e9, 2.6, 7];
    const maps = L.map((len, c) => {
      const dk = 6.2831853 / len, amp = new Float32Array(N * N); let total = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const kx = (x < N / 2 ? x : x - N) * dk, ky = (y < N / 2 ? y : y - N) * dk, k = Math.hypot(kx, ky);
        if (k < 1e-4 || k < cut[c] || k >= cut[c + 1] || x === N / 2 || y === N / 2) continue;
        const cs = (kx * wd[0] + ky * wd[2]) / k, sp = [.05, .30, .6][c], spread = sp + (1 - sp) * cs * cs * (cs > 0 ? 1 : .12);
        const p = Math.exp(-1 / (k * k * Lw * Lw)) / (k ** 4.3) * spread * dk * dk * Math.exp(-((k / roll[c]) ** 2));
        amp[y * N + x] = p; total += 2 * p * k * k;
      }
      return amp.map(p => p * steep[c] ** 2 / total);
    });
    const sheet = new Float32Array(N * N * 12); this.band = 0;
    this.cas = maps.map((amp, c) => {
      const h = new Float32Array(N * N * 2), d = new Float32Array(N * N * 4);
      for (let i = 0; i < N * N; i++) { const a = Math.sqrt(amp[i] / 2); h[i * 2] = gauss() * a; h[i * 2 + 1] = gauss() * a; }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x, j = ((N - y) % N) * N + (N - x) % N;
        d.set([h[i * 2], h[i * 2 + 1], h[j * 2], -h[j * 2 + 1]], i * 4);
      }
      // band: beyond this wave index the spectrum is empty (what is left out holds less than a billionth of the energy), so the transform can skip it
      const out = new Float64Array(N / 2 + 1); let all = 0;
      for (let i = 0; i < N * N; i++) { const x = i % N, y = (i - x) / N, m = Math.max(Math.min(x, N - x), Math.min(y, N - y)), e = amp[i] * m * m; out[m] += e; all += e; }
      let band = N / 2; for (let sum = 0; band > 1 && (sum += out[band]) <= all * 1e-9;) band--;
      this.band = Math.max(this.band, band); for (let y = 0; y < N; y++) sheet.set(d.subarray(y * N * 4, (y + 1) * N * 4), (y * 3 + c) * N * 4);
      return {
        L: L[c],
        out: GLX.target([0, 1].map(() => GLX.tex(N, N, { mips: true, wrap: gl.REPEAT, aniso: 12 }))),
      };
    });
    // the mesh reads its displacement no coarser than level 3.6 (SH.oceanV: each cascade has faded out by then)
    for (const c of this.cas) { gl.bindTexture(gl.TEXTURE_2D, c.out.texs[0].tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4); }
    this.h0 = GLX.tex(N * 3, N, { fmt: gl.RGBA32F, nearest: true, data: sheet });
    this.pp = [0, 1].map(() => GLX.target([0, 1].map(() => GLX.tex(N * 3, N, { nearest: true }))));
    this.fftN = N;
    this.buildLiving();
  }
  // The living layer: touch waves (spectral), disturbed plankton, and the reaction-diffusion pattern.
  // All cover one 128 m patch fixed around the viewer (the camera only turns), so touches land exactly where they are made.
  buildLiving() {
    const gl = this.gl, R = gl.REPEAT, M = 512, D = 1024, f32 = { fmt: gl.RGBA32F, nearest: true }, one = o => GLX.target(GLX.tex(M, M, o));
    const clear = t => { GLX.bind(t); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return t; };
    this.ripW = [0, 1].map(() => clear(GLX.target([GLX.tex(M, M, f32), GLX.tex(M, M, f32)]))); this.ripF = [0, 1].map(() => one(f32));
    this.ripOut = clear(one({ wrap: R })); this.stirT = [0, 1].map(() => clear(one({ wrap: R })));
    this.rd = [0, 1].map(() => GLX.target(GLX.tex(D, D, { fmt: gl.RG32F, nearest: true })));
    this.rdOut = GLX.target(GLX.tex(D, D, { fmt: gl.RG16F, mips: true, wrap: R, aniso: 8 }));
    const p = GLX.program("reactSeed", SH.full, SH.reactSeed); GLX.bind(this.rd[0]); GLX.use(p, { uN2: this.n2 }); GLX.tri(); gl.deleteProgram(p.p);
    this.drops = []; this.far = Array.from({ length: 4 }, () => [0, 0, 99, 0]); this.farNext = 0; this.rdClock = 0; this.rdAcc = 0; this.ripQuiet = 150; this.deep = { t: -70, side: 1, yaw: 0 };
    this.simLiving(0, 900);   // grow the first pattern before anyone sees it
  }
  // Disturb the water: a soft push that the wave patch turns into dispersing rings.
  drop(x, z, s, size = 1) {
    const d = Math.hypot(x, z);
    if (d > 54) { if (size >= 1) { this.far[this.farNext] = [x, z, 0, s]; this.farNext = (this.farNext + 1) % 4; } return; }   // outside the wave patch: a simpler ring, drawn where it was aimed
    const r = (.27 + d * .0095) * size, a = -s * r * .21;
    // a touch keeps bobbing for a moment, which gives a train of rings instead of one
    [[0, 1], [.95, -.75], [1.9, .5], [2.85, -.3]].slice(0, size < 1 ? 1 : 4).forEach(([t, k]) => { if (this.drops.length < 96) this.drops.push([x, z, r, a * k, t * (1 + d * .008)]); });
  }
  simLiving(dt, warm = 0) {
    const gl = this.gl, pr = this.pr, uDrop = new Float32Array(48); let n = 0;
    if (dt > 0) this.drops = this.drops.filter(v => { if ((v[4] -= dt) > 0 || n > 11) return true; uDrop.set(v.slice(0, 4), 4 * n++); return false; });
    this.ripQuiet = n ? 0 : this.ripQuiet + dt;
    if (dt > 0 && this.ripQuiet < 45) {      // the wave patch sleeps once it has been still for a while
      const [a, b] = this.ripW; GLX.bind(b); GLX.use(pr.ripStep, { uSt: a.texs[0], uDt: dt, uDropN: n, uDrop }); GLX.tri(); this.ripW = [b, a];
      let src = b.texs[1], [f, g] = this.ripF;
      for (const uVert of [0, 1]) for (const uNs of [8, 64, 512]) { GLX.bind(uVert && uNs === 512 ? this.ripOut : f); GLX.use(pr.fft1, { uA: src, uNs, uVert, uRad: 8 }); GLX.tri(); src = f.texs[0]; [f, g] = [g, f]; }
    }
    // What a touch leaves behind: the rings are gone (slopes under .0001) when the patch falls asleep, their glow (it fades by 1/e in 16 s) long before 150 s. After that neither is computed nor read.
    this.awake = [+(this.ripQuiet < 45), +(this.ripQuiet < 150)];
    if (dt > 0 && this.awake[1]) {
      const [a, b] = this.stirT; GLX.bind(b); GLX.use(pr.stir, { uG: a, uW: this.ripOut, uN2: this.n2, uDt: dt, uTime: this.time, uDropN: n, uDrop }); GLX.tri(); this.stirT = [b, a];
    }
    for (const f of this.far) if ((f[2] += dt) > 14) f[3] = 0;
    // Fixed-rate chemistry: 150 steps a second whatever the frame rate, never more than 6 in one frame.
    if (!warm) this.rdAcc = Math.min(6, this.rdAcc + dt * (this.eco ? 75 : 150));
    if (!warm && this.eco && !(this.frame & 1)) return; // eco: chemistry and sky take turns
    let k = warm || Math.floor(this.rdAcc); if (!warm) this.rdAcc -= k; if (!k) return;
    while (k-- > 0) {
      this.rdClock += 1 / 150; const uSeed = new Float32Array(12);
      if (Math.random() < .012) for (let i = 0; i < 3; i++) uSeed.set([Math.random(), Math.random(), .004 + Math.random() * .006, .35], i * 4);
      const [a, b] = this.rd; GLX.bind(b); GLX.use(pr.react, { uA: a, uG: this.stirT[0], uN2: this.n2, uClock: this.rdClock, uSeed }); GLX.tri(); this.rd = [b, a];
    }
    GLX.bind(this.rdOut); GLX.use(pr.reactPack, { uA: this.rd[0] }); GLX.tri(); GLX.mips(this.rdOut.texs[0]);
  }
  // The night's score: one quiet event at a time in the main view, as phases [begins, full, wanes, over]. Returns 0..1.
  nightEv(name) {
    const lock = this.evLock && this.evLock[name]; if (lock !== undefined) return lock;
    const [a, b, c, d] = World.NIGHT[name] || World.DAY[name], p = this.phase, sm = (x, y, v) => { v = Math.min(1, Math.max(0, (v - x) / (y - x))); return v * v * (3 - 2 * v); };
    return sm(a, b, p) * (1 - sm(c, d, p));
  }
  // The swell breathes over five minutes; for a while in each round the sea lies almost still and becomes a mirror; it also hushes for the eclipse.
  seaState() { const c = .5 + .5 * Math.cos(this.time * 6.2831853 / 310 - .9); return this.seaLock ?? (.2 + .8 * c * c * (3 - 2 * c)) * (1 - .6 * (this.state?.eclipse || 0)); }
  // "The reflection remembers". First the sea falls still (about 23 s from the moment the sun is mostly covered), then the broken arch lies on glass for
  // some 6 s, then this.whole rises 0..1 over 20 s; it falls over 8 s when the light returns. A jump in time clears it.
  wholeStep(dt) {
    const e = this.state.eclipse, hop = Math.abs(this.phase - (this.wholePh ?? this.phase)), ss = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }; this.wholePh = this.phase;
    if (Math.min(hop, 1 - hop) > .004 + dt * .01) { this.totality = 0; this.wholeT = 0; this.hush = null; }
    const lk = this.wholeLock, dark = e > .6, T = this.totality = dark ? (this.totality || 0) + dt : 0;
    this.wholeT = Math.min(1, Math.max(0, (this.wholeT || 0) + (T > 29 ? dt / 20 : dark ? 0 : -dt / 8)));
    // The closing keeps an even pace, a little slower at first, so 12 to 13 of its 20 s can be seen; the shaders ease uWhole once more, which is undone here. The letting go stays as it was.
    const u = this.wholeT, even = u < .1 ? u * u / .18 : u > .9 ? 1 - (1 - u) ** 2 / .18 : (u - .05) / .9;
    this.whole = lk ?? (dark ? .5 - Math.sin(Math.asin(1 - 2 * even ** 1.5) / 3) : ss(u));
    // The sea's own curve. When the light returns a single swell comes in from the horizon and wakes the water behind it.
    if (lk !== undefined) this.hush = { t: -1, a: 1 - (1 - lk) ** 2 };
    else if (dark) this.hush = { t: -1, a: Math.max(ss(T / 23), this.hush && this.hush.t < 0 ? this.hush.a : 0) };
    else if (this.hush) { const h = this.hush; h.t = Math.max(0, h.t) + dt; if (h.t > 48) this.hush = null; }
    const h = this.hush; if (!h) return this.uHush = [0, 0, 0, 0];
    const t = h.t, x = t < 0 ? 1e5 : 13 * (8 - t) + 1396 * Math.exp(-t / .7) - (t > 8 ? 1.4 * (t - 8) ** 2 : 0);   // crosses the arch's reflection just as uWhole falls
    return this.uHush = [x, h.a, t < 0 ? 0 : 1.1 * h.a * Math.min(1, t / 2), 0];
  }
  // The bloom that crosses the water in the night's score: the front stands far out when the event begins and reaches us as it wanes.
  plankStep() {
    const v = this.nightEv("plankton"), [a, , , d] = World.NIGHT.plankton, q = Math.min(1, Math.max(0, (this.phase - a) / (d - a)));
    return { uPlk: [Math.exp(6.1 - 4.9 * q), v, 0, 0] };
  }
  // "The sleeper's dream", nightEv("dreamSea"): once we have looked at the sleeper for a while the water below the figure calms and shows what it dreams of.
  // While the circle is whole, something immense passes asleep under the giant's reflection, and is gone before the sun returns.
  // First the finished circle has the glass to itself for six seconds and more. Returns the azimuth of its middle from the giant's, its presence, how deep it lies, and its clock. this.beneath (0..1) is free for the music to follow.
  beneathStep() {
    const T = this.beneathLock ?? (this.whole > .5 ? this.totality : 0), ss = (a, b) => { const x = Math.min(1, Math.max(0, (T - a) / (b - a))); return x * x * (3 - 2 * x); };
    this.beneath = T > 0 ? ss(55.8, 62.5) * (1 - ss(65, 72)) : 0;
    return [.52 - .017 * (T - 56), this.beneath, .05 * (1 - ss(55, 65)) + .05 * ss(64, 74), T];
  }
  dreamSeaStep(dt) {
    const m = World.MONUMENTS.find(m => m.prog === "sleeper"), ex = 150, X = m.pos[0] + Math.cos(m.yaw) * ex, Z = m.pos[2] - Math.sin(m.yaw) * ex, D = Math.hypot(X, Z);   // ex: the closed eye, along the body
    const az = Math.atan2(X, -Z), off = Math.abs(Math.atan2(Math.sin(this.yaw - az), Math.cos(this.yaw - az))), k = this.dreamSeaT || 0, lock = this.evLock && this.evLock.dreamSea !== undefined;
    this.dreamSeaT = lock ? 1 : Math.min(1, Math.max(0, k + (off < (k > 0 ? .62 : .42) ? dt / 25 : -dt / 12)));
    const l = this.nightEv("dreamSea") * this.dreamSeaT, ss = (a, b) => { const x = Math.min(1, Math.max(0, (l - a) / (b - a))); return x * x * (3 - 2 * x); };
    this.dreamSea = ss(.3, 1);   // the calm comes first, the planet after it
    return { uDrm: [X / D, Z / D, ss(0, .6), this.dreamSea], uDrmS: Math.sin(.24 + .30 * Math.sin((this.weather.t || 0) * .0041 - .9)) };
  }
  // The leviathan passes once a day, in the long midday: out of the mist, by, and away, dwindling into the mist above the horizon.
  // Its place follows the hour alone; its presence is eased, so scrubbing through its window never makes it jump into view. Test: evLock.whale = 0...84 is how far along it is (its window ends where the haze has taken it).
  // By day the high veil keeps thin in front of the whale and the great medusa (SH.sky, clouds). uDayl: 1 while the clouds wear their day colours.
  clear() {
    const S = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); }, p = this.phase - (this.phase > .7), k = S(-.030, .004, p) * (1 - S(.355, .405, p)), m = this.medusae[0].pos, L = this.lev;
    return { uDayl: k, uClr: [...V3.norm(m), .55 * k, ...(L ? V3.norm(L.uLvA.slice(0, 3)) : [0, -1, 0]), L ? .65 * k * Math.min(1, L.uLvB[1]) : 0] };
  }
  levStep(dt) {
    const S = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); }, w = World.DAY.whale, lock = this.evLock && this.evLock.whale;
    const u = lock ?? (this.phase - w[0]) / .1905, on = lock !== undefined || this.nightEv("whale") > 0; let L = this.levNow; const wide = Math.min(1, Math.max(.42, this.halfW()) / .82);
    if (!L && on) L = this.levNow = { u, k: u < .03 || lock !== undefined ? 1 : 0, dir: -1, c: .10 };
    if (L) { const far = Math.abs(u - L.u) > .02 + dt * .02; if (on && !far) { L.u = u; L.k = Math.min(1, L.k + dt / 4); } else if ((L.k -= dt / 3) <= 0) L = this.levNow = null; }
    this.lev = null; return;
    const up = S(.55, .95, wide) * .28 + .72, at = u => { const a = .14 * (1 - wide) + wide * (((((.027) * u + .786) * u - .827) * u - .857) * u + .205), e = .055 + up * ((((((.037) * u - .794) * u + 1.310) * u - .082) * u + .064) - .055), D = 2700 + 2900 * (1 - S(-.2, .5, u)) + 1500 * S(.62, 1, u); return [Math.sin(a) * D, D * e, -Math.cos(a) * D]; }; // out of the haze by the horizon, up between the arch and the rings and clear of both, then higher and slower on the left, where it fades before the edge of the picture
    const q = at(L.u + .0042 * Math.sin((this.time % (400 * Math.PI)) * .50 - 1.2)), a = at(L.u - .004), b = at(L.u + .004), th = Math.atan2(q[0], -q[2]), vx = b[0] - a[0], vz = b[2] - a[2];
    // It gathers way with each stroke of the tail and glides between them (the .0042 above, on the clock of SH.levV).
    // It never shows itself straight from behind or in front: the heading keeps to a three-quarter view.
    const side = Math.max(1e-3, L.dir * (vx * Math.cos(th) + vz * Math.sin(th))), ang = .85 * Math.tanh(Math.atan2(vx * Math.sin(th) - vz * Math.cos(th), side) / .95), turn = S(.42, .62, L.u) * (1 - S(.72, .95, L.u)); L.ang = L.ang === undefined ? ang : L.ang + (ang - L.ang) * (1 - Math.exp(-dt / 5));
    this.lev = { uLvP: Math.atan2(b[1] - a[1], Math.hypot(vx, vz)) * .85, uLvA: [...q, 1180], uLvB: [th + (L.dir > 0 ? -L.ang : Math.PI + L.ang), Math.min(1, L.k) * S(0, .10, L.u) * (1 - S(.76, .86, L.u)) * (.88 + .10 * (this.state?.night || 0)), -L.dir * (.36 + .10 * turn) * (1 - .85 * S(.54, .78, L.u))] };
  }
  // Lanterns: when the night's score calls them, eighteen small medusae surface one by one right of the gate and swim upward in one loose drift, past the dark beside the rings.
  // Their clock starts with the call and runs in seconds, so nobody hurries; leaving that hour by hand lets them fade. evLock shows them at their fullest.
  bloomStep(dt) {
    const D = 80, wide = Math.min(1, Math.max(.42, this.halfW() / .84)), ev = this.nightEv("lanterns"), lock = this.evLock && this.evLock.lanterns, w = World.NIGHT.lanterns, here = this.phase > w[0] - .001 && this.phase < w[3] + .010;
    if (lock !== undefined) { this.bloomers = lock > 0 ? { uBod: this.lanternBodies((this.bloomAt ?? .50) * D, 0, World.LANTERN_NIGHTS[0], wide, lock) } : null; return; }
    if (this.bloomT == null && ev > 0) { this.bloomT = 0; this.bloomK = 1; this.bloomAz = Math.abs(Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw))) < 1 ? 0 : this.yaw; this.bloomSeed = World.LANTERN_NIGHTS[this.bloomN = ((this.bloomN ?? -1) + 1) % World.LANTERN_NIGHTS.length]; }
    if (this.bloomT == null) return this.bloomers = null;
    this.bloomT += dt; this.bloomK = Math.max(0, Math.min(1, this.bloomK + (here ? dt : -dt) / 4));
    if (this.bloomK <= 0 || (this.bloomT > D && ev <= 0)) return this.bloomers = this.bloomT = null;
    this.bloomers = { uBod: this.lanternBodies(this.bloomT, this.bloomAz, this.bloomSeed, wide, this.bloomK * Math.min(1, ev * 1.6 + Math.min(1, Math.max(0, (24 - this.bloomT) / 4)))) };
  }
  // The four near medusae closest to where we look: position on the sea, size, colour, strength.
  // The lanterns, far to near, as pure functions of the seconds since their call: nothing is stored, so they move alike at every frame rate.
  static LANTERNS = 18;
  static LANTERN_NIGHTS = [35.8, 74.95, 38.72, 35.1, 37.82, 97.62]; // one a night
  // who surfaces where, left (a) to right (r), body by body, on wide and on tall frames: searched so that no two bodies knot, neither with each other nor with the small pair
  static LANTERN_LANES = { 35.8: ["fdechrgjkimqolnpab", "dcmqbjoklrenpgihfa"], 74.95: ["fnecdhqpgolirkjmab", "rfbgoiqcadehpmkljn"], 38.72: ["kpljmidqecrhnogfab", "dfiplnkbqrcogmhjea"], 35.1: ["cdiflmejhpkgronqab", "dbkphionqrelmfjgca"], 37.82: ["koepnlmfdrghiqjcab", "dhjmcplonreqgfikba"], 97.62: ["frghloknicpdejmqab", "gqldjahficbkrmnoep"] };
  static STROKE = [-.3419, .3967, -.1879, -.0550, -.0155, -.0672]; // speed within a stroke, cosine and sine of three harmonics
  lanternBodies(T0, az0, seed, wide, k) {
    const N = World.LANTERNS, HX = World.STROKE, lanes = World.LANTERN_LANES[seed], out = new Float32Array(N * 16), fr = x => x - Math.floor(x), mix = (a, b, x) => a + (b - a) * x, st = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
    const h = n => fr(Math.sin(n * 12.9898 + seed * 7.31) * 4375.5453), tall = st(.68, .56, wide), sin = Math.sin;
    for (let i = 0; i < N; i++) {
      const a = h(i + .13), b = h(i + 37.7), c = h(i + 71.3), d = h(i + 113.9), e = h(i + 151.1), f = h(i + 197.7), gi = (i + .5) / N, big = st(.66, .97, gi), D = 1500 - 1230 * gi ** 1.5 + 90 * (d - .5);
      // They surface one by one: first one, then another, then many. Each keeps its own lane (neighbours in time are far apart in place), so the drift never knots.
      const rk = (i * 5 + 3) % N, ln = lanes ? mix(lanes[0].charCodeAt(i) - 97, lanes[1].charCodeAt(i) - 97, tall) / 17 + .02 * (a - .5) : fr(rk * .382 + .70), start = mix(4, 6, tall) + mix(32 * (rk / (N - 1)) ** .85, 31 * (rk / (N - 1)) ** .70, tall) + 1.5 * b, life = mix(56 + 6 * c, 62, big), t = T0 - start, l = Math.max(0, t / life);
      if (t <= -6 || l >= 1 || (tall && rk % 3 === 2)) continue;
      const size = (10 + 6 * c * c + 4 * b) * (.70 + D / 1500) * mix(1, 1.05, big) * mix(.74 + .62 * h(i + 311.7), 1.3, tall);
      // They swim: every stroke is a soft push along the body's own axis and a long glide that slows down. The small beat faster, and nobody keeps strict time.
      const rate = mix(.160, .116, st(9, 24, size)) + .012 * (b - .5), ph = t * rate + a * 7 + .14 * sin(t * .13 + e * 6.283), w = 6.2831853 * (ph - .06), V = rate * mix(2.75, 2.45, big);
      // u: the way swum, in bell radii; its rate is V, a little less while they leave the water, times the speed within a stroke (push and drag, as three harmonics: from .45 to 1.7 times the mean).
      const ease = .4 * Math.exp(-t / 8), u = V * (t - 3.2 * (1 - ease * 2.5)) + V * (1 - ease) / rate * ((HX[0] * sin(w) - HX[1] * Math.cos(w)) / 6.2831853 + (HX[2] * sin(2 * w) - HX[3] * Math.cos(2 * w)) / 12.566371 + (HX[4] * sin(3 * w) - HX[5] * Math.cos(3 * w)) / 18.849556);
      // The path is a gentle curve, mostly upward: one loose stream leaning left, those on the left more, so that it opens like a fan into the dark beside the rings; tall screens have their own lanes, clear of the gate.
      const az = az0 + mix(mix(mix(-.08, .29, ln), mix(-.17, .21, ln), big), mix(.045 + .8 * size / D, .37, ln), tall), m = mix(mix(-.46, -.16, ln), mix(-.26, -.10, ln), tall), A = .15 + .08 * d, wx = .22 + .05 * c, px0 = rk * 2.2 + e, B = .13, mz = .20 * (f - .5), wz = .19, pz0 = f * 6.283;
      const slope = u => [m + A * sin(wx * u + px0), mz + B * sin(wz * u + pz0)], X = size * (m * u - A / wx * (Math.cos(wx * u + px0) - Math.cos(px0))), Z = size * (mz * u - B / wz * (Math.cos(wz * u + pz0) - Math.cos(pz0))), y = size * (u - 1.3);
      // The axis is the direction of the path, and what trails behind still points along the way it has come. Some show the crown and some the open bell: a lean toward us or away, which the path does not show.
      const cs = Math.cos(az), sn = sin(az), show = .72 * (h(i + 233.3) - .5) + .10 * sin(T0 * .05 + d * 6.283), tilt = u => { const [x, z] = slope(u); return [x * cs - (z + show) * sn, x * sn + (z + show) * cs]; };
      const p = [sn * (D - Z) + cs * X, y, -cs * (D - Z) + sn * X, ph], n0 = tilt(u), n1 = tilt(u - 2.2), px = 2 * Math.tan(this.vfov0 / 2) / 900 * D / size, seen = st(0, .05, l) * (1 - st(.72, .97, l)) * k;
      let wave = fr((T0 + f * 45) / 45) * 45 * .36 - 1.4; if (wave > 5) wave = 9;
      out.set([p[0], p[1], p[2], size, p[3], fr(.13 + i * .377 + seed * .31), wave, .2, n0[0], n0[1], .4 * n0[0] - n1[0], .4 * n0[1] - n1[1], (i * 5 + Math.floor(seed * 3)) % 6 === 0 ? 1 : 0, seen, st(-6, 0, t) * (1 - st(-.4, 1.8, y / size)) * k, 1 + Math.min(5, px * 60)], i * 16);
    }
    return out;
  }
  // One whole small medusa as a single index list, back to front: air, water glow, far tentacles, inside of the bell, stomach, arms, outside, near tentacles.
  lanternMesh(nt, joints, nx, ny, na, ax, ay) {
    const gl = this.gl, ix = [], sx = nx >> 1, sy = ny >> 1, grid = (o, nx, ny) => { for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = o + y * (nx + 1) + x; ix.push(i, i + 1, i + nx + 1, i + 1, i + nx + 2, i + nx + 1); } };
    const strip = (o, n) => { for (let i = 0; i < n - 2; i++) ix.push(o + i, o + i + 1, o + i + 2); }, tent = (a, b) => { for (let k = a; k < b; k++) strip(8 + k * joints * 2, joints * 2); };
    const inner = 8 + nt * joints * 2, bellN = (nx + 1) * (ny + 1), organ = inner + bellN, arms = organ + (sx + 1) * (sy + 1), armN = (ax + 1) * (ay + 1), outer = arms + na * armN;
    strip(0, 4); strip(4, 4); tent(0, nt >> 1); grid(inner, nx, ny); grid(organ, sx, sy); for (let i = 0; i < na; i++) grid(arms + i * armN, ax, ay); grid(outer, nx, ny); tent(nt >> 1, nt);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW);
    return { b, n: ix.length, u: { uLm: [inner, organ, arms, outer], uLt: [nt, joints, na, ax], uLg: [nx, ny, sx, sy] } };
  }
  medusaLight() {
    const C = [[1, .46, .36], [.16, .66, .78], [.52, .46, .92]], P = [], Q = [], off = a => Math.abs(Math.atan2(Math.sin(a - this.yaw), Math.cos(a - this.yaw)));
    const near = this.medusae.filter(m => (m.dist0 < 1100 || this.medusae.indexOf(m) < 3) && m.pos).sort((a, b) => off(a.az) - off(b.az)).slice(0, 4);
    for (let i = 0; i < 4; i++) { const m = near[i]; if (!m) { P.push(0, 0, 0, 0); Q.push(0, 0, 0, 0); continue; } P.push(m.pos[0], m.pos[2], m.pos[1], m.size * 2.3); if (m.dist0 > 1100) { const s = this.state || {}; Q.push(1, .60, .40, .032 * Math.min(1, (s.night || 0) + (s.eclipse || 0)) * (1 + .9 * m.glow)); } else Q.push(...C[m.sp], .075 * Math.min(1, 520 / m.dist) * (1 + .9 * m.glow + 1.2 * (m.ansU?.[2] || 0))); }
    return { uGlwP: P, uGlwC: Q };
  }
  // Every few minutes something vast crosses beneath the surface. Returns x, z, heading, presence.
  // In the quiet minutes of the night a held or a bright note is sometimes answered by a wide glow, far out on the water: about ten seconds long, slow to rise,
  // never twice within 22 s, and never while one of the night's own events is on. note() asks; floLock (0..1) shows it at that point of its life.
  floStep(dt) {
    const ev = n => this.nightEv(n), ask = this.floAsk, D = 11; this.floRest = Math.max(0, (this.floRest ?? 8) - dt); if (ask) ask.age += dt;
    const calm = this.state.night > .6 && this.state.eclipse < .05 && Math.max(ev("aurora"), ev("lanterns"), ev("plankton"), ev("portalDawn")) < .35;
    if (this.floLock !== undefined) this.flo = { t: this.floLock * D, az: this.yaw - .04, l: 4.45, dir: 1, k: 1, tint: .3 };
    else if (!this.flo && ask && ask.age < 1 && calm && !this.floRest) {
      const side = ask.pan >= 0 ? 1 : -1; this.floRest = 22 + Math.random() * 9;
      this.flo = { t: 0, az: this.yaw + side * (.06 + Math.random() * .22), l: 4.25 + Math.random() * .4, dir: -side, k: .75 + .25 * ask.vel, tint: Math.min(1, Math.max(0, (ask.midi - 52) / 34)) };
    }
    if (ask && ask.age >= 1) this.floAsk = null;
    const f = this.flo; if (!f) return [0, 0, 0, 0]; f.t += dt; if (f.t >= D) { this.flo = null; return [0, 0, 0, 0]; }
    const u = f.t / D, e = Math.sin(Math.PI * Math.pow(u, .8)) ** 2; return [f.az + f.dir * .20 * (u - .5), f.l + .25 * u, e * f.k * .36, f.tint];
  }
  deepOne(dt) {
    const l = this.deep, T = 75; l.t += dt;
    if (l.t > T) { l.t = -210 - Math.random() * 90; l.side = -l.side; }
    if (l.t < 0) { l.yaw = this.yaw; return [0, 0, 0, 0]; }
    const u = l.t / T, x = (u * 2 - 1) * 46 * l.side, z = -(33 + 6 * Math.cos(u * 5)), c = Math.cos(l.yaw), s = Math.sin(l.yaw), dx = 92 * l.side, dz = 30 * Math.sin(u * 5);
    return [x * c - z * s, x * s + z * c, Math.atan2(dx * s + dz * c, dx * c - dz * s), Math.max(0, Math.sin(Math.PI * u)) ** .6];
  }
  // The panorama changes slowly, so a sharp one is refreshed a quarter at a time; then smeared copies are made for the water.
  // The face is drawn whole for every frame, at about the size it is seen: its finest swirls move, and any mix of two moments would soften them now and then.
  sizeGiant(px) {
    const want = (this.eco ? 0.9 : 1.1) / (2.06 * px), n = [384, 512, 640, 768, 896, 1152].find(s => s >= want) || 1152;
    if (!this.giant || this.giant.w !== n) { GLX.free(this.giant); GLX.free(this.giantF); this.giant = GLX.target(GLX.tex(n, n, { mips: true })); this.giantF = GLX.target([GLX.tex(n, n, { fmt: this.gl.RGBA32F, nearest: true }), GLX.tex(n, n, { fmt: this.gl.RGBA32F, nearest: true })]); this.giantNew = true; }
    return this.giant;
  }
  // The mirrored sky, for the sea and the portal's skin: whole for every frame. Refreshed in parts, it stepped whenever the light was changing.
  sizePano() {
    const w = this.eco ? 768 : 1024;
    if (!this.panoT || this.panoT.w !== w) {
      GLX.free(this.panoT); GLX.free(this.panoB); GLX.free(this.panoL);
      this.panoL = GLX.target(GLX.tex(w / 2, w / 4));
      this.panoT = GLX.target(GLX.tex(w, w / 2, { mips: true, wrapS: this.gl.REPEAT })); this.panoB = GLX.target(GLX.tex(w / 2, 512, { wrapS: this.gl.REPEAT }));
    }
    // The part of it the water in view can mirror, laid out like the picture. Its size goes by the angle one pixel covers, about a quarter of what the water softens (eco: half), not by the screen.
    const px = this.eco ? .0054 : .0027, asp = this.w / this.h, ty = Math.max(Math.tan(this.vfov0 / 2) * this.lens(), Math.min(1, .45 / asp)), a = 16 * Math.round((ty * asp + .09) / px / 8), b = 16 * Math.round((ty + .09) / px / 8); // the same at every zoom, and whole at every mip level: otherwise the mirrored planet shakes while the view zooms
    if (!this.winT || this.winT.w !== a || this.winT.h !== b) { GLX.free(this.winT); GLX.free(this.winR); [this.winR, this.winT] = (this.eco ? [1, 3] : [2, 4]).map(top => { const t = GLX.tex(a, b, { mips: true }), T = this.gl.TEXTURE_2D; this.gl.texParameteri(T, this.gl.TEXTURE_MAX_LEVEL, top); return GLX.target(t); }); }
    return this.panoT;
  }
  renderPano(env) {
    const gl = this.gl, c = this.cam, [tx, ty] = c.tan, low = Math.atan(ty) - c.pitch + .02, t = .6 * (Math.sin(low) + .3), fwd = Math.cos(low) - t * .3;
    // The directions that water in view can reflect: the view itself and what waves of slope .3 add. Looking further down, or with rings on the water: all round.
    const calm = Math.atan2(tx, Math.cos(c.pitch) - ty * Math.abs(Math.sin(c.pitch))) + Math.atan(t / fwd) + .1, half = low > .5 || this.awake[0] ? 9 : calm;
    // Runs draw() for the columns from..from+n of a map w wide that goes all the way round.
    const cols = (w, h, from, n, draw) => { const x0 = ((from % w) + w) % w; gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, 0, Math.min(n, w - x0), h); draw(); if (x0 + n > w) { gl.scissor(0, 0, x0 + n - w, h); draw(); } gl.disable(gl.SCISSOR_TEST); };
    // The round map is read only softly (light on stone and creatures, the smeared sky far out), so one pixel in four is worked out. Except round the sun's small disc.
    const A = this.panoT, W = A.w, H = A.h, L = this.panoL, s = env.uSun;
    GLX.bind(L); GLX.use(this.pr.pano, env, { uPx: .006, uMir: 0 }); GLX.tri();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, L.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, A.f); gl.blitFramebuffer(0, 0, L.w, L.h, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    if (s[1] > -.05) { GLX.bind(A); gl.uniform1f(this.pr.pano.u.uPx.loc, .003); cols(W, H, Math.floor((Math.atan2(s[0], -s[2]) / 6.2831853 + .5) * W) - (W >> 5), W >> 4, () => GLX.tri()); }
    GLX.mips(A.texs[0]);
    // The sharp one: what a still sea would mirror into this very picture, and a margin of .09 rad for the waves. Rows above the horizon are never read.
    const N = this.winR, X = 1 + .09 / tx, Y = 1 + .09 / ty, px = 2 * X * tx / N.w, hz = -Math.tan(c.pitch) / ty / Y, rows = Math.min(N.h, Math.ceil((hz * .5 + .5) * N.h) + 16);
    env.uWin = [1 / X, 1 / Y, .9 / px];
    if (rows > 16) { GLX.bind(N); GLX.use(this.pr.pano, env, { uTan: [tx * X, ty * Y], uPx: px, uMir: 1 }); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, N.w, rows); GLX.tri(); GLX.mips(N.texs[0]); GLX.bind(this.winT); GLX.use(this.pr.soften, { uSrc: N, uLv: this.eco ? 1 : 2 }); GLX.tri(); gl.disable(gl.SCISSOR_TEST); GLX.mips(this.winT.texs[0]); }
    GLX.bind(this.panoB); GLX.use(this.pr.smear, { uSrc: A, uSky: 1, uSpan: 1, uSpanX: 6.2832 });
    // Only the sea reads this one, so it is drawn (every frame) for those directions alone.
    if (half > 3) return GLX.tri();
    const w = this.panoB.w; cols(w, this.panoB.h, Math.floor(((c.yaw - half) / 6.2831853 + .5) * w) - 2, Math.ceil(half / 3.1415927 * w) + 4, () => GLX.tri());
  }
  // The cheapest build of the sea that gives the same picture right now (see oceanF).
  seaProgram(e) {
    const rare = e.uLev[3] > 0 || e.uDrm[3] > 0 || e.uBen[1] > 0 || e.uHush[1] > 0 || e.uHush[2] > 0;
    return rare ? this.pr.ocean : e.uNight > .15 && e.uEcl < .1 ? this.pr.oceanCalm : this.pr.oceanDay;
  }
  simOcean() {
    const gl = this.gl, n = this.fftN, m = this.band, pr = this.pr; let [a, b] = this.pp;
    // The rows first: only those that hold any waves (two strips, the low positive and the low negative ones). Then the columns, all of them.
    const strips = () => { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, n * 3, m + 1); GLX.tri(); gl.scissor(0, n - m, n * 3, m); GLX.tri(); gl.disable(gl.SCISSOR_TEST); };
    GLX.bind(a); GLX.use(pr.spectrum, { uH0: this.h0, uLen: this.cas.map(c => c.L), uTime: (this.time * .62) % 900 }); strips();
    for (const uVert of [0, 1]) for (let uNs = 4; uNs < n || (!uVert && uNs === n); uNs *= 4) {      // 256 = 4^4
      GLX.bind(b); GLX.use(pr.fft, { uA: a.texs[0], uB: a.texs[1], uNs, uVert, uTile: 0, uBand: uNs === 4 ? m : n }); if (uVert) GLX.tri(); else strips(); [a, b] = [b, a];
    }
    this.cas.forEach((c, uTile) => { GLX.bind(c.out); GLX.use(pr.fftEnd, { uA: a.texs[0], uB: a.texs[1], uNs: n, uVert: 1, uTile, uBand: n }); GLX.tri(); });
    for (const c of this.cas) c.out.texs.forEach(t => GLX.mips(t));
  }

  // Creatures. Species: 0 mane, 1 lantern, 2 comb. Everything except glow is a function of time, so the
  // composition holds for hours: each medusa wanders slowly around its own anchor.
  spawn() {
    // Course bounds in radians: azimuth bias, lateral reach, vertical reach. Neighbours favour opposite sides.
    const m = (sp, az, dist, y, size, seed, course) => ({ course, sp, az0: az, dist0: dist, y0: y, size, seed, ph0: seed * 7.3, rate: .066 + 2.0 / (size + 25), glow: 0, want: 0 });
    this.medusae = [
      m(0, .57, 440, 128, 51, .13), // the hero: low right, its whole dome inside the frame, leaning toward the giant
      m(1, -.165, 1010, 86, 36, .83), m(0, -.092, 1350, 69, 38, .29), // the pair: they keep to the open air between the arch and the outermost ring, low over the sea
      m(1, .90, 330, 109, 44, .71, [-.002, .024, .040]), m(2, 2.12, 760, 250, 54, .19, [0, .105, .076]), m(0, 1.16, 1500, 330, 60, .55, [.022, .046, .036]),
      m(2, -1.28, 420, 150, 54, .91, [.045, .112, .102]), m(1, -1.62, 900, 235, 52, .07, [-.021, .052, .047]), m(0, -2.08, 620, 258, 58, .67, [0, .085, .060]),
      m(0, 2.86, 470, 205, 66, .43, [.094, .115, .118]), m(1, 2.62, 820, 210, 46, .97, [-.054, .060, .049]),
      ...[[1, .205, 2500, 60, 21, .62], [0, .268, 2900, 44, 20, .47], [1, .640, 2700, 74, 22, .22]].map(a => Object.assign(m(...a), { tiny: true })), // three more, so far out that they are little more than lights in the haze; only after dusk
      m(1, 0, 1200, 60, 17, .38), // the passer: crosses behind the arch once a night (placed in stepCreatures)
    ];
  }
  stepCreatures(dt) {
    const t = this.time, TAU = 6.2831853, sin = Math.sin;
    // Keep the bell inside the side of the resting frustum, allowing for sway and the open skirt.
    const hero = this.medusae[0], asp = this.w / this.h, tx = this.halfW(), tall = asp < 1;
    const n = Math.min(1.05, Math.max(0, (.80 - tx) / .2));
    // Leave the original anchors in place for the sunset clouds and the light wave.
    let center, elevation;
    if (tall) {
      hero.az0 = -.21; hero.dist0 = 560;
      center = -.275 - .08 * Math.max(0, .75 - asp) + Math.min(.063, Math.max(0, .45 - asp));
      elevation = .333 + Math.max(0, Math.atan(Math.min(1.15, .42 / asp)) - .45);
      hero.course = [0, .010, .043];
    } else {
      hero.az0 = Math.atan(.775 * tx) + .075 * n; hero.dist0 = 520 + 200 * n;
      hero.y0 = hero.dist0 * (.325 - .135 * n);
      const edge = Math.min(.807, Math.atan(tx) - .113 + .05 * n - .09 * Math.min(.2, Math.max(0, tx - .95)));
      const reach = Math.min(.068, .032 + .32 * Math.max(0, edge - .62));
      center = edge - reach;
      // At the eclipse, at sunset and under the aurora the view rests low: there is no room above, so it glides sideways, a little higher near the rings and lower away from them.
      elevation = Math.atan(.325 - .135 * n) - .022;
      hero.course = [0, reach, .012];
    }
    const heroHeight = Math.tan(elevation);
    // The small pair: the tall teal one leads, near and close by the arch; the rosy one is smaller, further out, and answers each of its strokes about two seconds later.
    // Both sway only as far as the open air between the arch and the outermost ring allows, and trail their arms in the sea.
    [-.167, -.092].forEach((a, i) => { const j = this.medusae[1 + i], o = i * .9; j.az0 = a + (tall ? .23 : 0) + [.004, .007][i] * sin(t * TAU / 290 + o) + .0045 * sin(t * TAU / 37 - o); j.y0 = [86, 69][i] * (1 + .035 * sin(t * TAU / 210 - o)); j.rate = .118; j.ph0 = 6.06 - .26 * i; j.bob = [.26, .24][i]; j.swayA = [8.67, .67][i]; });
    // Once a night the hero drifts far out over the sea, always whole in the frame, and comes home. The filter absorbs any scrubbing.
    const away = this.nightEv("heroAway"), W1 = World.NIGHT.heroAway, qq = Math.min(1, Math.max(0, (this.phase - W1[1] + .02) / (W1[2] - W1[1] + .04))), q3 = qq * qq * (3 - 2 * qq);
    const goal = [away * (tall ? -.06 : .03 - .10 * q3), away * 420, 0], go = this.heroOff ??= goal.slice(), ek = 1 - Math.exp(-dt / 2.5);
    this.heroLean = (goal[0] - go[0]) * 5; goal.forEach((g, i) => go[i] += (g - go[i]) * ek);
    // Shift the teal one's course and its distant neighbour together on wide screens, stopping short of the comb.
    { const v = Math.min(1, Math.max(0, (asp - 1.80) / .25)), sh = Math.min(.61, Math.max(v * v * (3 - 2 * v) * Math.max(0, Math.atan(tx) + .32 - .90), Math.atan(tx) - .683)); this.medusae[3].az0 = .90 + sh; this.medusae[5].az0 = 1.16 + sh; }
    const per = 34, turn = Math.floor(t / per), k = t - turn * per, back = turn % 2 ? -1 : 1;
    for (const j of this.medusae) {
      const s = j.seed * 40;
      j.ph = (j.ph0 + t * j.rate) % 1024;
      const f = j.ph % 1, lift = f < .42 ? .5 - .5 * Math.cos(Math.PI * f / .42) : .5 + .5 * Math.cos(Math.PI * (f - .42) / .58);
      const cal = j === hero ? .4 : j.bob ? .2 : 1; // the hero keeps closer to its place
      if (!j.course) j.az = j.az0 + sin(t * TAU / 1130 + s) * cal * Math.min(.022, 24 / j.dist0) + sin(t * TAU / 97 + s) * (j.bob ? 1.5 : 3) / j.dist0;
      j.dist = j.dist0 * (1 + .05 * cal * sin(t * TAU / 830 + s * 1.7));
      if (j === hero) j.dist += go[1];
      let y = (j === hero ? heroHeight * j.dist : j.y0) * (1 + (j === hero ? .01 : .03) * sin(t * TAU / 1490 + s * 2.3)) + (lift - .5) * j.size * (j.bob || .16) + sin(t * TAU / 71 + s * 3) * j.size * .06;
      let bank = 0;
      if (j.course) {
        // A little extra travel through the squeeze, then coast. The clock never resets at dawn.
        const [bias, width, height] = j.course, clock = t + .28 * sin(2 * Math.PI * (j.ph - .32));
        const wideHero = j === hero && !tall;
        const a = wideHero ? .022 : j === hero ? .0187 : .015 + .004 * j.seed;
        const b = wideHero ? .0167 : .024 - .005 * j.seed;
        // Round the lateral turns with a climb or dive. Vary the phase lag so successive arcs differ.
        const x = a * clock + s, z = b * clock + 2.3 * s;
        const v = x + (j.seed < .5 ? 1.57 : -1.57) + .56 * sin(.0067 * clock + s);
        const dx = .74 * sin(x) + .26 * sin(z), dy = .76 * sin(v) + .24 * sin(.0113 * clock + s);
        // Keep swimming through the nightly retreat, with a shorter apparent stroke at depth.
        const home = j === hero ? 1 - .32 * go[1] / 420 : 1;
        j.az = (j === hero ? center + .42 * go[0] : j.az0) + home * (bias + width * dx);
        const rise = (height * dy - (wideHero ? .8 * width * dx : 0)) * home;
        const base = j === hero ? elevation : Math.atan(j.y0 / j.dist0);
        y += j.dist * (Math.tan(base + rise) - (j === hero ? heroHeight : j.y0 / j.dist0));
        bank = home * width * (.74 * a * Math.cos(x) + .26 * b * Math.cos(z)) * 20;
      }
      const sa = sin(j.az), ca = Math.cos(j.az);
      j.pos = [sa * j.dist, y, -ca * j.dist];
      const lx = u => .20 * sin(u * TAU / 118 + s) + .10 * sin(u * TAU / 53 + s * 2), lz = u => .15 * sin(u * TAU / 139 + s * 3) + .10;
      const lean = j === hero ? (tall ? .18 : -.26) : 0, lk = lean ? .4 : 1;
      j.tilt = [lean + lk * lx(t) + (j === hero ? Math.max(-.3, Math.min(.3, this.heroLean)) : 0), lk * lz(t), (lx(t) - lx(t - 5)) * .9, (lz(t) - lz(t - 5)) * .9];
      if (j.course) {
        j.tilt[0] += bank * ca; j.tilt[1] += bank * sa;
        j.tilt[2] -= .42 * bank * ca; j.tilt[3] -= .42 * bank * sa;
      }
      if (j.bob) j.tilt[0] += .10 * sin(t * TAU / 37 + j.swayA); // they lean into their sway
      if (j.sp === 2) { j.tilt[0] += .26 * sin(j.az); j.tilt[1] -= .26 * Math.cos(j.az); } // the flat ones lean their crown away from us, so the disc opens and never closes to a line
      // Hand the slow wave of light from neighbour to neighbour, then back.
      const az = ((j.az0 + Math.PI) % TAU + TAU) % TAU / TAU; j.wave = (k - (back > 0 ? az : 1 - az) * 16) * .36 - 1.4;
      if (j.wave > 4.6) j.wave = 9;
      // Notes ask for light; the body answers softly.
      j.want *= Math.exp(-dt * .55); j.glow += (j.want - j.glow) * (1 - Math.exp(-dt * 1.6));
    }
    for (const j of this.medusae) { // answers under way: seconds since the touch, and how strong
      const a = j.ans; if (!a) { j.ansU = [9, 0, 0]; continue; }
      a.t += dt; const e = (x, y) => { const v = Math.min(1, Math.max(0, (a.t - x) / (y - x))); return v * v * (3 - 2 * v); }, lamp = e(0, 1.5) * (1 - e(2.2, 7.5));
      j.ansU = [-.7 + 4.9 * (.55 * e(.7, 9) + .45 * Math.min(1, Math.max(0, (a.t - .7) / 8.3))), a.k * e(.5, 1.8) * (1 - e(7, 9.6)), a.k * lamp];
      const b = .10 * a.k * e(.2, 3) * (1 - e(4, 9.6)), l = Math.hypot(j.pos[0], j.pos[2]); j.tilt[0] -= b * j.pos[0] / l; j.tilt[1] -= b * j.pos[2] / l; // a small bow toward whoever touched it
      if (a.next && a.t > 3.4) { const n = a.next; a.next = null; if (!n.ans) n.ans = { t: 0, k: .4 }; }
      if (a.t > 9.6) j.ans = null;
    }
    {   // The passer follows a level line behind the arch while it is morning on the other side.
      const j = this.medusae[this.medusae.length - 1], g = World.MONUMENTS[0].pos, w = World.NIGHT.portalDawn, lock = this.evLock && this.evLock.portalDawn, s = lock !== undefined ? .5 : Math.min(1, Math.max(0, (this.phase - w[0]) / (w[3] - w[0])));
      const gd = Math.hypot(g[0], g[2]), ga = Math.atan2(g[0], -g[2]), half = 121 / gd; j.dist = gd * 1.32; j.az = ga + half * 2.6 * (s - .5);
      j.vis = Math.min(1, this.nightEv("portalDawn") * 2) * Math.min(1, 5 * s, 5 * (1 - s)); j.pos = [sin(j.az) * j.dist, 74 + 10 * sin(s * 5) + 1.5 * sin(t * TAU / 11), -Math.cos(j.az) * j.dist]; j.tilt[0] += .35 * Math.cos(j.az); j.tilt[1] += .35 * sin(j.az); // and leans into its way
    }
    this.levStep(dt);
  }

  // The dream swells and recedes over minutes; deeper at night and during the eclipse.
  dreamStep(dt) {
    const t = this.time, s = this.state || { night: 0, eclipse: 0 };
    this.breath = this.breathIn ?? .5 - .5 * Math.cos(t * 6.2831853 / 12.5);
    this.hue = t / 210 + (this.hueShift || 0);
    const tide = .5 + .5 * Math.sin(t * 6.2831853 / 190 - 1);
    this.dream = this.dreamLock ?? Math.min(1, .22 + .38 * tide + .30 * s.night + .35 * s.eclipse);
  }

  // --- things the outside world can do ---
  // kind "hover" is the faint pointer wake: it stirs the water but never takes a ripple slot.
  ripple(x, z, s = 1, kind) { this.drop(x, z, s, kind === "hover" ? .7 : 1); if (kind === "hover") return; this.ripples[this.ripNext] = [x, z, 0, s]; this.ripNext = (this.ripNext + 1) % 28; }
  meteor(dir, s = 1) {
    const right = V3.norm(V3.cross(dir, [0, 1, 0])), a = Math.random() * .8 + .25, sg = Math.random() < .5 ? -1 : 1, l = .22 + Math.random() * .3;
    const off = V3.add(V3.mul(right, sg * Math.cos(a) * l), [0, -Math.sin(a) * l, 0]);
    let i = this.meteors.findIndex(m => m.k >= 1); if (i < 0) i = 0;
    this.meteors[i] = { a: V3.norm(V3.add(dir, off, -.5)), b: V3.norm(V3.add(dir, off, .5)), k: .001, dur: .9 + Math.random() * .9, s };
  }
  // The sky was touched along dir. If a medusa is there it answers with an inner light, and later its neighbour does, faintly. Returns whether one did.
  touchCreature(dir) {
    const { R, U, F } = this.cam, on = j => !j.tiny && (j.vis ?? 1) > .3 && (j.dist0 < 850 || this.state.night + this.state.eclipse > .3), at = v => { const z = V3.dot(v, F); return z > 1e-3 ? [V3.dot(v, R) / z, V3.dot(v, U) / z] : null; };
    const q = at(dir); if (!q) return false; let best = null, bd = 1;
    for (const j of this.medusae) {
      const rel = V3.add(j.pos, this.cam.pos, -1), c = at(rel); if (!c || !on(j)) continue;
      const k = j.size / V3.dot(rel, F), len = [2.3, 3.2, .9][j.sp] * k, dy = q[1] - c[1], y = dy > 0 ? dy : Math.min(0, dy + len), d = Math.hypot(q[0] - c[0], y) / (1.25 * k + .035); // a capsule round bell and arms, never smaller than a fingertip
      if (d < bd) { bd = d; best = j; }
    }
    if (!best) return false;
    if (best.ans) { best.want = Math.min(.95, best.want + .35); return true; } // already answering: it only brightens a little
    const off = j => Math.abs(Math.atan2(Math.sin(j.az - best.az), Math.cos(j.az - best.az)));
    best.ans = { t: 0, k: 1, next: this.medusae.filter(j => j !== best && on(j)).sort((a, b) => off(a) - off(b))[0] }; return true;
  }
  note(n) {
    this.pulseGoal = Math.min(1, this.pulseGoal + (n.vel || .5) * .55); // the light swells towards it, see render
    if (/strings|choir|ghost|bass/.test(n.kind) || (n.kind !== "touch" && n.kind !== "star" && n.midi >= 76 && n.vel >= .5)) this.floAsk = { midi: n.midi || 60, vel: n.vel || .5, pan: n.pan || 0, age: 0 };   // see floStep
    // Notes light whichever creatures are in view.
    let see = this.medusae.filter(m => !m.tiny); if (this.cam) { const F = this.cam.F, v = see.filter(m => m.pos && (m.pos[0] * F[0] + m.pos[1] * F[1] + m.pos[2] * F[2]) / Math.hypot(...m.pos) > .72); if (v.length) see = v; }
    const j = see[Math.floor(((n.midi || 60) * 7) % see.length)]; j.want = Math.min(.95, j.want + (n.vel || .5) * .8);
    if (n.kind === "piano" || n.kind === "bell" || n.kind === "ghost" || n.kind === "track") { // slow swells (bass, choir, strings) only light the creatures
      const d = 9 + Math.random() ** 2 * 85, a = this.yaw + (n.pan || 0) * .5 + (Math.random() - .5) * .5;
      this.ripple(Math.sin(a) * d, -Math.cos(a) * d, .25 + .5 * (n.vel || .5));
    }
  }
  rayAt(nx, ny) {
    const { R, U, F, tan } = this.cam;
    return V3.norm(V3.add(V3.add(F, R, nx * tan[0]), U, ny * tan[1]));
  }
  waterAt(nx, ny) { const d = this.rayAt(nx, ny), y = this.cam.pos[1]; if (d[1] > -.008) return null; const t = y / -d[1]; return { x: d[0] * t + this.cam.pos[0], z: d[2] * t + this.cam.pos[2], dist: t }; }

  resize() {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2), cw = c.clientWidth || innerWidth, ch = c.clientHeight || innerHeight;
    const k = Math.min(1, Math.sqrt(this.maxPixels / (cw * dpr * ch * dpr))) * dpr, fit = (v, q) => Math.max(64, Math.round(v * k * q));
    const W = fit(cw, 1), H = fit(ch, 1), w = fit(cw, this.scale), h = fit(ch, this.scale), gl = this.gl;
    World.MONUMENTS[0].pos = w / h < 1 ? [-117, -1, -609] : [-212, -1, -392]; // tall screens: bring the whole arch into frame
    // The canvas, bloom and echoes keep the full size, so that adapting the scene's resolution never changes the light.
    if (W !== this.outW || H !== this.outH) {
      GLX.free(this.held); GLX.free(this.full); this.held = this.full = null; this.w = 0; // a new window is a new picture: nothing to dissolve from
      this.outW = W; this.outH = H; this.canvas.width = W; this.canvas.height = H;
      [...(this.bloom || []), ...(this.echo || [])].forEach(t => GLX.free(t));
      this.bloom = []; for (let i = 0, bw = W >> 1, bh = H >> 1; i < 7 && bh > 4; i++, bw >>= 1, bh >>= 1) this.bloom.push(GLX.target(GLX.tex(bw, bh)));
      this.echo = [0, 1].map(() => GLX.target(GLX.tex(Math.max(8, W >> 2), Math.max(8, H >> 2))));
      for (const e of this.echo) { GLX.bind(e); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    const eco = this.eco; if (w === this.w && h === this.h && eco === this.ecoNow) return;
    if (this.w && this.hdr && this.hdrCam) {
      const mid = this.heldK > 0 && this.full; // still dissolving from the last change: go on from exactly what is on screen
      GLX.free(this.held); this.held = mid || this.hdr; this.held.cam = this.hdrCam; this.heldK = 1; if (mid) this.full = null; else this.hdr = null;
    } // the old picture stays a moment, see SH.upres
    this.w = w; this.h = h; this.ecoNow = eco; [this.scene, this.hdr, this.refl, this.reflB].forEach(t => GLX.free(t));
    const rq = eco ? .36 : this.mirror, rw = 8 * Math.round(w * rq / 8), rh = 8 * Math.round(h * rq / 8);
    this.scene = GLX.msaa(w, h, eco ? 2 : 4); this.hdr = GLX.target(GLX.tex(w, h));
    this.refl = GLX.target(GLX.tex(rw, rh, { mips: true }), true); this.reflB = GLX.target(GLX.tex(rw, 512));
  }

  // --- sun, palette, camera ---
  celestial() {
    const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, mix = V3.mix;
    const pl = V3.dir(0.1, 0.355), setPt = V3.dir(0.01, 0), e2 = V3.norm(V3.add(pl, setPt, -V3.dot(pl, setPt)));
    const a = Math.PI * (1 - 2 * this.phase), sun = V3.norm(V3.add(V3.mul(setPt, Math.cos(a)), e2, Math.sin(a))), e = sun[1];
    const sep = Math.acos(Math.min(1, V3.dot(sun, pl))), rad = Math.asin(.236);
    const open = sm(rad - .024, rad + .046, sep), ecl = (1 - sm(rad - .03, rad + .10, sep)) * sm(-.02, .05, e);
    // The light itself changes over half a minute, more slowly than the disc: "ecl" times the story, "dim" colours the world.
    const dim = (1 - sm(rad - (this.phase < .444 ? .11 : .085), rad + (this.phase < .444 ? .115 : .14), sep)) * sm(-.02, .05, e), veil = 1 - .55 * (1 - sm(rad - .01, rad + .15, sep)) * sm(-.02, .05, e);
    const day = sm(.05, .62, e), low = sm(-.05, .16, e), night = 1 - sm(-.24, .02, e);
    // Colours at night, twilight, low sun, and day; then "pen", the rich half-light as the sun nears the giant; then totality.
    const key = (n, d, l, h) => mix(mix(mix(n, d, sm(-.27, -.03, e)), l, low), h, day);
    const pen = (1 - sm(rad + .02, rad + .30, sep)) * sm(.02, .25, e), twi = sm(-.24, -.04, e) * (1 - sm(.06, .34, e));
    let zen = key([.0011, .0038, .0085], [.012, .024, .062], [.030, .070, .150], [.0095, .054, .114]);
    let mid = key([.0024, .0100, .0165], [.035, .108, .145], [.200, .225, .260], [.036, .185, .235]);
    let hor = key([.0050, .0185, .0250], [.400, .105, .070], [.860, .350, .180], [.540, .340, .250]);
    let anti = key([.0040, .0160, .0230], [.060, .070, .120], [.250, .210, .270], [.500, .345, .290]);
    let glow = key([0, 0, 0], [.95, .29, .095], [1.45, .56, .20], [.66, .47, .30]);
    // The long middle of the day: it opens clear and cool; then gold grows up from the horizon while the height stays blue; now and then a cloud crosses the sun.
    // After the eclipse the sunset clouds take about half a minute to form (.45 is where bank() shows them whole).
    const rise = .45 * Math.min(1, Math.max(0, (this.phase - .472) / .031)) + .55 * sm(.503, .53, this.phase);
    const fair = 0 * sm(.04, .10, this.phase) * (1 - sm(.32, .395, this.phase)); // small heaps of cloud low over the sea by day; gone before the eclipse, and the sunset banks use the same map
    const noon = sm(.030, .115, this.phase) * (1 - sm(.365, .412, this.phase));
    const pm = day * sm(.16, .36, this.phase), pass = day * (1 - pen) * (.5 + .5 * Math.sin(this.time * .056 + 1.6 * Math.sin(this.time * .021)));
    zen = mix(zen, [.018, .085, .180], pm); mid = mix(mid, [.125, .215, .315], pm); hor = mix(hor, [.760, .350, .150], pm); anti = mix(anti, [.370, .350, .350], pm); glow = mix(glow, [1.08, .54, .22], pm);
    // Morning and day have light from one side ("key"): low on the right at dawn, climbing out of the picture, and by the afternoon it is the sun itself. From .398 on there is nothing of it left.
    const lit1 = sm(0, .024, this.phase) * (1 - sm(.340, .398, this.phase)), hr = this.phase - (this.phase > .7), up1 = sm(0, .15, hr), key1 = V3.norm(mix(V3.dir(.95 - .10 * up1, .16 + .62 * up1), sun, sm(.24, .37, hr))); // hr: before midnight's end it already stands where the day begins
    zen = mix(zen, [.013, .070, .130], pen); mid = mix(mid, [.050, .170, .245], pen); hor = mix(hor, [.580, .240, .130], pen); anti = mix(anti, [.300, .285, .300], pen); glow = mix(glow, [1.25, .64, .27], pen);
    // Three nights in one: indigo and nearly starless at first, then black and deep, then a green paleness and mist before morning.
    const nEarly = night * (this.phase > .25) * (1 - sm(.55, .66, this.phase)), nLate = night * (this.phase < .25 ? 1 : sm(.76, .94, this.phase)), moment = night * this.nightEv("aurora");
    zen = mix(zen, [.0024, .0046, .0165], nEarly); mid = mix(mid, [.0070, .0115, .0270], nEarly); hor = mix(hor, [.0250, .0190, .0300], nEarly * .8);
    zen = mix(zen, [.0022, .0080, .0125], nLate); mid = mix(mid, [.0050, .0190, .0250], nLate); hor = mix(hor, [.0110, .0350, .0400], nLate); anti = mix(anti, [.0160, .0380, .0420], nLate);
    // The first hour: a deep, clean height, the haze drawn down to the sea, and one low light from the right ("uKey"). Nothing of it from .10 to .93.
    const dawn = this.phase > .5 ? sm(.93, 1, this.phase) : 1 - sm(.034, .10, this.phase), dl = dawn * low;
    zen = mix(zen, [.0125, .0330, .0930], dl * .85); mid = mix(mid, [.056, .128, .205], dl * .80); anti = mix(anti, [.225, .150, .215], dl * .70); hor = mix(hor, [.62, .27, .19], dl * .5);
    const sc = V3.mul(mix([3.2, .85, .30], [3.6, 3.1, 2.4], sm(.02, .5, e)), sm(-.055, .055, e) * (1.08 - .42 * pass) * veil);
    sc.splice(0, 3, ...mix(sc, V3.mul([3.35, 1.62, .72], V3.dot(sc, [.3, .5, .2]) / 1.96), dawn * .7 * sm(.05, .22, e))); // the first hour's sun is gold
    zen = mix(zen, [.0030, .0085, .0200], dim); mid = mix(mid, [.0100, .0270, .0400], dim); hor = mix(hor, [.190, .066, .046], dim); anti = mix(anti, [.140, .052, .044], dim); glow = mix(glow, [.11, .040, .022], dim);
    const lit = .5 - .5 * V3.dot(sun, pl), shine = V3.mul([.16, .115, .085], lit * lit * (.25 + .75 * night) + .02);
    const ax = V3.norm([-.42, .55, .72]), t = this.time;
    // Ring plane: tilted open toward us and rolled so the arc sweeps the sky.
    const right = V3.norm(V3.cross(pl, [0, 1, 0])), up = V3.cross(right, pl), roll = .46, op = .235;
    const u2 = V3.add(V3.mul(up, Math.cos(roll)), right, Math.sin(roll)), ringN = V3.norm(V3.add(V3.mul(u2, Math.cos(op)), pl, -Math.sin(op)));
    // The stone takes that light a little from the side, so its blocks have a lit and a shaded face; same height, same hour.
    const turn = dawn * .95 * sm(0, .10, e), stone = [sun[0] * Math.cos(turn) + sun[2] * Math.sin(turn), sun[1], sun[2] * Math.cos(turn) - sun[0] * Math.sin(turn)], stoneC = mix(sc, V3.mul([3.5, 1.02, .30], V3.dot(sc, [.3, .5, .2]) / 1.62), dawn * .75 * sm(.03, .12, e));
    this.sunDir = sun;
    this.state = { night, eclipse: ecl, sunset: sm(.35, .05, e) * sm(-.2, 0, e), phase: this.phase, whole: this.whole };
    return {
      ...this.starFrame(), uMid: mid, uTwi: twi * (1 - dim), uNoon: noon, uLit: lit1, uKey: key1, uDawn: dawn, uDawnL: dl, uDawnD: V3.norm(V3.add(sun, V3.norm(V3.cross(pl, [0, 1, 0])), 1.15)), uStone: stone, uStoneC: stoneC, uAtm: this.atm ?? 0, uMoment: moment, uMomT: this.evLock?.aurora ? 46 : (this.phase - .548) * 960, uBankT: this.bankT[1], uBankS: this.bankT[0], uBankM: 1, uHang: this.hang(), uArch: [Math.atan2(World.MONUMENTS[0].pos[0], -World.MONUMENTS[0].pos[2]), this.w < this.h ? 1.9 : 2.7], uNt: [nEarly, nLate], uBankL: sm(-.17, -.01, e), uFair: fair, uBank: Math.max(fair, +(this.phase > .25) * (1 - sm(.505, .560, this.phase)) * (1 - sm(.20, .42, e)) * rise), uAft: pm * (1 - .65 * pen) * (1 - dim), uCloud: day * (1 - dim) * (.55 + .45 * pass), uSun: sun, uSunCol: sc, uZen: zen, uHor: hor, uAnti: anti, uGlow: glow, uAmb: mix(V3.mul(V3.add(hor, anti), .5), zen, .55), uSunVis: open, uEcl: dim, uNight: night,
      uPl: pl, uRingN: ringN, uShine: shine, uMoonA: V3.dir(-2.05 + .2 * Math.sin(t * .0003), .56 + Math.sin(t * .0007) * .05), uMoonB: V3.dir(-1.02 - .15 * Math.sin(t * .0007), .245),
      uAur: Math.min(1, night * 5) * (.56 + .10 * moment - .12 * nLate + this.auroraSurge), // the curtains come, go and stir by themselves, part by part (SH.aurLine)
    };
  }
  // Resting place of the great medusa in the sky, in tenths of a radian (SH.bank keeps the cloud below it); on tall screens it hangs elsewhere.
  hang() { const j = this.medusae[0]; return this.w < this.h || !j.dist0 ? [-99, 9] : [j.az0 * 10, Math.atan(j.y0 / j.dist0) * 10]; }
  // The nebula and the galaxies turn once in nearly five hours, round a pole beside the far galaxy so that it stays in the picture.
  starFrame() {
    const a = this.time * .00036, p = V3.dir(.56, .47), c = Math.cos(a), s = Math.sin(a), row = e => V3.add(V3.add(V3.mul(e, c), V3.cross(p, e), -s), p, V3.dot(p, e) * (1 - c));
    // The stars themselves overtake that frame, all round the same pole: the large near ones a little faster than the faint far ones.
    const more = r => { const b = this.time * r % (2 * Math.PI); return [Math.cos(b), Math.sin(b)]; };
    return { uStX: row([1, 0, 0]), uStY: row([0, 1, 0]), uStZ: row([0, 0, 1]), uStP: p, uStA: [...more(.0038), ...more(.0029)], uStB: more(.0021) };
  }
  // Half the width of the view at rest, as a tangent. Windows between square and 16:10 get a wider lens, so that the arch and the great medusa both fit.
  lens() { const asp = this.w / this.h; return asp < 1 ? 1 : Math.min(1.25, Math.max(1, .81 / (Math.tan(this.vfov0 / 2) * asp))); }
  // sine of the angle at which the day's lit depth of the sea begins: just under the lowest ray of the resting view, whatever the shape of the window
  downFrom() { const asp = this.w / this.h, ty = Math.tan(this.vfov0 / 2) * this.lens(); return Math.sin(Math.atan(Math.max(ty, Math.min(1, .45 / asp)) * 1.04) - this.pitch0 + .035); }
  halfW() { return Math.tan(this.vfov0 / 2) * this.w / this.h * this.lens(); }
  // The picture is framed a little differently from hour to hour: a wide dawn, closer for the eclipse, lower toward the setting sun, more sky for
  // the aurora, then the giant again. [phase, yaw, pitch, width]; each move takes a minute or more, and eases in and out.
  framing(dt) {
    const K = World.FRAMES, n = K.length, p = this.phase; let i = n - 1; while (i > 0 && K[i][0] > p) i--;
    const a = K[i], b = K[(i + 1) % n], s = Math.min(1, (p - a[0]) / (b[0] + (i === n - 1 ? 1 : 0) - a[0])), e = s * s * (3 - 2 * s), f = this.frameNow, k = f ? 1 - Math.exp(-dt / 4) : 1, q = f || [0, 0, 1];
    return this.frameNow = q.map((v, j) => v + ((a[j + 1] + (b[j + 1] - a[j + 1]) * e) - v) * k);
  }
  camera(dt = 0) {
    const t = this.time, asp = this.w / this.h, sway = this.still ? 0 : 1, [fy, fp, fw] = this.still ? [0, 0, 1] : this.framing(dt);
    const y = this.yaw + fy + Math.sin(t * .021) * .012 * sway, p = this.pitch + fp + Math.sin(t * .034 + 1) * .006 * sway, r = Math.sin(t * .11) * .004 * sway;
    const F = V3.dir(y, p); let R = V3.norm(V3.cross(F, [0, 1, 0])), U = V3.cross(R, F);
    [R, U] = [V3.add(V3.mul(R, Math.cos(r)), U, Math.sin(r)), V3.add(V3.mul(U, Math.cos(r)), R, -Math.sin(r))];
    let ty = Math.tan(this.vfov / 2) * this.lens(), tx = ty * asp; if (tx < .45) { tx = .45; ty = tx / asp; if (ty > 1) { ty = 1; tx = ty * asp; } } const rest = ty; tx *= fw; ty *= fw;
    const pos = [Math.sin(t * .05) * .25 * sway, 3.4 + Math.sin(t * .42) * .10 * sway + Math.sin(t * .27) * .07 * sway, 0];
    const n = .15, f = 24000, a = (f + n) / (n - f), b = 2 * f * n / (n - f);
    const row = (v, k) => [v[0] * k, v[1] * k, v[2] * k, -V3.dot(v, pos) * k], X = row(R, 1 / tx), Y = row(U, 1 / ty), Z = row(F, -1);
    const vp = new Float32Array(16);
    for (let c = 0; c < 4; c++) { vp[c * 4] = X[c]; vp[c * 4 + 1] = Y[c]; vp[c * 4 + 2] = a * Z[c] + (c === 3 ? b : 0); vp[c * 4 + 3] = -Z[c]; }
    this.cam = { R, U, F, rest, tan: [tx, ty], pos, vp, yaw: y, pitch: p };
  }

  // Alpha-blended, far to near; inside one body: far tentacles, far wall, organs, veils, near wall, near tentacles.
  creatures(env, flip) {
    const st = (a, b) => { const v = Math.min(1, Math.max(0, (this.phase - a) / (b - a))); return v * v * (3 - 2 * v); }, dusk = st(.462, .484) * (1 - st(.512, .545)); // the cloud behind the great medusa
    const gl = this.gl, pr = this.pr, lo = flip < 0, F = this.cam.F, base = { uFlip: flip, uLT: this.time % (400 * Math.PI), uPx: env.uPx, uDusk: dusk, uPxR: flip > 0 ? 2 * this.cam.tan[1] / 900 : env.uPx * this.refl.h / 900 };
    const mesh = (p, g, n, ...u) => {
      GLX.use(p, env, base, { uGridN: g.dim }, ...u); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b);
      n ? gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0, n) : gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0);
    };
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (this.lev) { gl.enable(gl.CULL_FACE); gl.cullFace(lo ? gl.BACK : gl.FRONT); mesh(pr.lev, this.gridL, 5, this.lev); gl.disable(gl.CULL_FACE); }
    const B = lo ? this.gridBs : this.gridB, A = lo ? this.gridAs : this.gridA, half = Math.atan(Math.hypot(...this.cam.tan)) + .05;
    // Distant animals would be smudges in daylight haze: they come out as the light goes.
    const cl = x => Math.min(1, Math.max(0, x)), dark = cl(Math.max(env.uNight, (-.03 - env.uSun[1]) / .12) + env.uEcl);
    // The pair is there by day too, paler, but makes room for the whale.
    const L = this.lev, pairLit = Math.max(dark, .75 * (1 - (L ? Math.min(1, L.uLvB[1] * 1.2) * (1 - cl((Math.abs(Math.atan2(L.uLvA[0], -L.uLvA[2]) + .12) - .20) / .12)) : 0)));
    const list = [...this.medusae].sort((a, b) => b.dist - a.dist);
    let lan = this.bloomers; const lanterns = () => { // far to near; one draw a group, each body complete before the next
      const G = lo ? [18] : this.eco ? [14, 4] : [12, 4, 2]; let uOff = 0; // meshes no finer than the pixels they cover
      for (let i = 0; i < G.length; uOff += G[i++]) { const g = this.lanM[i], n = G[i]; GLX.use(pr.bloomers, env, base, g.u, lan, { uOff }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b); gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0, n); }
      lan = null;
    };
    for (const j of list) {
      if (lan && j.dist < 1450) lanterns(); // after the distant pair, before everything nearer
      const rel = V3.add(j.pos, this.cam.pos, -1), d = Math.hypot(...rel);
      if (Math.acos(V3.dot(rel, F) / d) > half + 3.2 * j.size / d || (lo && j.dist > 1700 && !j.bob && !j.tiny)) continue;
      const vis = (j.vis ?? (j.tiny ? .55 : 1)) * (1 - cl((j.dist0 - 700) / 150) * (1 - (j.bob ? pairLit : dark))); if (vis < .004) continue;
      const u = { uMed: [...j.pos, j.size], uMedB: [j.ph, j.seed, j.wave, j.glow + (j.bob ? .9 : j.tiny ? .9 + .9 * Math.sin(j.ph * 6.2831853) : 0)], uVis: vis, uTilt: j.tilt, uAns: j.ansU, uSp: [0, 1, 2].map(i => +(i === j.sp)), uBeat: j.bob ? .35 : 0, uLift: j.bob ? (j === this.medusae[1] ? .4 : .7) : j.tiny ? 2.2 : 0, uHero: +(j === this.medusae[0]), uWet: j.size * (j.bob ? .75 : .45) }; if (j === this.medusae[1] || j === this.medusae[2] || (j === this.medusae[0] && this.w < this.h)) u.uPxR = base.uPxR * (j === this.medusae[1] ? .5 + .6 * env.uNight * (1 - env.uEcl) : j.bob ? .9 + .5 * env.uNight * (1 - env.uEcl) : .5); // the pair by the arch, and the great one on tall screens, keep more of their detail
      const thin = lo && j.bob, far = j.dist > 1200 || !!j.bob, nt = [48, 28, 84][j.sp] >> (lo || far ? 1 : 0), na = thin ? 4 : [8, 4, 4][j.sp], big = !lo && (j === this.medusae[0] || j.size / d > .085), seg = lo || far ? 40 : big ? 110 : 64, bell = big ? this.gridBh : B;
      const tent = (uFirst, n) => { GLX.use(pr.tent, env, base, u, { uCnt: nt, uFirst, uSeg: seg - 1 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, seg * 2, n); };
      const wall = (g, uPart, face) => { gl.enable(gl.CULL_FACE); gl.cullFace((face > 0) === (flip > 0) ? gl.BACK : gl.FRONT); mesh(pr.bell, g, 0, u, { uPart }); gl.disable(gl.CULL_FACE); };
      if (j.tiny) { GLX.use(pr.halo, env, base, u); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); wall(this.gridBs, 1, -1); mesh(pr.bell, this.gridBs, 0, u, { uPart: 2 }); mesh(pr.arm, this.gridAs, 4, u, { uCnt: 4 }); wall(this.gridBs, 1, 1); continue; }
      // the mirror image of the small pair: its glow, bells and arms are all the water can show
      if (!thin) { GLX.use(pr.halo, env, base, u); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } if (j.bob) { GLX.use(pr.pool, env, base, u); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      if (!thin) tent(0, nt / 2); wall(bell, 1, -1); if (!lo && !far) wall(this.gridBs, 0, -1);
      mesh(pr.bell, this.gridBs, 0, u, { uPart: 2 }); mesh(pr.arm, far && lo ? this.gridAs : big ? this.gridAh : A, na, u, { uCnt: na, uPxR: j.bob ? base.uPxR * .8 : u.uPxR ?? base.uPxR });
      if (!lo && !far) wall(this.gridBs, 0, 1); wall(bell, 1, 1); if (!thin) tent(nt / 2, nt / 2);
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }

  // Stone monuments: one premultiplied layer each, culled and scissored to their projected bounds.
  // The part of a w x h picture that monument s can touch: x, y, width, height, or nothing.
  bounds(s, m, flip, w, h) {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; const c = Math.cos(s.yaw), n = Math.sin(s.yaw), P = [], put = (X, Y, W) => { x0 = Math.min(x0, X / W); x1 = Math.max(x1, X / W); y0 = Math.min(y0, Y / W); y1 = Math.max(y1, Y / W); };
    for (let i = 0; i < 8; i++) {
      const a = i & 1 ? s.half[0] : -s.half[0], b = i & 2 ? s.top : -4, d = i & 4 ? s.half[1] : -s.half[1];
      const X = s.pos[0] + c * a + n * d, Y = b * flip, Z = s.pos[2] - n * a + c * d, W = m[3] * X + m[7] * Y + m[11] * Z + m[15];
      const q = P[i] = [m[0] * X + m[4] * Y + m[8] * Z + m[12], m[1] * X + m[5] * Y + m[9] * Z + m[13], W]; if (W >= 1) put(...q);
    }
    // Edges that pass the viewer are cut where they leave the view, so something behind or beside us costs nothing.
    for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) if (!(i & b)) { const p = P[i], q = P[i | b]; if (p[2] < 1 !== q[2] < 1) { const t = (1 - p[2]) / (q[2] - p[2]); put(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 1); } }
    x0 = Math.max(-1, x0); y0 = Math.max(-1, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1); if (x1 <= x0 || y1 <= y0) return null;
    const X0 = Math.floor((x0 * .5 + .5) * w), Y0 = Math.floor((y0 * .5 + .5) * h);
    return [X0, Y0, Math.ceil((x1 * .5 + .5) * w) - X0 + 1, Math.ceil((y1 * .5 + .5) * h) - Y0 + 1];
  }
  gateEnv(flip) { const s = World.MONUMENTS[0]; return { uFlip: flip, uGate: s.pos, uGateYaw: s.yaw, uEco: this.eco, ...GATE.env(this.time, flip < 0 ? this.whole : 0) }; }
  // First half of the ring for the picture itself (see GATE_SRC): two samples a pixel, found (gateM) and then shaded (gateA), kept aside until monuments() lays them into the scene.
  arch(env) {
    const gl = this.gl, { gateM, gateA } = this.pr, B = this.archBox = this.eco || !gateA ? null : this.bounds(World.MONUMENTS[0], env.uVP, 1, this.w, this.h); if (!B) return;
    B[2] += B[0] & 1; B[3] += B[1] & 1; B[0] &= ~1; B[1] &= ~1; B[2] = Math.min(this.w - B[0], B[2]) + 1 & ~1; B[3] = Math.min(this.h - B[1], B[3]) + 1 & ~1; // whole 2x2 blocks
    let T = this.archT; if (!T || T.w < B[2] || T.h < B[3]) { const w = Math.max(T ? T.w : 0, B[2] + 63 & ~63), h = Math.max(T ? T.h : 0, B[3] + 63 & ~63); GLX.free(T); GLX.free(this.archM); T = this.archT = GLX.target([GLX.tex(w, h, { nearest: true }), GLX.tex(w, h, { fmt: gl.RGBA32F, nearest: true })]); this.archM = GLX.target([GLX.tex(w, h, { fmt: gl.RGBA32F, nearest: true }), GLX.tex(w, h, { fmt: gl.R32F, nearest: true })]); }
    const M = this.archM, gate = this.gateEnv(1); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, B[2], B[3]); gl.viewport(-B[0], -B[1], this.w, this.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); GLX.use(gateM, env, gate); GLX.tri();
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [-1, 0, 0, 0]);
    GLX.use(gateA, env, gate, { uHit: M.texs[0] }); GLX.tri(); gl.disable(gl.SCISSOR_TEST);
  }
  monuments(env, flip) {
    const gl = this.gl, w = flip > 0 ? this.w : this.refl.w, h = flip > 0 ? this.h : this.refl.h; // the mirrored pass has its own projection
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.SCISSOR_TEST);
    for (const s of World.MONUMENTS) {
      const gate = s.prog === "gate", B = gate && flip > 0 && this.archBox || this.bounds(s, env.uVP, flip, w, h); if (!B) continue; gl.scissor(...B);
      if (gate && flip > 0 && this.archBox) {
        const at = { uAt: [B[0], B[1]], uMark: this.archT.texs[1], uPic: this.archT.texs[0], uNear: this.archM.texs[1] };
        GLX.use(this.pr.gateC, at); GLX.tri();
        GLX.use(this.pr.gateB, env, this.gateEnv(1), at); gl.uniform1i(this.pr.gateB.u.uRow.loc, B[2] >> 1); gl.drawArrays(gl.POINTS, 0, (B[2] >> 1) * (B[3] >> 1));
      } else { GLX.use(this.pr[gate && flip < 0 ? "gateR" : s.prog], env, gate ? this.gateEnv(flip) : { uFlip: flip, uGate: s.pos, uGateYaw: s.yaw, uEco: this.eco }); GLX.tri(); }
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  }

  render(dt) {
    const gl = this.gl, pr = this.pr;
    this.time += dt; this.frame++;
    this.pulseGoal *= Math.exp(-dt * .7); this.pulse += (this.pulseGoal - this.pulse) * (1 - Math.exp(-dt * 1.8)); this.auroraSurge *= Math.exp(-dt * .05);
    for (const r of this.ripples) r[2] += dt;
    for (const m of this.meteors) if (m.k < 1) m.k += dt / m.dur;
    this.dreamStep(dt); this.stepCreatures(dt); this.bloomStep(dt); this.camera(dt); const cel = this.celestial(), { cam } = this;
    if ((this.nextMeteor -= dt * (.2 + this.state.night + this.state.eclipse)) < 0) {
      this.nextMeteor = 6 + Math.random() * 34; this.meteor(V3.dir(cam.yaw + (Math.random() - .5) * 1.4, .25 + Math.random() * .5), .5 + Math.random() * .8);
    }
    // "The reflection remembers": 15 s into totality the sea's mirror begins to show the arch unbroken; it lets go when the sun returns.
    const met = i => this.meteors.flatMap(m => i ? [...m.b, m.s] : [...m.a, m.k]);
    const env = {
      ...cel, uBody: this.sleeperBody, uTime: this.time, uPulse: this.pulse, uBass: this.bass, uLevel: this.level, uWhole: this.whole, uPortalDawn: this.nightEv("portalDawn"),
      uBreath: this.breath, uDream: this.dream, uHue: this.hue, uCam: cam.pos, uR: cam.R, uU: cam.U, uF: cam.F, uTan: cam.tan, uVP: cam.vp,
      uPx: 2 * cam.tan[1] / this.h, uPxH: this.h / (2 * cam.tan[1]), uN2: this.n2, uN3: this.n3, uN3x: this.n3x, uGiant: this.sizeGiant(2 * cam.rest / this.h), uNeb: this.neb, uRing: this.ringT, uVeil: this.veil, uGreat: this.curtain.own, uOwn: 0, uPano: this.sizePano(), uWinT: this.winT,
      ...this.clear(),
      uMetA: met(0), uMetB: met(1), uRip: this.ripples.flat(), uRes: [this.w, this.h],
      uLen: this.cas.map(c => c.L), uD0: this.cas[0].out.texs[0], uD1: this.cas[1].out.texs[0], uD2: this.cas[2].out.texs[0],
      uS0: this.cas[0].out.texs[1], uS1: this.cas[1].out.texs[1], uS2: this.cas[2].out.texs[1], uRefl: this.refl,
    };
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    this.simOcean(); this.simLiving(dt); Object.assign(env, { uW: this.ripOut, uG: this.stirT[0], uAwake: this.awake, uRD: this.rdOut, uPanoB: this.panoB, uReflB: this.reflB, uLev: this.deepOne(dt), uFar: this.far.flat(), uSea: this.seaState(), uShp: .0125, uFine: this.eco ? 0 : 1, uFineO: this.eco ? 0 : Math.log2(this.mirror / .36), uHush: this.wholeStep(dt), uWhole: this.whole, ...this.medusaLight(), ...this.dreamSeaStep(dt), ...this.plankStep(), uBen: this.beneathStep(), uDown: this.downFrom(), uFlo: this.floStep(dt) });
    // Slow sky layers refresh a strip per frame (all of it the first time, or after a jump in time), which keeps frame cost even.
    const jump = this.skyStrip < 0 || Math.abs(this.time - this.skyTime) > 1 || Math.abs(this.phase - this.skyPhase - Math.round(this.phase - this.skyPhase)) > .002; // midnight's end, from 1 to 0, is no jump
    // Eco works on these layers every other frame: they change over minutes, so nobody sees them arrive a little later.
    const rest = this.eco && (this.frame & 1) && !jump; this.skyStrip = 0; this.skyTime = this.time; this.skyPhase = this.phase;
    this.weather.step(dt);
    {   // Each frame settles into the image of the past fifth of a second, so folds finer than a pixel fade over instead of sparkling.
      const k = jump || this.giantNew || !dt ? 1 : 1 - Math.exp(-dt * 6);
      GLX.bind(this.giantF); GLX.use(pr.giantF, env, this.weather.env); GLX.tri();
      GLX.bind(this.giant); if (k < 1) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, k); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); }
      GLX.use(pr.giant, env, this.weather.env, { uFa: this.giantF.texs[0], uFb: this.giantF.texs[1] }); GLX.tri(); gl.disable(gl.BLEND); GLX.mips(this.giant.texs[0]); this.giantNew = false;
    }
    Object.assign(env, this.ice.step(this.time)); // shared by the panorama and the direct sky
    // The veil is drawn whole for every frame, like the giant: its rays move, and a mix of two moments would blur and sharpen them in turn.
    GLX.bind(this.veil);
    if (Math.max(env.uNight, env.uEcl) < .002) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } // no veil by day
    else { this.curtain.bend(env); this.curtain.great(env); GLX.bind(this.veil); GLX.use(pr.veil, env, this.weather.env); GLX.tri(); this.curtain.draw(env); }
    // The sunset clouds: a strip a frame into the last of three maps, while the picture goes over from the first to the second, so they change a little in every frame
    // and never a strip at once. The first map is begun just before they form; after a jump in time it is drawn in four frames, and they wait for it.
    if (env.uBank > .002 || (this.phase > .460 && this.phase < .480)) {
      const T = this.bankT, n = env.uBank > .002 && !this.bankHas ? 8 : 1;
      if (!rest || n > 1) {
        gl.enable(gl.SCISSOR_TEST); GLX.bind(T[2]); gl.scissor(this.bankN * 64, 0, n * 64, 640); GLX.use(pr.bank, env); GLX.tri(); gl.disable(gl.SCISSOR_TEST);
        if ((this.bankN += n) >= 32) { this.bankN = 0; this.bankHas++; T.push(T.shift()); }
      }
      if (!this.bankHas) env.uBank = 0;
      Object.assign(env, { uBankS: T[0], uBankT: T[1], uBankM: this.bankHas > 1 ? (this.bankN + (rest ? .5 : 0)) / 32 : 1 });
    } else { this.bankN = this.bankHas = 0; env.uBank = 0; }
    this.renderPano(env);

    // Mirrored objects, for the water to pick up
    GLX.bind(this.refl); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    {   // window from just above the horizon to far below the frame, so tilted waves can see tall things
      const hz = -Math.tan(cam.pitch) / cam.tan[1], top = Math.min(1.6, hz + .12), sy = 2 / Math.max(.8 / cam.tan[1], top + 1.15), sx = 1 / 1.12, cy = top - 1 / sy, vp = new Float32Array(cam.vp);
      for (let c = 0; c < 4; c++) { vp[c * 4] *= sx; vp[c * 4 + 1] = (vp[c * 4 + 1] - cy * vp[c * 4 + 3]) * sy; }
      const mir = { ...env, uVP: vp, uF: V3.add(cam.F, cam.U, cy * cam.tan[1]), uTan: [cam.tan[0] / sx, cam.tan[1] / sy], uPx: env.uPx * this.h / this.refl.h / sy };
      env.uRVP = vp;
      this.monuments({ ...mir, uSun: env.uStone, uSunCol: env.uStoneC }, -1); this.creatures(mir, -1); gl.disable(gl.DEPTH_TEST);
      GLX.mips(this.refl.texs[0]); GLX.bind(this.reflB); GLX.use(pr.smear, { uSrc: this.refl, uSky: 0, uSpan: 2 * cam.tan[1] / sy, uSpanX: 2 * cam.tan[0] / sx }); GLX.tri();
    }

    // Fine detail fades out by pixel size. Judge it closer to the canvas's pixels than the scene's, so carvings, ribs and stars survive a lower resolution.
    const fine = { uPx: env.uPx * (this.h / this.outH) ** .5 };
    this.arch({ ...env, ...fine, uSun: env.uStone, uSunCol: env.uStoneC });
    GLX.bind(this.scene); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
    // the sea covers everything below the horizon, so the sky stops a little under it: below the foot of the arch, whose film lies over the sky and hides the sea (zoomed in, that reaches further down)
    gl.enable(gl.SCISSOR_TEST); const skyLow = Math.max(0, Math.min(this.h - 1, Math.floor(this.h * (.5 - Math.max(.02, .009 / cam.tan[1]) - .5 * Math.tan(cam.pitch) / cam.tan[1])))); gl.scissor(0, skyLow, this.w, this.h - skyLow);
    GLX.use(pr.sky, env, fine); GLX.tri(); gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    this.monuments({ ...env, ...fine, uSun: env.uStone, uSunCol: env.uStoneC }, 1);
    const uFan = [cam.yaw, cam.pitch - Math.atan(cam.tan[1]) < -.75 ? Math.PI : Math.min(Math.PI, Math.atan(cam.tan[0]) * 1.45 + .3)];
    const drawSea = p => { GLX.use(p, env, { uFan }); gl.uniform2iv(p.u.uGrid.loc, this.gridO.dim); this.drawSeaGrid(this.gridO, uFan, cam.vp, cam.pos, env); };
    const sea = this.seaProgram(env);
    if (!this.seaReady) {   // the driver finishes a program at its first draw: do that for all three now, into one pixel the real draw covers, not in mid-show
      this.seaReady = true; gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); gl.depthMask(false); for (const p of [pr.ocean, pr.oceanCalm, pr.oceanDay]) if (p !== sea) drawSea(p); gl.depthMask(true); gl.disable(gl.SCISSOR_TEST);
    }
    drawSea(sea);
    this.creatures({ ...env, ...fine }, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    GLX.use(pr.mote, env, { uLT: this.time % (400 * Math.PI) }); gl.drawArrays(gl.POINTS, 0, 3600);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdr.f);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);

    this.hdrCam = cam; let pic = this.hdr;
    if (this.heldK > 0 || this.w !== this.outW || this.h !== this.outH) {
      this.heldK = Math.max(0, this.heldK - Math.min(dt, .034) / 1.2); if (!this.heldK && this.held) { GLX.free(this.held); this.held = null; }
      const o = this.held?.cam || cam, k = this.heldK; pic = this.full ??= GLX.target(GLX.tex(this.outW, this.outH));
      GLX.bind(pic); GLX.use(pr.upres, env, { uOut: [this.outW, this.outH], uT: this.hdr, uHeld: this.held || this.hdr, uHeldK: k * k * (3 - 2 * k), uHR: o.R, uHU: o.U, uHF: o.F, uHTan: o.tan }); GLX.tri();
    } else if (this.full) { GLX.free(this.full); this.full = null; }
    let src = pic; this.bloom.forEach((b, i) => { GLX.bind(b); GLX.use(pr.down, { uT: src, uFirst: i ? 0 : 1 }); GLX.tri(); src = b; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) { GLX.bind(this.bloom[i - 1]); GLX.use(pr.up, { uT: this.bloom[i] }); GLX.tri(); }
    gl.disable(gl.BLEND);
    // Echoes stream away from the giant when it is in view, otherwise from the middle of the frame.
    const pz = V3.dot(cel.uPl, cam.F), pc = pz > .3 ? [.5 + V3.dot(cel.uPl, cam.R) / pz / cam.tan[0] * .5, .5 + V3.dot(cel.uPl, cam.U) / pz / cam.tan[1] * .5] : [.5, .6];
    this.echoC = this.echoC ? this.echoC.map((v, i) => v + (Math.min(1.2, Math.max(-.2, pc[i])) - v) * (1 - Math.exp(-dt * .8))) : pc;
    const hop = Math.abs(this.phase - (this.echoPhase ?? this.phase)); this.echoPhase = this.phase; // clear old light when the hour is changed
    GLX.bind(this.echo[1]); GLX.use(pr.echo, env, { uPrev: this.echo[0], uT: this.bloom[Math.min(1, this.bloom.length - 1)], uCtr: this.echoC, uJump: Math.min(1, hop > .5 ? 0 : hop * 60), uDt: Math.min(dt, .1), uAsp: this.w / this.h }); GLX.tri();
    this.echo.reverse();
    GLX.bind(null, this.outW, this.outH);
    const expo = .92 + cel.uNight * .75 + cel.uEcl * .25;
    GLX.use(pr.final, env, { uEcho: this.echo[0], uStill: this.still ? 0 : 1, uT: pic, uBloom: this.bloom[0], uTime: this.time, uExpo: expo, uFade: this.fade ?? 1, uRes: [this.outW, this.outH] }); GLX.tri();
  }
}
// pos: base in the sea, half: half extents in the monument's own x and z, top: height above the water.
// One event for the day, read by nightEv like the others.
World.DAY = {
  whale: [.150, .190, .280, .310], // the leviathan crosses the midday haze and leaves in the first warm light
};
World.NIGHT = {
  aurora: [.556, .588, .612, .640],   // the curtain swells over the arch
  lanterns: [.640, .660, .690, .715], // small medusae rise from the sea
  plankton: [.725, .750, .765, .790], // light crosses the water toward us
  heroAway: [.795, .845, .870, .930], // the great medusa drifts off, and comes back from another depth
  portalDawn: [.905, .950, .975, 1.0], // it is already morning on the other side
  dreamSea: [.660, .690, .870, .900], // seen only when looking at the sleeper
};
World.FRAMES = [[0, -0.006, -0.0016, 1.035], [0.2, 0.004, 0.0048, 1.023], [0.4, 0.0048, 0.0016, 1.009], [0.445, 0.0048, 0.0016, 1.009], [0.505, -0.004, -0.0088, 1.027], [0.62, -0.016, 0.008, 1.039], [0.8, 0.0088, 0.0024, 1.015]];
World.MONUMENTS = [
  { prog: "gate", pos: [-212, -1, -392], yaw: -.08, half: [121, 17], top: 121 },
  { prog: "stair", pos: [748, 0, 135], yaw: -1.1, half: [192, 37], top: 250 },
  { prog: "sleeper", pos: [-718, 0, 961], yaw: 2.55, half: [874, 284], top: 190 },
];
