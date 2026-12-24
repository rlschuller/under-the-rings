// Small WebGL2 helpers: programs with introspected uniforms, textures, render targets, camera maths.
"use strict";
const GLX = {
  init(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
    gl.getExtension("OES_texture_float_linear");
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    return gl;
  },
  // Bound the driver's queue. A fresh page in safe mode submits just one program at a time.
  async warm(pairs, onProgress, safe = false) {
    const gl = this.gl, ext = gl.getExtension("KHR_parallel_shader_compile");
    const batch = safe || !ext ? 1 : 6;
    this.ready = new Map();
    let done = 0;
    for (let i = 0; i < pairs.length; i += batch) {
      const pending = pairs.slice(i, i + batch).map(([v, f]) => {
        const p = this.start(v, f);
        this.ready.set(v + "\0" + f, p);
        return p;
      });
      for (const p of pending) {
        const deadline = performance.now() + 30000;
        do {
          await new Promise(r => setTimeout(r, ext ? 8 : 0));
          if (gl.isContextLost()) throw new Error("Graphics context lost while compiling shaders.");
          if (!ext) { gl.getProgramParameter(p, gl.LINK_STATUS); break; }
          if (gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) break;
          if (performance.now() >= deadline) throw new DOMException(`Shader ${done + 1} of ${pairs.length} timed out.`, "TimeoutError");
        } while (true);
        onProgress?.(++done / pairs.length);
      }
    }
  },
  start(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, "#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler3D;\n" + src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      p["log" + type] = s;
    }
    gl.linkProgram(p);
    return p;
  },
  program(name, vs, fs) {
    const gl = this.gl, key = vs + "\0" + fs, p = this.ready?.get(key) || this.start(vs, fs); this.ready?.delete(key);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const logs = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map(t => gl.getShaderInfoLog(p["log" + t])).join("\n");
      throw new Error(`Shader "${name}" failed:\n${logs}\n${gl.getProgramInfoLog(p)}`);
    }
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const a = gl.getActiveUniform(p, i), key = a.name.replace("[0]", "");
      u[key] = { loc: gl.getUniformLocation(p, a.name), type: a.type };
    }
    return { p, u };
  },
  // Bind a program and set any uniforms it uses from the given objects.
  use(prog, ...sets) {
    const gl = this.gl; let unit = 0;
    gl.useProgram(prog.p);
    for (const key in prog.u) {
      let v; for (const s of sets) if (s && s[key] !== undefined) v = s[key];
      if (v === undefined) continue;
      const { loc, type } = prog.u[key];
      switch (type) {
        case gl.FLOAT: typeof v === "number" ? gl.uniform1f(loc, v) : gl.uniform1fv(loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(loc, false, v); break;
        case gl.INT: gl.uniform1i(loc, v); break;
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); gl.uniform1i(loc, unit++); break;
        case gl.SAMPLER_3D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, v.tex || v); gl.uniform1i(loc, unit++); break;
        case gl.SAMPLER_CUBE: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_CUBE_MAP, v.tex || v); gl.uniform1i(loc, unit++); break;
      }
    }
  },
  tex(w, h, o = {}) {
    const gl = this.gl, t = gl.createTexture(), T = gl.TEXTURE_2D, big = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    w = Math.min(w, big); h = Math.min(h, big); // the largest sky maps shrink on small GPUs
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(T, t);
    const levels = o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(T, levels, o.fmt || gl.RGBA16F, w, h);
    if (o.data) gl.texSubImage2D(T, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, o.data);
    gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, o.nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, o.nearest ? gl.NEAREST : o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, o.wrapS || o.wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(T, gl.TEXTURE_WRAP_T, o.wrap || gl.CLAMP_TO_EDGE);
    if (o.aniso && this.aniso) gl.texParameterf(T, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, o.aniso);
    return { tex: t, w, h };
  },
  // Framebuffer over one or more colour textures, optionally with depth.
  target(texs, depth) {
    const gl = this.gl, f = gl.createFramebuffer(); texs = [].concat(texs);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex, 0));
    gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const { w, h } = texs[0]; let rb;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { f, texs, tex: texs[0].tex, w, h, rb };
  },
  msaa(w, h, most = 4) {
    const gl = this.gl, f = gl.createFramebuffer(), rbs = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    const n = Math.min(most, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] || 0);
    for (const [fmt, at] of [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      const rb = gl.createRenderbuffer(); rbs.push(rb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, rb);
    }
    return { f, w, h, rbs };
  },
  free(t) {
    if (!t) return; const gl = this.gl;
    gl.deleteFramebuffer(t.f);
    (t.texs || []).forEach(x => gl.deleteTexture(x.tex));
    [t.rb, ...(t.rbs || [])].forEach(r => r && gl.deleteRenderbuffer(r));
  },
  bind(t, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    gl.viewport(0, 0, t ? t.w : w, t ? t.h : h);
  },
  tri() { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); },
  mips(t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); },
};
const V3 = {
  norm(a) { const l = Math.hypot(...a) || 1; return a.map(x => x / l); },
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  mul: (a, k) => a.map(x => x * k),
  mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  // Azimuth is measured to the right of straight ahead (-Z).
  dir: (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
};
