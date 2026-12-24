// Glue: input, interface, music-to-image coupling, and adaptive quality.
"use strict";
{
  const $ = id => document.getElementById(id), body = document.body, canvas = $("view");
  const store = { get(k, d) { try { return localStorage.getItem("rings." + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("rings." + k, v); } catch {} } };
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const CYCLE = 960; // seconds for a full day
  let world, music, ctx, started = false, paused = false, last = 0, lastInput = performance.now(), lastLook = -1e9, scrub = 0;

  const toast = (() => { let h; return (msg, ms = 4200) => { const t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(h); h = setTimeout(() => t.classList.remove("on"), ms); }; })();
  const retryURL = new URL(location.href), safe = retryURL.searchParams.get("safe") === "1";
  retryURL.searchParams.set("safe", "1");
  $("retry").href = retryURL.href;
  const status = text => { $("loading").textContent = (safe ? "Safe mode · " : "") + text; };
  const fail = msg => {
    $("loading").hidden = $("enter").hidden = true; $("retry").hidden = safe;
    $("lede").textContent = msg; body.classList.add("intro", "failed");
  };

  // ---------- time of day ----------
  const HOURS = [[.03, "Dawn"], [.15, "Morning"], [.33, "Midday"], [.405, "Late day"], [.475, "Eclipse"], [.515, "Sunset"], [.58, "Dusk"], [.70, "Evening"], [.86, "Midnight"], [.96, "Small hours"], [1.01, "Dawn"]];
  const hourName = p => HOURS.find(h => p < h[0])[1];
  let targetPhase = null;
  $("phase").addEventListener("input", e => { targetPhase = +e.target.value; scrub = performance.now(); $("hour").textContent = hourName(targetPhase); e.target.setAttribute("aria-valuetext", hourName(targetPhase)); });
  const nudge = d => { targetPhase = ((targetPhase ?? world.phase) + d + 1) % 1; scrub = performance.now(); poke(); };
  function stepPhase(dt) {
    const w = world; let nat = dt / CYCLE;
    if (targetPhase !== null) {
      // Glide to the chosen hour instead of jumping, taking the short way round.
      let d = targetPhase - w.phase; d -= Math.round(d);
      const v = d * (1 - Math.exp(-dt * 1.8)); w.phase = (w.phase + v + 1) % 1;
      if (Math.abs(d) < .0004 && performance.now() - scrub > 600) targetPhase = null;
    } else w.phase = (w.phase + nat) % 1;
    if (performance.now() - scrub > 1500 && targetPhase === null) $("phase").value = w.phase;
    const name = hourName(targetPhase ?? w.phase); if ($("hour").textContent !== name) { $("hour").textContent = name; $("phase").setAttribute("aria-valuetext", name); }
  }

  // ---------- pointer: drag looks, tap touches, hover leaves a wake ----------
  const ptr = new Map(); let vel = [0, 0], home = { yaw: 0 }, trail = null, pinch = 0;
  const ndc = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2]; };
  const clampPitch = p => Math.min(1.15, Math.max(-.30, p));
  function touchAt(x, y, s = 1) {
    const hit = world.waterAt(x, y);
    if (hit) { world.ripple(hit.x, hit.z, s); music?.touch?.(x, Math.min(1, Math.log(hit.dist / 6 + 1) / 4), s); }
    else { const d = world.rayAt(x, y); if (!world.touchCreature(d)) world.meteor(d, 1.1); /* a medusa answers instead of a falling star */ music?.skyTouch?.(x); }
  }
  const respan = () => { if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)); a.moved = b.moved = true; } };
  canvas.addEventListener("pointerdown", e => {
    if (!started || e.button > 0) return; canvas.setPointerCapture(e.pointerId);
    ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: ptr.size > 0 }); vel = [0, 0];
    respan();
  });
  canvas.addEventListener("pointermove", e => {
    poke(); if (!started) return; if (e.pointerType === "mouse" && !e.buttons) ptr.delete(e.pointerId); const p = ptr.get(e.pointerId), [nx, ny] = ndc(e);
    if (p) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > 7) p.moved = true;
      if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)); zoom(pinch / d); pinch = d; return; }
      if (p.moved) { const k = 2 * world.cam.tan[1] / canvas.clientHeight; vel = [-dx * k, dy * k]; world.yaw += vel[0]; world.pitch = clampPitch(world.pitch + vel[1]); lastLook = performance.now(); canvas.classList.add("drag"); }
    } else if (e.pointerType === "mouse") {
      const hit = world.waterAt(nx, ny); canvas.classList.toggle("touch", !!hit);
      if (hit && hit.dist < 90) {
        const now = performance.now(), d = trail ? Math.hypot(hit.x - trail.x, hit.z - trail.z) : 9;
        if (d > .7 + hit.dist * .09 && now - (trail?.t || 0) > 170) { world.ripple(hit.x, hit.z, .16, "hover"); trail = { ...hit, t: now }; }
      }
    }
  });
  const up = e => {
    const p = ptr.get(e.pointerId); ptr.delete(e.pointerId); respan(); canvas.classList.remove("drag");
    if (p && !p.moved && e.type === "pointerup" && started) { const [x, y] = ndc(e); touchAt(x, y, Math.min(1.25, .75 + (performance.now() - p.t) / 900)); }
  };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up); canvas.addEventListener("lostpointercapture", up);
  const zoom = k => { world.vfov = Math.min(1.15, Math.max(.32, world.vfov * k)); lastLook = performance.now(); };
  canvas.addEventListener("wheel", e => { e.preventDefault(); if (started) { zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .0012)); poke(); } }, { passive: false });
  function coast(dt) { // the glide after a drag; a hand held still lets it die away
    if (!ptr.size) { world.yaw += vel[0] * dt * 60; world.pitch = clampPitch(world.pitch + vel[1] * dt * 60); }
    const k = Math.exp(-dt * (ptr.size ? 12 : 3.2)); vel = vel.map(v => Math.abs(v) < 2e-5 ? 0 : v * k);
  }
  function stepLook(dt) {
    coast(dt);
    const idle = (performance.now() - lastLook) / 1000;
    if (idle > 45) { // after a while, drift back toward the giant
      const k = 1 - Math.exp(-dt * .05 * Math.min(1, (idle - 45) / 20)); world.yaw -= Math.atan2(Math.sin(world.yaw - home.yaw), Math.cos(world.yaw - home.yaw)) * k;
      world.pitch += (world.pitch0 - world.pitch) * k; world.vfov += (world.vfov0 - world.vfov) * k;
    }
  }

  // ---------- interface ----------
  const poke = () => { lastInput = performance.now(); body.classList.remove("idle"); };
  for (const ev of ["pointerdown", "keydown", "focusin"]) addEventListener(ev, poke);
  addEventListener("keydown", e => { if (e.key === "Tab") body.classList.add("keys"); }, true); addEventListener("pointerdown", () => body.classList.remove("keys"), true);
  $("bar").addEventListener("pointermove", poke); $("music").addEventListener("pointermove", poke);
  function setPaused(p) {
    if (!started) return; paused = p; body.classList.toggle("paused", p); const b = $("play"); b.setAttribute("aria-label", p ? "Play" : "Pause"); b.title = (p ? "Play" : "Pause") + " (space)";
    if (p) awake?.release().catch(() => {}); else stayAwake();
    if (!music) return;
    // Fade out before suspending; if play is pressed mid-fade, don't suspend.
    if (p) Promise.resolve(music.pause()).then(() => paused && ctx.suspend()).catch(() => {}); else ctx.resume().catch(() => {}).then(() => paused || music.resume());
  }
  // A phone call, a sleeping laptop or a changed headset can stop the sound behind our back: ask for it again.
  const wake = () => { if (ctx && music && started && !paused && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {}); };
  for (const ev of ["pointerup", "keydown", "focus", "pageshow"]) addEventListener(ev, wake); document.addEventListener("visibilitychange", () => document.hidden || wake());
  $("play").onclick = () => setPaused(!paused);
  $("volume").value = store.get("volume", .8);
  $("volume").addEventListener("input", e => { music?.setVolume(+e.target.value); store.set("volume", e.target.value); });
  const canFull = document.fullscreenEnabled || document.webkitFullscreenEnabled; $("full").hidden = !canFull;
  const toggleFull = () => { const d = document, el = d.documentElement; const r = (d.fullscreenElement || d.webkitFullscreenElement) ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (el.requestFullscreen || el.webkitRequestFullscreen).call(el); r?.catch?.(() => toast("Full screen isn't available here")); };
  $("full").onclick = toggleFull;
  const panel = open => { if (!open && $("music").contains(document.activeElement)) $("musicBtn").focus(); $("music").hidden = !open; $("musicBtn").setAttribute("aria-expanded", open); };
  $("musicBtn").onclick = () => panel($("music").hidden);
  $("add").onclick = () => $("files").click();
  const addFiles = async fs => {
    fs = [...fs].filter(f => /^(audio|video)\//.test(f.type) || /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|webm)$/i.test(f.name));
    if (!fs.length) return toast("Those don't look like audio files"); if (!music) return;
    const at = music.tracks.length; await music.addFiles(fs); if (music.useTracks(at) === false) toast("That file couldn't be played"); drawTracks(); if (paused) setPaused(false);
  };
  $("files").onchange = e => { addFiles(e.target.files); e.target.value = ""; };
  $("srcGen").onclick = () => { music.useGenerative(); drawTracks(); };
  $("prev").onclick = () => music.prev(); $("next").onclick = () => music.next();
  function drawTracks() {
    if (!music) return; const own = music.mode === "tracks"; $("srcGen").setAttribute("aria-pressed", !own);
    const at = [...$("tracks").querySelectorAll("button")].indexOf(document.activeElement); // the list is rebuilt: keep the keyboard where it was
    $("tracks").replaceChildren(...music.tracks.map((t, i) => { const li = document.createElement("li"), b = document.createElement("button"); b.type = "button"; b.textContent = t.bad ? `${t.name} (can't be played)` : t.name; b.disabled = !!t.bad; b.setAttribute("aria-pressed", own && i === music.current); b.onclick = () => { music.useTracks(i); drawTracks(); if (paused) setPaused(false); }; li.append(b); return li; })); if (at >= 0) { const b = $("tracks").querySelectorAll("button")[at]; (b && !b.disabled ? b : $("srcGen")).focus(); }
    $("prev").hidden = $("next").hidden = !own || music.tracks.length < 2;
    $("nowPlaying").textContent = own ? music.tracks[music.current]?.name ?? "Your tracks" : "Living music";
  }
  let dragDepth = 0; const hasFiles = e => e.dataTransfer?.types?.includes("Files");
  addEventListener("dragenter", e => { if (hasFiles(e)) { e.preventDefault(); dragDepth++; body.classList.add("dropping"); } });
  addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener("dragleave", e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; body.classList.remove("dropping"); } });
  addEventListener("drop", async e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; body.classList.remove("dropping"); const fs = [...e.dataTransfer.files]; if (!started) { if ($("enter").disabled) return toast("One moment, the sea is still waking"); await enter(); } addFiles(fs); });
  addEventListener("keydown", e => {
    if (!started || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target === quality && e.key.toLowerCase() !== "q") return;
    const inUi = e.target.closest?.("button,input"), k = e.key.toLowerCase(); if (e.repeat && !k.startsWith("arrow")) return;
    if (k === " " && !(inUi && inUi.matches("button"))) { e.preventDefault(); setPaused(!paused); }
    else if (k === "f") toggleFull(); else if (k === "m") panel($("music").hidden); else if (k === "escape") panel(false);
    else if (inUi?.matches?.("input")) return;
    else if (k === "arrowleft") { vel[0] = -.012; lastLook = performance.now(); } else if (k === "arrowright") { vel[0] = .012; lastLook = performance.now(); }
    else if (k === "arrowup") { vel[1] = .008; lastLook = performance.now(); } else if (k === "arrowdown") { vel[1] = -.008; lastLook = performance.now(); }
    else if (k === "q") nextPick();
    else if (k === "[") nudge(-.03); else if (k === "]") nudge(.03);
    else if (k === "enter" && !inUi) touchAt((Math.random() - .5) * 1.2, -.35 - Math.random() * .4, .9);
  });

  // ---------- adaptive quality ----------
  // A short ladder: first cheaper in ways nobody can see, then fewer pixels. It finds its rung in the first seconds and then stays;
  // later it moves only for a lasting problem, and climbs back at most once a minute. World.resize dissolves every change.
  const RUNGS = [[1, 0], [1, 1], [.87, 1], [.74, 1], [.62, 1], [.47, 1]], LOW = 4, LAST = RUNGS.length - 1; // [resolution, eco]; the last rung is for emergencies
  const perf = { level: 0, base: 16.7, from: null, t: [], good: 0, bad: 0, flat: 0, moved: -1e9, rose: -1e9, wall: -1, wallUntil: 0, penalty: 3e5, start: 0, pick: ["fine", "light"].find(k => k === store.get("quality")) || "auto" };
  function setLevel(l, now) {
    if (l === perf.level) return; perf.level = l; [world.scale, world.eco] = RUNGS[l]; world.resize(); perf.moved = now; perf.t.length = 0; perf.good = perf.bad = perf.flat = 0; store.set("level", l); if (paused) { world.heldK = 0; seen = ""; } // a held picture has no time to dissolve
  }
  // Choose before allocating render targets, including on a first visit.
  if (safe) perf.pick = "light";
  const previous = Number(store.get("level", 4));
  perf.level = perf.pick === "fine" ? 0 : perf.pick === "light" ? 3 : Math.min(LOW, Math.max(0, Math.floor(Number.isFinite(previous) ? previous : 4) - 1));
  const quality = $("quality");
  quality.value = perf.pick;
  quality.onchange = applyQuality;
  function nextPick() {
    quality.selectedIndex = (quality.selectedIndex + 1) % quality.options.length;
    applyQuality();
  }
  function applyQuality() {
    const now = performance.now();
    perf.pick = quality.value;
    store.set("quality", perf.pick);
    toast("Picture quality: " + quality.selectedOptions[0].text);
    if (perf.pick === "auto") { perf.start = now; perf.from = null; } else setLevel(perf.pick === "fine" ? 0 : 3, now);
  }
  function adapt(ms, now) {
    if (perf.pick !== "auto" || now < perf.start + 2500 || now < perf.moved + 1500 || document.hidden || ms > 200) { perf.t.length = 0; return; }
    perf.t.push(ms); if (perf.t.length < 40) return;
    const s = perf.t.sort((a, b) => a - b), mid = s.slice(4, 36).reduce((a, b) => a + b) / 32, even = s[8] > mid * .96 && s[32] < mid * 1.04, beat = s[30] - s[10] < mid * .2, settling = now < perf.start + 26000, L = perf.level, drops = s.filter(x => x > perf.base * 1.6).length; perf.t.length = 0; // the mean of a short window without its hiccups
    if (perf.flat >= 3 && even && mid < 21) perf.base = mid; // a steady 50 Hz
    if (mid < perf.base * .8) perf.base = Math.max(16.7, mid);
    // An even pace with dropped frames in it reads as judder. The first step costs nothing anyone can see, so it takes few of them; losing pixels takes more.
    const judder = L < 3 && drops >= (L ? 4 : 3);
    if (mid > perf.base * 1.2 || judder) { perf.good = perf.flat = 0; perf.bad++; } else if (mid < perf.base * 1.056 && drops < 2) { perf.bad = perf.flat = 0; perf.good++; } else { perf.good = perf.bad = 0; perf.flat++; }
    const tried = now < perf.rose + 15000; // just climbed: judge it quickly
    if (perf.bad >= (settling || tried ? 2 : 6)) {
      perf.from ??= { mid, level: L };
      // Fewer pixels bought nothing: the display itself is slow (battery saver) or the limit lies elsewhere, and keeps an even beat. Accept its pace, give the sharpness back.
      if (L >= LOW && perf.from.level < L && mid > perf.from.mid * .94 && beat) { const f = perf.from; perf.from = null; perf.base = mid; return setLevel(f.level, now); }
      if (L >= LOW && mid < 28) { perf.bad = 0; return; } // smooth enough to rather keep the detail
      if (now < perf.rose + 240000) { perf.wall = L; perf.wallUntil = now + perf.penalty; perf.penalty = Math.min(perf.penalty * 2, 36e5); perf.rose = -1e9; }
      return setLevel(Math.min(LAST, L + (settling && mid > perf.base * 2.5 ? 2 : 1)), now);
    }
    const p = world.phase, dark = p > .40 && p < .50; // never in the middle of the eclipse
    if (L > 0 && perf.good >= 20 && !dark && now > perf.moved + 60000 && !(L - 1 <= perf.wall && now < perf.wallUntil)) { perf.rose = now; perf.from = null; setLevel(L - 1, now); }
  }

  // One pixel of the picture on one pixel of the screen: with a zoom of 125 % the window is seldom a whole number of pixels wide, and the browser would stretch the picture a hair and blur it all.
  function snap() {
    const c = canvas.style, d = devicePixelRatio || 1; c.width = c.height = c.imageRendering = ""; world.resize();
    const r = canvas.getBoundingClientRect(), W = canvas.width, H = canvas.height; if (Math.abs(r.width * d - W) < 1.5 && Math.abs(r.height * d - H) < 1.5 && (r.width * d !== W || r.height * d !== H)) { c.width = W / d + "px"; c.height = H / d + "px"; c.imageRendering = "pixelated"; }
  }

  // ---------- loop ----------
  let worldTick = 0, seen = "", heard = 0, dpr = devicePixelRatio;
  function frame(now) {
    requestAnimationFrame(frame); const ms = now - last; last = now; const dt = Math.min(.05, Math.max(0, ms / 1000));
    if (lost) return; if (devicePixelRatio !== dpr) { dpr = devicePixelRatio; snap(); } // moved to another screen, or zoomed
    if (!paused) adapt(ms, now);
    // Back from another tab: the music went on through the day, so the sky catches up with it.
    if (music && started && !paused) { const t = ctx.currentTime; if (ms > 1500 && targetPhase === null) world.phase = (world.phase + Math.max(0, t - heard) / CYCLE) % 1; heard = t; }
    world.fade = Math.min(1, (world.fade || 0) + dt / 2.6);
    if (paused) { // hold the last image, but redraw it when the window, the view or the hour changes
      coast(dt); if (targetPhase !== null) stepPhase(dt);
      const is = [canvas.width, canvas.height, world.yaw, world.pitch, world.vfov, world.phase, world.fade].join(); if (is !== seen) { seen = is; world.heldK = 0; world.render(0); } return;
    }
    seen = "";
    world.still = calm.matches;
    if (started) { stepPhase(dt); stepLook(dt); }
    if (music && started) {
      music.update?.(); const l = music.levels(), k = 1 - Math.exp(-dt * 2.2); world.bass += (l.bass - world.bass) * k; world.level += (l.level - world.level) * k;
      if (typeof music.breath === "number") world.breathIn = music.breath;
      if (music.chord) { world.hueGoal = (music.chord.hue || 0) * .22; }
      if (now - worldTick > 250) { worldTick = now; if (world.state) music.setWorld(world.state); }
    }
    world.hueShift = (world.hueShift || 0) + ((world.hueGoal || 0) - (world.hueShift || 0)) * (1 - Math.exp(-dt * .12));
    world.render(dt);
    if (started && now - lastInput > 4200 && !$("music").matches(":not([hidden])") && !quality.matches(":is(:open)") && !$("bar").contains(document.activeElement?.matches?.(":focus-visible") ? document.activeElement : null)) body.classList.add("idle");
  }
  let lost = false;
  // The GPU was taken away (driver update, sleep, too many tabs). Music plays on; the world is rebuilt where it was.
  const GONE = "The graphics card stopped answering. Reload the page to bring the picture back."; let goneTimer;
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); if (!world) return; lost = true; toast("The picture slipped away for a moment. It should come back by itself.", 9000); goneTimer = setTimeout(() => fail(GONE), 9000); });
  canvas.addEventListener("webglcontextrestored", async () => {
    clearTimeout(goneTimer); if (!world || !started) return location.reload();
    try {
      const old = world, w = await makeWorld(); for (const k of ["phase", "time", "yaw", "pitch", "vfov", "scale", "eco", "deep", "hueShift", "hueGoal", "totality", "wholeT", "whole", "hush", "bloomT", "bloomK", "bloomAz", "bloomSeed", "levNow", "dreamSeaT"]) if (old[k] !== undefined) w[k] = old[k];
      w.fade = 0; world = w; snap(); lost = false; seen = ""; $("toast").classList.remove("on"); if (started) body.classList.remove("intro");
    } catch (e) { console.error(e); if (!world.gl.isContextLost()) fail(GONE); }
  });
  addEventListener("resize", () => { if (!lost && world) snap(); });

  // Keep the screen from dimming while the piece plays; the browser drops the lock whenever the tab is hidden.
  let awake = null;
  async function stayAwake() { if (started && !paused && !document.hidden && navigator.wakeLock && (!awake || awake.released)) try { awake = await navigator.wakeLock.request("screen"); } catch {} }
  addEventListener("visibilitychange", stayAwake);
  async function enter() {
    if (started) return; started = true; lastLook = performance.now(); body.classList.add("begin"); body.classList.remove("intro"); setTimeout(() => body.classList.remove("begin"), 4500); stayAwake(); canvas.focus({ preventScroll: true }); lastInput = lastLook + 4200;
    if (ctx) await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 1500))]); // may never answer without a sound device; wake() asks again
    try { await ready; } catch {}
    if (music) { music.setWorld(world.state || { phase: world.phase, night: 0, eclipse: 0, sunset: 0 }); music.setVolume(+$("volume").value); music.start(); } else toast("Sound isn't available in this browser");
  }
  $("enter").onclick = enter;

  // ---------- boot ----------
  let ready = Promise.resolve();
  async function makeWorld(onProgress) {
    canvas.style.visibility = "hidden"; // showing it would wait for the GPU
    const gl = GLX.init(canvas);
    if (!gl) throw new Error("WebGL 2 with floating-point render targets is unavailable. Check browser hardware acceleration.");
    onProgress?.(0);
    await GLX.warm(World.sources(), onProgress, safe);
    status("Building scene…");
    await new Promise(r => setTimeout(r, 20));
    const w = new World(canvas, RUNGS[perf.level], safe);
    if (gl.isContextLost()) throw new Error("Graphics context lost while building the scene.");
    if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error("Not enough graphics memory for the scene.");
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t = performance.now(); gl.flush();
    while (s && gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() - t < 15000) await new Promise(r => setTimeout(r, 16)); // let the bakes finish without freezing the page
    gl.deleteSync(s);
    if (gl.isContextLost()) throw new Error("Graphics context lost during startup.");
    canvas.style.visibility = ""; return w;
  }
  const woken = p => $("enter").style.setProperty("--woken", p.toFixed(2)); // the button brightens as the place loads
  const boot = async () => {
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30))); // let the button paint first
    status("Checking graphics…");
    const gl = GLX.init(canvas), info = gl?.getExtension("WEBGL_debug_renderer_info");
    if (gl && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))) return fail("This browser is drawing without the graphics card, which is far too slow for this place. Turn on hardware acceleration in its settings, then reload.");
    world = await makeWorld(p => { status(`Compiling shaders… ${Math.round(p * 100)}%`); woken(p * .7); });
    world.fade = 0; snap(); perf.start = last = performance.now(); requestAnimationFrame(frame);
    status("Preparing sound…");
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" }); music = new Music(ctx);
      music.onNote = n => world.note(n); music.onChange = drawTracks; music.onError = n => { toast(`Couldn't play ${n}`); drawTracks(); };
      let timer;
      try {
        ready = Promise.race([music.prepare(p => woken(.7 + p * .3)), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Sound preparation timed out.")), 30000);
        })]);
        await ready;
      } finally { clearTimeout(timer); }
    } catch (e) { console.error(e); music = null; toast("Sound unavailable. You can still begin."); }
    if (body.classList.contains("failed")) return;
    $("loading").hidden = true;
    $("enter").hidden = $("enter").disabled = false; if (document.activeElement === body) $("enter").focus({ preventScroll: true, focusVisible: false });
  };
  $("phase").setAttribute("aria-valuetext", hourName(.385));
  boot().catch(e => {
    console.error(e);
    if (!safe && e.name === "TimeoutError") {
      status("Shader compilation stalled. Retrying in safe mode…");
      return setTimeout(() => location.replace(retryURL.href), 1000);
    }
    fail(`${$("loading").textContent} — ${String(e.message || e).slice(0, 600)}`);
  });
  window.rings = { get world() { return world; }, get music() { return music; }, touchAt, enter };
}
