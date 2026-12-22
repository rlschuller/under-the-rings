/*
 * music.js: the sound of "Under the rings"
 *
 * Everything here is synthesised at load time and composed while it plays.
 * There are no samples, no dependencies and no network access.
 *
 * The file has four parts:
 *   1. createSynth()   offline sound design: pads, choir, strings, piano, glass,
 *                      ocean noise and the reverb impulse. Pure functions with no
 *                      outside references, because the source is also run in a Worker.
 *   2. The score       harmonic "rooms", motifs, voicing and voice-leading rules.
 *   3. class Music     the mixing graph, the instruments and the live composer.
 *   4. User tracks     playlist decks, onset detection and key estimation.
 *
 * Conventions: pitches are MIDI numbers, times are AudioContext seconds, and
 * "pc" means pitch class (0..11).
 */
(function (global) {
'use strict';

/* ======================================================================== *
 * 1. Sound design
 * ======================================================================== */

/*
 * Every renderer is a generator that yields often. A Worker runs it straight
 * through; the main-thread fallback runs it in slices of a few milliseconds.
 */
function createSynth() {
  const TAU = Math.PI * 2;
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const gauss = (x) => Math.exp(-x * x);
  const bump = (f, centre, width) => gauss((f - centre) / width);

  function random(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* In-place radix-2 FFT. Every spectrum here has random phases, so the
   * direction of the transform does not matter. */
  const tables = {};
  function* fft(re, im) {
    const N = re.length;
    let tw = tables[N];
    if (!tw) {
      tw = tables[N] = { c: new Float32Array(N / 2), s: new Float32Array(N / 2) };
      for (let i = 0; i < N / 2; i++) {
        tw.c[i] = Math.cos(TAU * i / N);
        tw.s[i] = Math.sin(TAU * i / N);
        if ((i & 65535) === 65535) yield;
      }
    }
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
      if ((i & 65535) === 65535) yield;
    }
    const { c, s } = tw;
    let work = 0;
    for (let half = 1; half < N; half <<= 1) {
      const step = N / (half * 2);
      for (let i = 0; i < N; i += half * 2) {
        // The largest butterflies are cut into pieces, to keep each slice short.
        for (let from = 0; from < half; from += 65536) {
          const to = Math.min(half, from + 65536);
          for (let j = i + from, k = from * step; j < i + to; j++, k += step) {
            const l = j + half;
            const wr = c[k], wi = s[k];
            const xr = re[l] * wr - im[l] * wi;
            const xi = re[l] * wi + im[l] * wr;
            re[l] = re[j] - xr; im[l] = im[j] - xi;
            re[j] += xr; im[j] += xi;
          }
          work += to - from;
          if (work > 60000) { work = 0; yield; }
        }
      }
    }
  }

  /* Turns a magnitude spectrum (bins 0..N/2) into a seamless stereo loop.
   * Positive and negative frequencies get independent random phases, which
   * makes the real and imaginary outputs two unrelated signals with the same
   * colour. `mono` folds them together: 0 is fully wide, 1 is mono. */
  function* loopFromSpectrum(mag, N, rnd, mono, rms) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 1; k < N / 2; k++) {
      if (mag[k] > 1e-7) {
        let p = rnd() * TAU;
        re[k] = mag[k] * Math.cos(p); im[k] = mag[k] * Math.sin(p);
        // Fully mono sounds use one side only, or the two would interfere.
        if (mono < 1) {
          p = rnd() * TAU;
          re[N - k] = mag[k] * Math.cos(p); im[N - k] = mag[k] * Math.sin(p);
        }
      }
      if ((k & 32767) === 32767) yield;
    }
    yield* fft(re, im);
    yield;
    const a = Math.cos(mono * Math.PI / 4), b = Math.sin(mono * Math.PI / 4);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const l = re[i] * a + im[i] * b, r = im[i] * a + re[i] * b;
      re[i] = l; im[i] = r;
      sum += l * l + r * r;
    }
    yield;
    const g = rms / Math.sqrt(sum / (2 * N));
    for (let i = 0; i < N; i++) { re[i] *= g; im[i] *= g; }
    return [re, im];
  }

  /* PADsynth: each partial becomes a narrow band of noise instead of a line,
   * so a single note already sounds like many players. */
  function addPartial(mag, binHz, f, amp, cents, minHz) {
    const w = Math.max(minHz || 0.12, f * (Math.pow(2, cents / 1200) - 1));
    const lo = Math.max(1, Math.floor((f - 3.2 * w) / binHz));
    const hi = Math.min(mag.length - 1, Math.ceil((f + 3.2 * w) / binHz));
    // Constant power whatever the width.
    const scale = amp / Math.sqrt(Math.max(1, w / binHz));
    for (let k = lo; k <= hi; k++) mag[k] += scale * gauss((k * binHz - f) / w);
  }

  const VOWELS = {
    // [frequency, bandwidth, level]
    oo: [[340, 130, 1], [780, 170, 0.32], [2500, 380, 0.022], [3300, 450, 0.012]],
    ah: [[640, 190, 1], [1080, 210, 0.62], [2650, 380, 0.13], [3400, 480, 0.07]],
  };

  const SPECTRA = {
    // Soft, hollow and warm: the bed everything else rests on.
    pad(mag, binHz, f0) {
      for (let n = 1; n * f0 < 6000 && n < 40; n++) {
        const f = n * f0;
        const a = Math.pow(n, -1.55) * (n % 2 ? 1 : 0.72) / (1 + Math.pow(f / 2600, 2));
        addPartial(mag, binHz, f, a, 7);
        addPartial(mag, binHz, f, a * 0.55, 24 + n * 0.8);
      }
      return 0.22;
    },
    // Bowed ensemble with a resonant wooden body.
    strings(mag, binHz, f0) {
      for (let n = 1; n * f0 < 9000 && n < 60; n++) {
        const f = n * f0;
        const body = 0.55 + 0.6 * bump(f, 290, 90) + 0.55 * bump(f, 560, 160) +
          0.45 * bump(f, 1250, 380) + 0.25 * bump(f, 2600, 700);
        const a = Math.pow(n, -1.05) * body / (1 + Math.pow(f / 3800, 3));
        addPartial(mag, binHz, f, a, 11 + n * 0.25);
        addPartial(mag, binHz, f, a * 0.35, 30);
      }
      return 0.25;
    },
    // Wordless voices. Formants stay put while the pitch moves.
    choir(mag, binHz, f0, job) {
      const formants = VOWELS[job.vowel];
      const shape = (f) => {
        let v = 0.012;
        for (const [c, w, l] of formants) v += l / (1 + Math.pow((f - c) / w, 2));
        return v;
      };
      for (let n = 1; n * f0 < 7500 && n < 50; n++) {
        const f = n * f0;
        const a = Math.pow(n, -0.75) * shape(f) + (n === 1 ? 0.22 : 0);
        addPartial(mag, binHz, f, a, 13);
        addPartial(mag, binHz, f, a * 0.5, 34);
      }
      // Breath: formant-coloured air, far below the tone.
      for (let k = Math.floor(500 / binHz); k * binHz < 7000; k++) {
        mag[k] += 0.0011 * Math.sqrt(shape(k * binHz));
      }
      return 0.28;
    },
    // Bowed glass: a nearly pure tone with a faint cloud above it.
    glass(mag, binHz, f0) {
      const partials = [[1, 1], [2.003, 0.22], [3.007, 0.07], [4.02, 0.045], [6.05, 0.012]];
      for (const [r, a] of partials) {
        if (r * f0 > 11000) continue;
        addPartial(mag, binHz, r * f0, a, 3.5);
        addPartial(mag, binHz, r * f0, a * 0.3, 14);
      }
      return 0.12;
    },
    // Round low end with enough overtones to survive small speakers.
    bass(mag, binHz, f0) {
      // One exact bin per partial: a low note that beats sounds like a fault.
      const amps = [1, 0.62, 0.36, 0.17, 0.09, 0.045, 0.025];
      amps.forEach((a, i) => { mag[Math.round((i + 1) * f0 / binHz)] = a; });
      return 1;
    },
    // Shared noise for surf, wind and falling stars.
    noise(mag, binHz) {
      for (let k = 1; k < mag.length; k++) {
        const f = k * binHz;
        const x = f * f / 81e6;
        if (f > 25 && f < 14000) mag[k] = 1 / (Math.sqrt(f) * (1 + x * x));
      }
      return 0.2;
    },
  };

  function* renderLoop(job, sr) {
    const N = 1 << job.bits, binHz = sr / N;
    const mag = new Float32Array(N / 2);
    const mono = SPECTRA[job.kind](mag, binHz, job.midi ? hz(job.midi) : 0, job);
    yield;
    return yield* loopFromSpectrum(mag, N, random(job.seed), mono, 0.1);
  }

  /* Adds a decaying sinusoid to both channels (two-pole resonator). */
  function ring(L, R, sr, f, t60, ampL, ampR, phase) {
    const w = TAU * f / sr;
    const r = Math.pow(10, -3 / (t60 * sr));
    const top = Math.max(ampL, ampR);
    if (f > sr * 0.45 || top < 1e-5) return 0;
    const n = Math.min(L.length, Math.ceil(t60 * sr * Math.log10(top / 1e-5) / 3));
    const c = 2 * r * Math.cos(w), d = r * r;
    let y1 = Math.sin(phase - w) / r, y2 = Math.sin(phase - 2 * w) / d;
    for (let i = 0; i < n; i++) {
      const y = c * y1 - d * y2;
      y2 = y1; y1 = y;
      L[i] += y * ampL; R[i] += y * ampR;
    }
    return n;
  }

  /* Raised-cosine onset, fade at the very end, then peak normalisation. */
  function finish(L, R, sr, attack, tail, peak) {
    const a = Math.floor(attack * sr), z = Math.floor(tail * sr), n = L.length;
    for (let i = 0; i < a; i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * i / a);
      L[i] *= g; R[i] *= g;
    }
    for (let i = 0; i < z; i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * i / z);
      L[n - 1 - i] *= g; R[n - 1 - i] *= g;
    }
    let max = 1e-9;
    for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(L[i]), Math.abs(R[i]));
    const g = peak / max;
    for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; }
    return [L, R];
  }

  /* A piano with a strip of felt between hammers and strings. */
  function* renderPiano(job, sr) {
    const rnd = random(job.seed), m = job.midi, f0 = hz(m);
    const seconds = Math.max(4, 10.5 - (m - 36) * 0.12);
    const n = Math.floor(seconds * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    const stiffness = 0.00011 * Math.pow(2, Math.max(0, m - 45) / 11);
    const felt = 620 + 9 * (m - 36);
    const t1 = 22 * Math.pow(2, -(m - 36) / 26);
    let work = 0;
    for (let k = 1; k < 44; k++) {
      const f = k * f0 * Math.sqrt(1 + stiffness * k * k);
      if (f > 7000) break;
      const strike = Math.abs(Math.sin(Math.PI * k * 0.121)) + 0.08;
      const amp = strike * Math.pow(k, -0.65) * Math.exp(-Math.pow(f / felt, 0.85));
      const t60 = t1 / (1 + Math.pow(f / 1300, 1.25) * 1.1 + k * 0.05);
      const pan = 0.28 * (rnd() * 2 - 1), cents = 0.35 + rnd() * 0.55;
      const up = Math.pow(2, cents / 1200);
      // One string dies quickly and the other lingers: the double decay that
      // makes a piano note bloom and then sing.
      work += ring(L, R, sr, f / up, t60 * 0.42, amp * (1 - pan), amp * (1 + pan), 0.3);
      work += ring(L, R, sr, f * up, t60, amp * 0.42 * (1 + pan), amp * 0.42 * (1 - pan), 0.9);
      if (work > 500000) { work = 0; yield; }
    }
    // The hammer: a breath of low noise, felt more than heard.
    let peak = 0;
    for (let i = 0; i < sr * 0.1; i++) peak = Math.max(peak, Math.abs(L[i]));
    let a = 0, b = 0;
    const cut = 1 - Math.exp(-TAU * 330 / sr);
    for (let i = 0; i < sr * 0.16; i++) {
      a += cut * ((rnd() * 2 - 1) - a); b += cut * (a - b);
      const v = b * peak * 0.7 * Math.exp(-i / sr / 0.028);
      L[i] += v; R[i] += v * 0.9;
    }
    yield;
    const out = finish(L, R, sr, 0.007, 1.2, 0.5);
    if (!job.ghost) return out;
    // The same note, remembered backwards. Returned as channels 3 and 4.
    const g = Math.floor(3.6 * sr);
    const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, x));
    for (const c of [L, R]) {
      yield;
      const back = new Float32Array(g);
      for (let i = 0; i < g; i++) back[i] = c[g - 1 - i] * ease(i / (1.2 * sr)) * ease((g - 1 - i) / (0.09 * sr));
      out.push(back);
    }
    return out;
  }

  /* Struck glass: close to harmonic so it never sours, but not quite. */
  function* renderBell(job, sr) {
    const rnd = random(job.seed), m = job.midi, f0 = hz(m);
    const long = 7.4 * Math.pow(2, -(m - 60) / 26);
    const n = Math.floor(Math.min(6, long) * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    const modes = [
      [1, 1, 1], [2.004, 0.34, 0.6], [2.99, 0.12, 0.34], [4.07, 0.15, 0.22],
      [5.42, 0.05, 0.13], [6.8, 0.035, 0.08],
    ];
    let work = 0;
    for (const [ratio, amp, life] of modes) {
      const f = ratio * f0;
      if (f > 9500) continue;
      const beat = 0.22 + rnd() * 0.35, pan = 0.35 * (rnd() * 2 - 1);
      const soft = amp / (1 + Math.pow(f / 4200, 2));
      work += ring(L, R, sr, f - beat, long * life, soft * (0.62 + pan), soft * (0.62 - pan), rnd() * 0.4);
      work += ring(L, R, sr, f + beat, long * life * 0.9, soft * (0.4 - pan), soft * (0.4 + pan), rnd() * 0.4);
      if (work > 500000) { work = 0; yield; }
    }
    return finish(L, R, sr, 0.005, 0.8, 0.5);
  }

  /* Reverb impulse: noise split into bands, each with its own decay time.
   * Fully dense noise has no modes, so nothing can ring metallically. */
  function* renderReverb(job, sr) {
    const rnd = random(job.seed);
    const N = 1 << Math.ceil(Math.log2(job.seconds * sr));
    const n = Math.floor(job.seconds * sr), binHz = sr / N;
    const L = new Float32Array(n), R = new Float32Array(n);
    // [centre Hz, RT60 seconds, level]
    const bands = [
      [90, 4.2, 0.55], [180, 5.4, 0.7], [360, 6.6, 0.8], [720, 7.6, 1],
      [1440, 7.0, 1], [2880, 5.2, 0.85], [5760, 3.0, 0.6], [11520, 1.5, 0.35],
    ];
    const last = bands.length - 1;
    for (let b = 0; b <= last; b++) {
      const [centre, rt, level] = bands[b];
      const re = new Float32Array(N), im = new Float32Array(N);
      const from = b ? Math.max(1, Math.floor(centre / 2 / binHz)) : 1;
      const to = Math.min(N / 2 - 1, Math.ceil(centre * 2 / binHz));
      for (let k = from; k <= to; k++) {
        // Complementary cosine crossovers, one octave to each side.
        const x = Math.log2(k * binHz / centre);
        let g = Math.abs(x) >= 1 ? 0 : Math.cos(x * Math.PI / 2);
        if (b === 0 && x < 0) g = Math.min(1, k * binHz / 45);
        if (b === last && x > 0) g = Math.max(0, 1 - x * 1.4);
        g *= level;
        let p = rnd() * TAU;
        re[k] = g * Math.cos(p); im[k] = g * Math.sin(p);
        p = rnd() * TAU;
        re[N - k] = g * Math.cos(p); im[N - k] = g * Math.sin(p);
        if ((k & 32767) === 32767) yield;
      }
      yield* fft(re, im);
      const decay = Math.pow(10, -3 / (rt * sr));
      const pre = Math.floor(job.preDelay * sr);
      const build = 0.09 * sr;
      let env = 1;
      for (let i = pre; i < n; i++) {
        const age = i - pre;
        const rise = age < build ? Math.sin(Math.PI / 2 * age / build) : 1;
        L[i] += re[i] * env * rise; R[i] += im[i] * env * rise;
        env *= decay;
        if ((i & 65535) === 65535) yield;
      }
    }
    let sum = 0;
    const tail = Math.floor(2.5 * sr);
    for (let i = 0; i < n; i++) {
      if (i > n - tail) {
        const g = 0.5 - 0.5 * Math.cos(Math.PI * (n - 1 - i) / tail);
        L[i] *= g; R[i] *= g;
      }
      sum += L[i] * L[i] + R[i] * R[i];
    }
    yield;
    // Unit energy per channel: a steady tone comes back about as loud as it went in.
    const g = 1 / Math.sqrt(sum / 2);
    for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; }
    return [L, R];
  }

  function jobs(seed, sr) {
    const list = [{ key: 'reverb', kind: 'reverb', seconds: 7, preDelay: 0.035 }];
    const loops = (name, bits, notes, extra) => notes.forEach((midi) =>
      list.push(Object.assign({ key: name, kind: name, bits, midi }, extra)));
    list.push({ key: 'noise', kind: 'noise', bits: 19 });
    loops('pad', 19, [48, 55, 62, 69, 76]);
    loops('strings', 18, [50, 57, 64, 71, 78]);
    // Bass pitches sit exactly on FFT bins (within three cents of these notes).
    const bin = sr / (1 << 18);
    loops('bass', 18, [33, 40].map((m) => 69 + 12 * Math.log2(Math.round(hz(m) / bin) * bin / 440)));
    loops('choir', 17, [52, 58, 64, 70, 76], { key: 'choirOo', vowel: 'oo' });
    loops('choir', 17, [52, 58, 64, 70, 76], { key: 'choirAh', vowel: 'ah' });
    loops('glass', 17, [72, 80, 88]);
    for (const midi of [36, 43, 50, 57, 64, 71, 78, 85]) list.push({ key: 'piano', kind: 'piano', midi, ghost: midi >= 57 && midi <= 78 });
    for (const midi of [62, 70, 78, 86, 94]) list.push({ key: 'bell', kind: 'bell', midi });
    list.forEach((job, i) => { job.seed = (seed + i * 7919) >>> 0; });
    return list;
  }

  function render(job, sr) {
    if (job.kind === 'piano') return renderPiano(job, sr);
    if (job.kind === 'bell') return renderBell(job, sr);
    if (job.kind === 'reverb') return renderReverb(job, sr);
    return renderLoop(job, sr);
  }

  return { jobs, render };
}

/* The whole body of the Worker. */
function workerMain(factory) {
  const synth = factory();
  self.onmessage = (e) => {
    const { id, job, sr } = e.data;
    const it = synth.render(job, sr);
    let step = it.next();
    while (!step.done) step = it.next();
    self.postMessage({ id, channels: step.value }, step.value.map((c) => c.buffer));
  };
}

/* ======================================================================== *
 * 2. The score
 * ======================================================================== */

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

/*
 * A room is a small harmonic place the music lives in for a few minutes.
 * Each chord is [bass, tones, scale?], in semitones above the room's tonic.
 * Tones are in order of importance: the first three give the chord its colour
 * and the voicing search tries hard to include them.
 *
 * Many rooms drift by chromatic mediants or parallel major ninths: chords from
 * different keys joined by the notes they share. Nothing resolves in the usual
 * way, and nothing is out of place, which is how harmony behaves in a dream.
 */
const ROOMS = {
  dawn: [
    { name: 'first light', scale: MAJOR, chords: [
      [0, [7, 2, 0, 4]],               // Iadd9, open
      [0, [9, 5, 0, 7]],               // IVadd9 over the tonic pedal
      [0, [4, 7, 2, 9]],               // I6/9
      [0, [2, 7, 9, 5]],               // Vsus over the pedal
    ] },
    { name: 'thaw', scale: MAJOR, chords: [
      [5, [9, 4, 7, 0]],               // IVmaj9
      [4, [7, 0, 2, 9]],               // I6/9 over its third
      [2, [5, 0, 4, 9]],               // ii9
      [0, [4, 7, 2, 0]],               // Iadd9
    ] },
    { name: 'tide line', scale: LYDIAN, chords: [
      [0, [4, 7, 2, 11]],              // Imaj9
      [9, [0, 4, 7, 2]],               // vi11
      [2, [6, 9, 4, 2]],               // IIadd9
      [7, [11, 2, 9, 4]],              // V6/9
    ] },
  ],
  day: [
    { name: 'open water', scale: LYDIAN, chords: [
      [0, [4, 11, 2, 7]],              // Imaj9
      [0, [6, 9, 2, 4]],               // II/I, the floating lydian colour
      [11, [2, 6, 9, 4]],              // vii11
      [4, [7, 11, 2, 6]],              // iii9
    ] },
    { name: 'lucid', scale: MAJOR, chords: [
      [0, [4, 11, 2, 7]],              // Imaj9
      [8, [0, 3, 7, 2], [0, 2, 3, 5, 7, 8, 10]],    // bVImaj7#11: the floor becomes sky
      [5, [9, 4, 7, 0]],               // IVmaj9
      [3, [7, 2, 10, 5], [0, 2, 3, 5, 7, 9, 10]],   // bIIImaj9
    ] },
    { name: 'slow wings', scale: MAJOR, chords: [
      [5, [9, 0, 7, 4]],               // IVmaj9
      [7, [11, 2, 9, 4]],              // V6/9
      [4, [7, 11, 2, 0]],              // Imaj9 over its third
      [9, [0, 4, 7, 2]],               // vi11
      [2, [5, 0, 4, 9]],               // ii9
    ] },
    { name: 'heat shimmer', scale: LYDIAN, chords: [
      [0, [4, 11, 6, 2]],              // Imaj9#11
      [2, [6, 9, 4, 11]],              // II6/9
      [9, [4, 11, 2, 7]],              // vi11
      [4, [7, 2, 11, 6]],              // iii9
    ] },
    { name: 'two suns', scale: MAJOR, chords: [
      [0, [4, 11, 2, 7]],              // Imaj9
      [10, [2, 9, 0, 5], [0, 2, 4, 5, 7, 9, 10]],   // bVIImaj9, the same light one step lower
      [5, [9, 4, 7, 0]],               // IVmaj9
      [0, [7, 2, 9, 5]],               // Isus
    ] },
    { name: 'glass bay', scale: MAJOR, chords: [
      [0, [4, 7, 2, 9]],               // I6/9
      [3, [7, 2, 10, 5], [0, 2, 3, 5, 7, 9, 10]],   // bIIImaj9, a cloud crossing
      [5, [9, 4, 7, 0]],               // IVmaj9
      [0, [4, 7, 2, 11]],              // Imaj9
    ] },
  ],
  eclipse: [
    // Chromatic mediants turning around tones that never move.
    { name: 'shadow', scale: MINOR, chords: [
      [0, [7, 2, 0]],                  // bare fifth and ninth
      [8, [0, 3, 7, 2], [0, 2, 3, 5, 7, 8, 10]],    // bVImaj7#11, totality
      [3, [7, 10, 2, 5]],              // bIIImaj9
      [0, [4, 7, 2, 11], MAJOR],       // Imaj9, light returns
    ] },
    { name: 'corona', scale: MINOR, chords: [
      [0, [7, 2, 0]],
      [5, [8, 0, 7, 3], [0, 2, 3, 5, 7, 8, 10]],    // iv9
      [8, [0, 3, 7, 10]],              // bVImaj9
      [10, [2, 5, 0, 9], DORIAN],      // bVIImaj9
    ] },
  ],
  dusk: [
    { name: 'long shadow', scale: MAJOR, chords: [
      [9, [0, 7, 11, 4]],              // vi9
      [5, [9, 4, 7, 0]],               // IVmaj9
      [4, [7, 0, 2, 9]],               // I6/9 over its third
      [7, [0, 2, 9, 4]],               // V13sus
    ] },
    { name: 'falling', scale: MAJOR, chords: [
      [5, [9, 4, 7, 0]],               // IVmaj9
      [4, [7, 11, 2, 4]],              // iii7
      [2, [5, 0, 4, 9]],               // ii9
      [0, [4, 11, 2, 7]],              // Imaj9
    ] },
    { name: 'ember', scale: MAJOR, chords: [
      [2, [5, 0, 4, 9]],               // ii9
      [9, [0, 7, 11, 4]],              // vi9
      [5, [9, 0, 4, 7]],               // IVmaj9
      [0, [4, 9, 2, 7]],               // I6/9
    ] },
    { name: 'afterglow', scale: MAJOR, chords: [
      [0, [4, 7, 2, 0]],               // Iadd9
      [9, [0, 4, 7, 2]],               // vi11
      [5, [8, 0, 2, 7], [0, 2, 4, 5, 7, 8, 11]],    // iv6/9, the borrowed ache
      [0, [4, 7, 2, 9]],               // I6/9
    ] },
  ],
  night: [
    { name: 'under stars', scale: DORIAN, chords: [
      [0, [3, 10, 2, 7]],              // i9
      [5, [9, 0, 7, 2]],               // IV6/9
      [10, [2, 9, 0, 5]],              // bVIImaj9
      [0, [3, 7, 5, 10]],              // i11
    ] },
    { name: 'deep', scale: MINOR, chords: [
      [0, [3, 7, 2, 10]],              // i9
      [8, [0, 7, 10, 3]],              // bVImaj9
      [3, [7, 2, 10, 5]],              // bIIImaj9
      [7, [10, 5, 2, 0]],              // v11
    ] },
    { name: 'sleepwalk', scale: MAJOR, chords: [
      // Major ninths a third apart, each entered through the notes of the last.
      [0, [4, 11, 2, 7]],              // Imaj9
      [9, [4, 0, 7, 11]],              // vi9
      [5, [0, 7, 4, 9]],               // IVmaj9
      [8, [0, 3, 7, 10], [0, 2, 3, 5, 7, 8, 10]],   // bVImaj9
      [3, [7, 10, 2, 5], [0, 2, 3, 5, 7, 8, 10]],   // bIIImaj9
    ] },
    { name: 'far shore', scale: DORIAN, chords: [
      [0, [3, 10, 2, 5]],              // i11
      [3, [7, 2, 10, 0]],              // bIII6/maj7
      [10, [5, 0, 2, 9]],              // bVIImaj9
      [5, [0, 3, 7, 10]],              // IV9sus
    ] },
    { name: 'undertow', scale: MINOR, chords: [
      [0, [7, 2, 3, 10]],              // i9
      [0, [3, 8, 0, 7]],               // bVImaj7 over the tonic pedal
      [0, [10, 2, 5, 7]],              // bVII6 over the pedal
      [8, [0, 3, 7, 10]],              // bVImaj9: the pedal lets go
    ] },
    { name: 'ring light', scale: MINOR, chords: [
      [8, [0, 3, 7, 2]],               // bVImaj7#11
      [10, [2, 5, 0, 7]],              // bVII6/9
      [0, [3, 7, 2, 10]],              // i9
      [0, [7, 2, 5, 0]],               // isus
    ] },
  ],
};

/* What each part of the day asks of the players. `from` is the day phase. */
const SECTIONS = {
  dawn:    { from: 0.945, chord: [21, 27], centre: 66, low: 40, piano: 0.65, bell: 0.70, choir: 0.32, strings: 0.65, ghost: 0.45 },
  day:     { from: 0.120, chord: [20, 27], centre: 66, low: 38, piano: 0.72, bell: 1.00, choir: 0.20, strings: 0.45, ghost: 0.55 },
  eclipse: { from: 0.402, chord: [21, 25], centre: 62, low: 38, piano: 0.00, bell: 0.00, choir: 1.00, strings: 0.65, ghost: 0.0 },
  dusk:    { from: 0.499, chord: [18, 24], centre: 63.5, low: 37, piano: 1.00, bell: 0.48, choir: 0.45, strings: 0.90, ghost: 0.75 },
  night:   { from: 0.575, chord: [24, 32], centre: 60.5, low: 36, piano: 0.52, bell: 0.52, choir: 0.90, strings: 0.58, ghost: 1.0 },
};

/* A small lean in the balance for each hour. Register and density do most of
 * the work of telling them apart; nothing here ever adds brightness. */
const COLOURS = {
  dawn:  { bass: 0.78, strings: 0.95, bell: 0.95, space: 1.08 },
  day:   { bass: 0.96, strings: 1.00, bell: 1.00, space: 1.00 },
  dusk:  { bass: 1.00, strings: 1.05, bell: 0.92, space: 1.00 },
  night: { bass: 1.04, strings: 1.00, bell: 0.92, space: 1.08 },
};
// [phase, colour]: full strength here, blended in between.
const COLOUR_WHEEL = [[0.0, 'dawn'], [0.09, 'dawn'], [0.15, 'day'], [0.47, 'day'], [0.515, 'dusk'], [0.56, 'dusk'], [0.625, 'night'], [0.92, 'night'], [0.975, 'dawn'], [1, 'dawn']];

const DAY_SECONDS = 960;

/* The eclipse is composed, not improvised: four chords, each with its own part
 * in the story, starting at these phases. The sun
 * escapes at .479, and the harmony opens at that moment. */
const ECLIPSE = [0.402, 0.4245, 0.4495, 0.479, 0.499];
/* At night, lanterns rise out of the sea at phase .640 and are gone by .73. The
 * harmony turns to a brighter mode just as the first ones surface, and climbs
 * with them for three chords. */
const LANTERNS = 0.638;
const LANTERN_ROOM = { name: 'lanterns', scale: [0, 2, 4, 6, 7, 9, 11], chords: [
  [0, [4, 11, 2, 7]],              // Imaj9
  [4, [7, 2, 11, 6]],              // iii9
  [0, [4, 9, 2, 6]],               // I6/9#11
] };
// Most of them are in the air by .672 and climb until .705.
const SONG = [0.670, 0.686];
// A great creature drifts away across the sky from here.
const DEPARTURE = 0.80;

const HUSH = 0, STRANGE = 1, AWE = 2, RETURN = 3;
// What the players do once the sun is back, before dusk begins.
const RETURNING = { piano: 0.8, bell: 0.35, choir: 0.45, strings: 0.6, ghost: 0.5 };

/* Melodic cells: [step on the ladder of usable notes, length in beats]. */
const MOTIFS = [
  [[0, 1.5], [2, 1], [1, 3]],
  [[4, 1], [2, 1], [1, 1], [0, 3.5]],
  [[0, 1], [1, 1], [2, 1], [4, 3.2]],
  [[2, 2], [3, 0.75], [2, 0.75], [0, 3]],
  [[0, 0.75], [4, 2.25], [3, 1], [2, 3]],
  [[4, 2.5], [3, 1], [1, 1.5], [2, 3]],
  [[0, 1], [2, 1], [1, 1], [3, 1], [2, 3.5]],
  [[3, 3], [2, 3.5]],
  [[1, 1.5], [0, 0.75], [1, 0.75], [3, 4]],
  [[0, 1], [3, 1.5], [2, 0.75], [4, 1], [1, 1], [0, 3.5]],
  [[2, 1.5], [0, 1], [-2, 3]],
  [[5, 1.5], [3, 0.75], [4, 1], [2, 1], [0, 1], [1, 3.5]],
  [[0, 0.75], [1, 0.75], [4, 2.5], [2, 1], [3, 3]],
  [[3, 1], [0, 2], [2, 1], [1, 1], [4, 3.5]],
  [[4, 2], [5, 1], [1, 3.5]],
];

/* A phrase group: statement, answer, departure, return. */
const FORMS = [
  ['state', 'answer', 'lift', 'close'],
  ['state', 'state', 'close'],
  ['state', 'answer', 'mirror', 'close'],
  ['state', 'close'],
  ['fragment', 'state', 'lift', 'close'],
];

const TAU = Math.PI * 2;
const mod12 = (n) => ((n % 12) + 12) % 12;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, x) => a + (b - a) * x;
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const db = (d) => Math.pow(10, d / 20);

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nearestIndex(list, value) {
  let best = 0;
  for (let i = 1; i < list.length; i++) {
    if (Math.abs(list[i] - value) < Math.abs(list[best] - value)) best = i;
  }
  return best;
}

/* An S-shaped move of an AudioParam, built from short straight pieces. */
function ramp(param, t0, from, t1, to) {
  const n = 8;
  param.setValueAtTime(from, t0);
  for (let i = 1; i <= n; i++) {
    param.linearRampToValueAtTime(lerp(from, to, smooth(i / n)), lerp(t0, t1, i / n));
  }
}

/* A minor second or minor ninth between two pitches: the only intervals this
 * music never holds. */
const rubs = (a, b) => { const d = Math.abs(a - b); return d === 1 || d === 13; };

/*
 * Finds the voicing of `tones` that sounds best after `prev`, by trying every
 * arrangement in the register (one or two thousand).
 */
function voiceChord(prev, tones, bass, centre, voices, rnd, restless) {
  const lo = Math.max(50, bass + 10, Math.round(centre) - 14), hi = Math.min(79, Math.round(centre) + 14);
  const pool = [];
  for (let p = lo; p <= hi; p++) if (tones.includes(mod12(p)) && !rubs(p, bass)) pool.push(p);
  let best = null, bestCost = Infinity;
  const pick = new Array(voices);

  const cost = () => {
    let c = 0, seen = 0, distinct = 0, sum = 0;
    for (let i = 0; i < voices; i++) {
      const p = pick[i], bit = 1 << (p % 12);
      if (!(seen & bit)) { seen |= bit; distinct++; }
      sum += p;
      if (i) {
        const gap = p - pick[i - 1];
        if (gap === 2) c += p < 62 ? 7 : 1.5;
        if (gap < 5 && p < 57) c += 5;           // keep the bottom open
        if (gap > 9) c += (gap - 9) * 1.5;
      }
      if (prev) {
        const move = Math.abs(p - prev[i]);
        c += move * 0.8 + (move > 4 ? (move - 4) * 2 : 0);
        // A new note beside an old one that is only now fading out.
        for (let j = 0; j < voices; j++) {
          if (rubs(p, prev[j]) && !pick.includes(prev[j])) c += i === j ? 0.7 : 2.5;
        }
      }
    }
    for (let i = 0; i < tones.length; i++) if (!(seen & (1 << tones[i]))) c += i < 3 ? 9 : 2;
    c += (voices - distinct) * 1.2;
    // The top voice is heard as a tune, so it should not sit still for long.
    if (restless && pick[voices - 1] === prev[voices - 1]) c += restless;
    c += Math.abs(sum / voices - centre) * 1.1;
    return c + rnd() * 1.5;
  };

  const search = (from, depth) => {
    if (depth === voices) {
      const c = cost();
      if (c < bestCost) { bestCost = c; best = pick.slice(); }
      return;
    }
    outer: for (let i = from; i < pool.length; i++) {
      const p = pool[i];
      if (depth && p - pick[depth - 1] > 12) break;
      for (let j = 0; j < depth; j++) if (rubs(pick[j], p)) continue outer;
      pick[depth] = p;
      search(i + 1, depth + 1);
    }
  };
  search(0, 0);
  return best;
}

/* ======================================================================== *
 * 3. Music
 * ======================================================================== */

/* Bus levels in dB: direct sound, and sends to the big reverb and the echo. */
const MIX = {
  pad:     { dry: -4.0, wet: -5.0 },
  strings: { dry: -4.0, wet: -2.5 },
  choir:   { dry: -5.5, wet: -1.5 },
  glass:   { dry: -5.0, wet: 0.0, echo: -13 },
  bass:    { dry: -1.5, wet: -18.0 },
  piano:   { dry: -2.0, wet: -8.0, echo: -12 },
  ghost:   { dry: -13.0, wet: -2.0, echo: -6 },
  bell:    { dry: -4.0, wet: -3.5, echo: -8 },
  touch:   { dry: -6.0, wet: -5.5, echo: -10 },
  ocean:   { dry: 2.0,  wet: -12.0 },
};
const MASTER_TRIM = 1.0;
const TRACK_TRIM = 0.62;       // commercial masters are far louder than this piece
const REVERB_SECONDS = 7;      // must match the impulse rendered in createSynth
const LOOKAHEAD = 2.5;         // seconds scheduled ahead while visible
const LOOKAHEAD_HIDDEN = 80;   // background timers may fire only once a minute

class Music {
  /*
   * options.seed    fixes the composition, for tests
   * options.worker  false forces main-thread synthesis
   * options.log     true keeps a score in this.log
   */
  constructor(ctx, destination = ctx.destination, options = {}) {
    this.ctx = ctx;
    this.destination = destination;
    this.options = options;
    const seed = options.seed != null ? options.seed : (Math.random() * 0xffffffff) >>> 0;
    this.seed = seed;
    this._rnd = seeded(seed);              // composition
    this._handRnd = seeded(seed ^ 0x5bd1); // touches, so they never disturb the score

    this.onNote = null;
    this.onChange = null;
    this.onError = null;

    this.ready = false;
    this.started = false;
    this.paused = false;
    this.volume = 0.8;
    this.voiceCount = 0;       // live voices, for diagnostics
    this.log = options.log ? [] : null;

    this._bank = {};
    this._active = new Set();  // sounding voices
    this._ringing = [];        // every scheduled pitch {midi, t, end}, to keep new ones clear
    this._notes = [];          // future onNote events, sorted by time
    this._world = { phase: 0.02, night: 0, eclipse: 0, sunset: 0, at: 0, rate: 1 / DAY_SECONDS };
    this._levels = { level: 0, bass: 0, mid: 0, high: 0 };
    this._chordInfo = { root: 2, hue: 2 / 12, changedAt: 0, section: 'dawn' };
    this._breathOffset = 0;
    this._timer = 0;

    this.tracks = [];
    this.current = -1;
    this.mode = 'generative';
    this._deck = null;

    this._tick = this._tick.bind(this);
    this._buildGraph();
  }

  /* ---------------------------------------------------------------- setup */

  _gain(value, ...outputs) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    outputs.forEach((o) => g.connect(o));
    return g;
  }

  _filter(type, f, q = 0.5, gain = 0) {
    const b = this.ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = gain;
    // Everything here moves slowly, so coefficients need updating once per block,
    // not once per sample. This is the difference between idle and busy CPUs.
    if ('automationRate' in b.frequency) b.frequency.automationRate = b.detune.automationRate = 'k-rate';
    return b;
  }

  _panner(pan) {
    if (!this.ctx.createStereoPanner) return this._gain(1);   // very old browsers: centre
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    return p;
  }

  /* Pins a node to two channels. Otherwise a bus falls back to mono whenever its
   * last voice ends, and any delay or filter memory in it jumps audibly. */
  _stereo(node) {
    node.channelCount = 2;
    node.channelCountMode = 'explicit';
    return node;
  }

  /* Voices share fixed panners, a few per bus, instead of owning one each. */
  _place(bus, pan) {
    const slot = Math.round(clamp(pan || 0, -1, 1) * 5);
    if (!slot) return bus.input;
    if (!bus.seats[slot]) {
      const p = bus.seats[slot] = this._stereo(this._panner(slot / 5));
      p.connect(bus.input);
    }
    return bus.seats[slot];
  }

  /* A free-running sine added to `params`. Started once synthesis is done.
   * Reading one cycle from a tiny buffer costs a thirtieth of an oscillator. */
  _lfo(rate, depth, ...params) {
    if (!this._sine) {
      this._sine = this.ctx.createBuffer(1, 8000, 8000);
      const d = this._sine.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.sin(TAU * i / d.length);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this._sine; src.loop = true; src.playbackRate.value = rate;
    const g = this._gain(depth);
    src.connect(g);
    params.forEach((p) => p && g.connect(p));
    this._lfos.push(src);
  }

  _buildGraph() {
    const ctx = this.ctx;
    this._lfos = [];

    // Output: (score + tracks) -> safety limiter -> volume -> destination.
    this._volume = this._gain(this.volume * this.volume, this.destination);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -5; limiter.knee.value = 3; limiter.ratio.value = 20;
    limiter.attack.value = 0.002; limiter.release.value = 0.2;
    // Browsers add make-up gain to compressors: undo it, so quiet passages
    // leave the limiter exactly as they entered.
    limiter.connect(this._gain(db(-2.7), this._volume));
    this._sum = this._gain(1, limiter);

    this._analyser = ctx.createAnalyser();
    this._analyser.fftSize = 2048;
    this._analyser.smoothingTimeConstant = 0.6;
    this._analyser.minDecibels = -95;
    this._analyser.maxDecibels = -15;
    this._sum.connect(this._analyser);
    this._spectrum = new Uint8Array(this._analyser.frequencyBinCount);
    this._lastSpectrum = new Uint8Array(this._analyser.frequencyBinCount);

    // Score bus: subsonic filter, a little air, fader. No glue compression: the
    // slow swells are the point.
    this._scoreFade = this._gain(0, this._sum);
    this._trackBus = this._gain(1, this._sum);
    const rumble = this._filter('highpass', 27, 0.6);
    const air = this._air = this._filter('highshelf', 1900, 0.5, 4.5);
    rumble.connect(air); air.connect(this._scoreFade);
    this._master = this._gain(MASTER_TRIM, rumble);

    // The big space.
    this._reverbIn = this._stereo(this._filter('highpass', 130, 0.4));
    const mud = this._filter('peaking', 300, 0.7, -3);
    mud.connect(this._master);
    // The impulse is played by two convolvers, early half and late half, because
    // a browser needs a noticeable pause to load all seven seconds at once.
    this._convolvers = [0, REVERB_SECONDS / 2].map((after) => {
      const c = ctx.createConvolver();
      c.normalize = false;
      c.connect(mud);
      if (after) {
        const late = this._stereo(ctx.createDelay(after + 1));
        late.delayTime.value = after;
        this._reverbIn.connect(late); late.connect(c);
      } else this._reverbIn.connect(c);
      return c;
    });

    // Two-head tape echo. The heads wander, so each repeat comes back slightly
    // bent, and the repeats float across the stereo field instead of bouncing.
    const a = this._stereo(ctx.createDelay(3)), b = this._stereo(ctx.createDelay(3));
    a.delayTime.value = 0.683; b.delayTime.value = 0.937;
    const dull = this._stereo(this._filter('lowpass', 1800, 0.4)), thin = this._stereo(this._filter('highpass', 260, 0.4));
    this._echoIn = this._gain(1, a);
    a.connect(dull); dull.connect(thin); thin.connect(b);
    b.connect(this._gain(0.44, a));
    const echoOut = this._gain(1, this._master), echoWet = this._gain(0.6, this._reverbIn);
    const pa = this._panner(-0.15), pb = this._panner(0.15);
    thin.connect(pa); b.connect(pb);
    for (const p of [pa, pb]) { p.connect(echoOut); p.connect(echoWet); }
    this._lfo(0.043, 0.65, pa.pan);
    this._lfo(0.043, -0.65, pb.pan);
    this._lfo(0.13, 0.0016, a.delayTime);
    this._lfo(0.17, 0.0014, b.delayTime);

    // Instrument buses.
    this._bus = {};
    for (const name of Object.keys(MIX)) {
      const m = MIX[name];
      const input = this._stereo(ctx.createGain()), level = ctx.createGain();   // level follows the world
      input.connect(level);
      level.connect(this._gain(db(m.dry), this._master));
      const send = this._gain(db(m.wet), this._reverbIn);
      level.connect(send);
      if (m.echo != null) level.connect(this._gain(db(m.echo), this._echoIn));
      this._bus[name] = { input, level: level.gain, send: send.gain, wet: db(m.wet), seats: {} };
    }

    // The breath: one slow signal that opens the filters and lifts the swells.
    this._breathNode = ctx.createConstantSource ? ctx.createConstantSource() : null;
    if (this._breathNode) this._breathNode.offset.value = 0;
    const breathe = (param, depth) => { if (this._breathNode && param) this._breathNode.connect(this._gain(depth, param)); };

    // Tone shaping that opens and closes with the light.
    this._padTone = this._filter('lowpass', 1500, 0.3);
    this._choirTone = this._filter('lowpass', 3200, 0.3);
    this._insert('pad', this._phaser(0.031), this._padTone, this._filter('highpass', 105, 0.4));
    this._insert('choir', this._choirTone, this._filter('highpass', 160, 0.4));
    this._insert('strings', this._filter('highpass', 130, 0.4), this._filter('peaking', 330, 0.8, -2));
    this._insert('piano', this._filter('peaking', 300, 0.8, -2));
    breathe(this._padTone.detune, 900);        // cents, centred by the -0.5 offset below
    breathe(this._choirTone.detune, 500);
    breathe(this._bus.pad.level, 0.30);
    breathe(this._bus.strings.level, 0.30);
    breathe(this._bus.choir.level, 0.30);
    breathe(this._bus.bass.level, 0.12);

    // Gentle movement in space.
    for (const [name, rate, width] of [['choir', 0.027, 0.3], ['glass', 0.037, 0.55], ['ghost', 0.033, 0.7], ['strings', 0.021, 0.25]]) {
      const p = this._panner(0);
      this._lfo(rate, width, p.pan);
      this._insert(name, p);
    }

    // Tape drift: slowly varying delays bend the pitch by about three cents.
    this._drift('pad', [[0.071, 2.6], [0.19, 1.0]]);
    this._drift('strings', [[0.083, 2.4], [0.23, 0.9]]);
    this._drift('piano', [[0.11, 1.8], [0.47, 0.35]]);
    this._drift('ghost', [[0.09, 5], [0.31, 2]]);
  }

  /* Puts nodes in series at the head of a bus. A node may be {input, output}. */
  _insert(name, ...nodes) {
    const bus = this._bus[name];
    for (const node of nodes.reverse()) {
      this._stereo(node.input || node);
      (node.output || node).connect(bus.input);
      bus.input = node.input || node;
    }
  }

  _drift(name, waves) {
    const delay = this.ctx.createDelay(0.1);
    delay.delayTime.value = 0.03;
    for (const [rate, cents] of waves) {
      // Peak detune = depth * 2*pi*rate.
      this._lfo(rate, (Math.pow(2, cents / 1200) - 1) / (TAU * rate), delay.delayTime);
    }
    this._insert(name, delay);
  }

  /* A very slow phaser. The two ears sweep in opposite directions, so the
   * colour seems to turn in space. One cycle takes half a minute. */
  _phaser(rate) {
    const ctx = this.ctx;
    const input = this._gain(1), output = this._gain(0.8);
    input.connect(this._gain(0.68, output));
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    input.connect(split);
    for (const side of [0, 1]) {
      let node = split, from = side;
      const stages = [420, 720, 1250, 2200].map((f) => this._filter('allpass', f, 0.55));
      for (const ap of stages) { node.connect(ap, from); node = ap; from = 0; }
      this._lfo(rate * (side ? 1.13 : 1), side ? -1100 : 1100, ...stages.map((ap) => ap.detune));
      node.connect(merge, 0, side);
    }
    const wet = this._gain(0.5, output);
    merge.connect(wet);
    this._phaserDepth = wet.gain;
    return { input, output };
  }

  /* ----------------------------------------------------------- synthesis */

  /*
   * Synthesises every buffer. onProgress receives 0..1.
   * Uses a few Workers, and falls back to time-sliced main-thread work if they
   * are unavailable or blocked.
   */
  prepare(onProgress) {
    if (!this._preparing) this._preparing = this._prepare(onProgress);
    return this._preparing;
  }

  async _prepare(onProgress) {
    // Very high sample rates gain nothing here: synthesise at 44.1 or 48 kHz.
    let sr = this.ctx.sampleRate;
    while (sr > 50000) sr /= 2;
    const synth = createSynth();
    const jobs = synth.jobs(this.options.soundSeed || 20260, sr);
    let done = 0;
    const store = (job, channels) => {
      this._store(job, channels, sr);
      done++;
      if (onProgress) onProgress(done / jobs.length);
    };
    if (this.options.worker !== false) {
      try { await this._renderInWorkers(jobs, sr, store); } catch (e) { /* the loop below takes over */ }
    }
    const rest = () => new Promise((r) => setTimeout(r, 0));
    // Whatever the Workers did not deliver.
    for (const job of jobs) {
      if (job.stored) continue;
      const it = synth.render(job, sr);
      let step, sliceEnd = performance.now() + 5;
      while (!(step = it.next()).done) {
        if (performance.now() > sliceEnd) { await rest(); sliceEnd = performance.now() + 5; }
      }
      await rest();
      store(job, step.value);
      await rest();
    }
    await this._impulse;
    for (const lfo of this._lfos) lfo.start();
    this.ready = true;
  }

  /* Resolves when every job is stored, or when the Workers have failed. */
  _renderInWorkers(jobs, sr, store) {
    return new Promise((resolve, reject) => {
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return resolve();
      const source = '(' + workerMain + ')(' + createSynth + ');';
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const cores = (global.navigator && navigator.hardwareConcurrency) || 4;
      const pool = [];
      let next = 0, left = jobs.length, over = false, watchdog = 0;
      const finish = () => {
        if (over) return;
        over = true;
        clearTimeout(watchdog);
        pool.forEach((w) => w.terminate());
        URL.revokeObjectURL(url);
        resolve();
      };
      const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(finish, 6000); };
      const feed = (w) => {
        if (next < jobs.length) { w.postMessage({ id: next, job: jobs[next], sr }); next++; }
      };
      // Buffers are copied one per task, so arrivals never pile into one long frame.
      const inbox = [];
      const unload = () => {
        if (over || !inbox.length) return;
        const { id, channels } = inbox.shift();
        store(jobs[id], channels);
        if (--left === 0) finish(); else if (inbox.length) setTimeout(unload, 0);
      };
      try {
        for (let i = 0; i < clamp(cores - 1, 1, 3); i++) {
          const w = new Worker(url);
          w.onmessage = (e) => {
            if (over) return;
            alive();
            feed(w);
            if (inbox.push(e.data) === 1) setTimeout(unload, 0);
          };
          w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); finish(); };
          pool.push(w);
          feed(w);
        }
        alive();
      } catch (err) { URL.revokeObjectURL(url); reject(err); }
    });
  }

  _store(job, channels, sr) {
    job.stored = true;
    if (job.kind === 'reverb' && sr !== this.ctx.sampleRate) {
      // A convolver needs the context's own rate. The tail is dark enough for
      // plain linear interpolation.
      const k = Math.round(this.ctx.sampleRate / sr);
      channels = channels.map((c) => {
        const out = new Float32Array(c.length * k);
        for (let i = 0; i < out.length; i++) {
          const x = i / k, j = Math.floor(x);
          out[i] = lerp(c[j], c[Math.min(j + 1, c.length - 1)], x - j) / k;
        }
        return out;
      });
      sr = this.ctx.sampleRate;
    }
    const make = (list) => {
      const buffer = this.ctx.createBuffer(list.length, list[0].length, sr);
      list.forEach((c, i) => buffer.getChannelData(i).set(c));
      return buffer;
    };
    if (job.kind === 'reverb') {
      // Assigning an impulse makes the browser transform it on the spot, so each
      // half gets a task of its own.
      const half = channels[0].length >> 1;
      this._impulse = (async () => {
        for (let i = 0; i < 2; i++) {
          const buffer = make(channels.map((c) => c.subarray(i * half, (i + 1) * half)));
          await new Promise((r) => setTimeout(r, 0));
          this._convolvers[i].buffer = buffer;
          await new Promise((r) => setTimeout(r, 0));
        }
      })();
      return;
    }
    if (job.kind === 'noise') { this._noise = make(channels); return; }
    const put = (key, list) => (this._bank[key] = this._bank[key] || []).push({ midi: job.midi, buffer: make(list) });
    put(job.key, channels.slice(0, 2));
    if (channels.length > 2) put('ghost', channels.slice(2));
  }

  /* ----------------------------------------------------------- transport */

  /* Begins the piece. `at` is only needed when rendering offline. */
  start(at) {
    if (this.started) return this.resume();
    if (!this.ready) return this.prepare().then(() => this.start(at));
    const live = typeof document !== 'undefined' && !this._isOffline();
    // Carry the breath over from the wall clock without a jump.
    if (live) this._breathOffset = performance.now() / 1000 - this.ctx.currentTime;
    this.started = true;
    const t = (at != null ? at : this.ctx.currentTime) + 0.15;
    this._t0 = t;
    this._scoreFade.gain.setValueAtTime(0, t);
    if (this.mode === 'generative') ramp(this._scoreFade.gain, t, 0, t + 4, 1);
    if (this._breathNode) this._breathNode.start(t);
    this._startOcean(t);
    this._resync(t, true);
    this._applyWorld(t, 0.01);
    this.scheduleUntil(t + LOOKAHEAD);
    if (live) {
      this._timer = setInterval(this._tick, 250);
      document.addEventListener('visibilitychange', this._tick);
    }
    return Promise.resolve();
  }

  /* Fades to silence. Resolves when it is safe to suspend the context. */
  pause(seconds = 0.8) {
    this.paused = true;
    this._fade(this._volume.gain, 0, seconds);
    const token = this._pauseToken = {};
    return new Promise((resolve) => setTimeout(() => {
      if (this._pauseToken === token && this._deck) this._deck.el.pause();
      resolve();
    }, seconds * 1000 + 60));
  }

  /* Call after ctx.resume(). Resolves when the fade has finished. */
  resume(seconds = 1.5) {
    this.paused = false;
    this._pauseToken = null;
    this._fade(this._volume.gain, this.volume * this.volume, seconds);
    if (this._deck) this._play(this._deck);
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  /* 0..1, on a squared curve so the slider feels even to the ear. */
  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.paused) return;
    const p = this._volume.gain, now = this.ctx.currentTime;
    this._hold(p, now);
    p.setTargetAtTime(this.volume * this.volume, now, 0.07);
  }

  /* Stops everything for good and releases the graph. */
  dispose() {
    clearInterval(this._timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._tick);
    this._dropDeck(this._deck, 0);
    this._deck = null;
    this._volume.disconnect();
  }

  _isOffline() {
    return typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext;
  }

  _hold(param, t) {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
    else { const v = param.value; param.cancelScheduledValues(t); param.setValueAtTime(v, t); }
  }

  /* An exponential glide that arrives, audibly, after `seconds`. */
  _fade(param, to, seconds) {
    const t = this.ctx.currentTime;
    this._hold(param, t);
    param.setTargetAtTime(to, t, Math.max(0.01, seconds / 5));
  }

  _tick() {
    if (this.mode !== 'generative') return;
    const hidden = document.visibilityState === 'hidden';
    this.scheduleUntil(this.ctx.currentTime + (hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD));
  }

  /* ----------------------------------------------------- breath and chord */

  /* What the listener is hearing now, allowing for output latency. */
  _heard() {
    return this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
  }

  /* The breath cycle, 11 to 14 seconds long and never quite regular. */
  _breathPhase(t) {
    const x = t + this._breathOffset;
    return x / 12.4 + 0.27 * Math.sin(x / 163 * TAU);
  }

  /* The time near t at which the breath clock reads `phase`. */
  _breathWhen(t, phase) {
    let x = t;
    for (let i = 0; i < 6; i++) x += (phase - this._breathPhase(x)) * 12.4;
    return x;
  }

  _breathAt(t) {
    return 0.5 - 0.5 * Math.cos(TAU * this._breathPhase(t));
  }

  /* 0 empty .. 1 full. Pads, strings, choir and surf all follow it. */
  get breath() {
    return this._breathAt(this.started ? this._heard() : performance.now() / 1000 - this._breathOffset);
  }

  /*
   * The harmony being heard: {root 0..11, hue 0..1, changedAt, section}.
   * Hue walks the circle of fifths, so related chords get neighbouring colours.
   */
  get chord() {
    if (this.mode === 'generative' && this._chords) {
      const t = this._heard();
      let c = this._chords[0];
      for (const x of this._chords) if (x.t0 <= t) c = x;
      const root = mod12(c.bass);
      this._setChord(root, c.t0, c.section);
    }
    return this._chordInfo;
  }

  _setChord(root, at, section) {
    const info = this._chordInfo;
    info.root = root;
    info.hue = (root * 7 % 12) / 12;
    info.changedAt = at;
    info.section = section;
  }

  /* ------------------------------------------------------------ the world */

  /* `at` is only needed when rendering offline ahead of time. */
  setWorld(w, at) {
    const now = at != null ? at : this.ctx.currentTime;
    const old = this._world;
    const next = {
      phase: w.phase != null ? ((w.phase % 1) + 1) % 1 : old.phase,
      night: clamp(w.night || 0, 0, 1),
      eclipse: clamp(w.eclipse || 0, 0, 1),
      sunset: clamp(w.sunset || 0, 0, 1),
      whole: clamp(w.whole || 0, 0, 1),       // optional: the ring made whole
      at: now, rate: old.rate, seen: true,
    };
    // Learn how fast the day is passing, so chords can land on its landmarks.
    if (old.seen && now > old.at) {
      let d = next.phase - old.phase;
      if (d < -0.5) d += 1;
      const v = d / (now - old.at) * DAY_SECONDS;   // 1 is the natural pace; a struggling machine runs a little below it
      if (Math.abs(d) < 0.02 && v >= 0 && v < 2.5) next.rate = lerp(old.rate, v / DAY_SECONDS, 0.1);
      else this._replan = true;      // the listener moved the sun
    }
    this._world = next;
    if (!this.started) return;

    // Third contact: the first sliver of sun after totality.
    if (next.eclipse > 0.95) this._total = true;
    if (this._total && next.eclipse < 0.85) { this._total = false; this._firstLightAt = now + 0.2; }

    this._joinHalves(now, next.whole);
    if (now - (this._worldApplied || -9) > 0.9) this._applyWorld(now, 2.5);
  }

  _phaseAt(t) {
    const w = this._world;
    const p = w.phase + w.rate * (t - w.at);
    return p - Math.floor(p);
  }

  _sectionAt(phase) {
    if (phase < SECTIONS.day.from || phase >= SECTIONS.dawn.from) return 'dawn';
    if (phase < SECTIONS.eclipse.from) return 'day';
    if (phase < SECTIONS.dusk.from) return 'eclipse';
    if (phase < SECTIONS.night.from) return 'dusk';
    return 'night';
  }

  /* The blend of hours at a given phase. */
  _colour(phase) {
    let i = 1;
    while (i < COLOUR_WHEEL.length - 1 && phase > COLOUR_WHEEL[i][0]) i++;
    const [p0, a] = COLOUR_WHEEL[i - 1], [p1, b] = COLOUR_WHEEL[i];
    const x = smooth((phase - p0) / (p1 - p0)), mix = {};
    for (const key in COLOURS[a]) mix[key] = lerp(COLOURS[a][key], COLOURS[b][key], x);
    return mix;
  }

  /* Continuous response to the light: tone, space and balance. */
  _applyWorld(t, glide) {
    this._worldApplied = t;
    const { night, eclipse, sunset } = this._world;
    const hush = smooth(eclipse);
    // Totality is told through colour. A veil falls over everything as the sun
    // goes, holds through the strange part, and lifts slowly from the middle on,
    // so the light comes back as brightness before it comes back as loudness.
    const through = (this._phaseAt(t) - ECLIPSE[HUSH]) / (ECLIPSE[RETURN] - ECLIPSE[HUSH]);
    const lift = through > -0.25 && through < 1.2 ? smooth((through - 0.58) / 0.47) : 0.5;
    const veil = hush * (1 - lift);
    const light = (1 - 0.8 * night) * (1 - 0.75 * hush);
    const set = (param, v) => param.setTargetAtTime(v, t, glide);
    const B = this._bus, c = this._colour(this._phaseAt(t));
    set(this._padTone.frequency, (1050 + 2100 * light + 450 * sunset) * (1 - 0.5 * veil));
    set(this._air.gain, 4.5 - 13 * veil);
    set(this._phaserDepth, 0.5 + 0.2 * veil);
    set(this._choirTone.frequency, (2000 + 1200 * light + 2400 * (hush - veil)) * (1 - 0.5 * veil));
    set(B.pad.level, 1 - 0.22 * hush);
    set(B.strings.level, (0.85 + 0.25 * sunset - 0.1 * hush) * c.strings);
    set(B.choir.level, 0.75 + 0.15 * night + 0.15 * veil + 0.45 * (hush - veil));
    set(B.bass.level, (0.9 + 0.2 * hush) * c.bass);
    set(B.bell.level, (1 - 0.3 * night - 0.35 * hush) * c.bell);
    set(B.piano.level, 1 - 0.12 * night);
    set(B.pad.send, B.pad.wet * (1 + 0.25 * night + 0.35 * hush) * c.space);
    set(B.piano.send, B.piano.wet * (1 + 0.4 * night) * c.space);
    // The sea itself holds its breath during the eclipse.
    set(B.ocean.level, (1 - 0.3 * night) * (1 - 0.7 * hush));
    set(this._wind.gain, 0.05 + 0.05 * night + 0.07 * hush);
  }

  /*
   * The broken ring. While it mends, two very quiet glass tones wait at opposite
   * sides, a few notes apart. When it is whole they meet on one note in the
   * middle, and stay until the reflection breaks again.
   */
  _joinHalves(t, whole) {
    const h = this._halves;
    if (!h) {
      if (whole < 0.04 || whole > 0.5 || this.mode !== 'generative') return;
      const list = this._pitches(t + 4, 74, 88, true, 30);
      const pairs = [];
      for (const a of list) for (const b of list) if (b - a >= 3 && b - a <= 7) pairs.push([a, b]);
      if (!pairs.length) return;
      const [a, b] = pairs[Math.floor(this._handRnd() * pairs.length)];
      this._halves = { joined: false, a, b, voices: [this._tone(a, t, 9, 0.042, -0.8, 60), this._tone(b, t + 2, 9, 0.042, 0.8, 60)] };
    } else if (!h.joined && whole > 0.93) {
      h.joined = true;
      const list = this._pitches(t + 2, h.a - 1, h.b + 1, true, 22);
      const between = list.filter((p) => p > h.a && p < h.b);
      const midi = between.length ? between[between.length >> 1] : list.includes(h.a) ? h.a : list[0];
      h.voices.forEach((v) => this._let(v, t, 6));
      if (midi) h.voices = [this._tone(midi, t, 5, 0.06, 0, 50), this._tone(midi - 12, t + 1, 6, 0.035, 0, 50)];
      if (this.log) this.log.push({ t, kind: 'whole', from: [h.a, h.b], midi });
    } else if (whole < (h.joined ? 0.5 : 0.02)) {
      h.voices.forEach((v) => this._let(v, t, 6));
      this._halves = null;
    }
  }

  /* A glass tone with no fixed end; it lets go by itself after `longest`. */
  _tone(midi, t, attack, level, pan, longest) {
    if (this._pitches(t + attack / 2, midi, midi, true, 12).length === 0) return null;
    const gain = this._gain(0);
    const src = this._voice('glass', midi, t, [gain], this._place(this._bus.glass, pan), this._handRnd(), gain.gain);
    ramp(gain.gain, t, 0, t + attack, level);
    gain.gain.setTargetAtTime(0, t + longest, 2.5);
    src.stop(t + longest + 16);
    this._ring(midi, t, t + longest);
    return { src, gain: gain.gain, midi };
  }

  _let(voice, t, seconds) {
    if (!voice) return;
    this._hold(voice.gain, t);
    voice.gain.setTargetAtTime(0, t, seconds / 4);
    voice.src.stop(t + seconds * 2);
    this._ringing = this._ringing.filter((n) => n.midi !== voice.midi || n.end < t + 20);
  }

  /* 0..1, the long arc of the piece: two slow waves that never line up. */
  _tide(t) {
    const x = t - this._t0;
    return 0.5 + 0.3 * Math.sin(x / 311 * TAU + 0.4) + 0.2 * Math.sin(x / 187 * TAU + 1.9);
  }

  /* -------------------------------------------------------- the scheduler */

  /* Composes and schedules everything that begins before context time t. */
  scheduleUntil(t) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    // After a long sleep, pick the thread up again instead of replaying it.
    if (this._layers.harmony.next < now - 3) { this._silence(); this._resync(now + 0.1, false); }
    if (this._replan) {
      // Forget chords that nobody has begun to play.
      this._replan = false;
      let keep = this._chords.findIndex((c) => c.t0 >= this._layers.harmony.next - 0.001);
      while (keep >= 0 && keep < this._chords.length && this._chords[keep].held.length) keep++;
      if (keep > 0) this._chords.length = keep;
    }
    for (let guard = 0; guard < 5000; guard++) {
      let first = null;
      for (const key in this._layers) {
        const l = this._layers[key];
        if (l.next < t && (!first || l.next < first.next)) first = l;
      }
      if (!first) break;
      const at = first.next;
      first.run.call(this, Math.max(at, now + 0.02));
      if (!(first.next > at)) first.next = at + 1;     // a layer must always advance
    }
    if (this._firstLightAt) {
      const at = Math.max(this._firstLightAt, now + 0.1);
      this._firstLightAt = 0;
      this._firstLight(at);
    }
  }

  /* (Re)starts all layers from time t. */
  _resync(t, opening) {
    const r = this._rnd;
    this._chords = [];
    this._halves = null;
    this._melody = { form: [], theme: null, anchor: 72 };
    this._memory = this._memory || [];
    this._planUntil(t + 1, t);
    this._loops = this._makeLoops(t + (opening ? 6 : 3));
    this._layers = {
      breath:  { next: t, run: this._runBreath },
      harmony: { next: t, run: this._runHarmony },
      melody:  { next: t + (opening ? 5 : 6) + r() * 2, run: this._runMelody },
      loops:   { next: t + 2, run: this._runLoops },
      strings: { next: t + 24 + r() * 8, run: this._runStrings },
      song:    { next: t + 1, sung: 0, run: this._runSong },
      ghost:   { next: t + (opening ? 60 : 30) + r() * 20, run: this._runGhost },
      aurora:  { next: t + 16, run: this._runAurora },
      surf:    { next: t + 0.5, run: this._runSurf },
      wind:    { next: t + 1, run: this._runWind },
    };
  }

  /* Lets go of every sounding voice, for when the timeline has moved on. */
  _silence() {
    const now = this.ctx.currentTime;
    for (const v of this._active) {
      if (!v.fade) continue;
      this._hold(v.fade, now);
      v.fade.setTargetAtTime(0, now, 0.6);
      v.src.stop(now + 4);
    }
  }

  _runBreath(t) {
    // Centred on zero: the world sets the middle, the breath moves around it.
    const step = 0.5;
    if (this._breathNode) {
      this._breathNode.offset.setValueAtTime(this._breathAt(t) - 0.5, t);
      this._breathNode.offset.linearRampToValueAtTime(this._breathAt(t + step) - 0.5, t + step);
    }
    this._layers.breath.next = t + step;
  }

  /* -------------------------------------------------------------- harmony */

  /* Draws from a shuffled bag: everything is heard once before anything returns,
   * and never twice in a row. */
  _draw(name, items) {
    const bags = this._bags || (this._bags = {}), r = this._rnd;
    const bag = bags[name] || (bags[name] = { left: [], last: null });
    if (!bag.left.length) {
      bag.left = items.slice();
      for (let i = bag.left.length - 1; i > 0; i--) {
        const k = Math.floor(r() * (i + 1));
        [bag.left[i], bag.left[k]] = [bag.left[k], bag.left[i]];
      }
      if (items.length > 1 && bag.left[bag.left.length - 1] === bag.last) bag.left.unshift(bag.left.pop());
    }
    return (bag.last = bag.left.pop());
  }

  /* The path through a room's chords. The first pass is as written. Later
   * passes wander: they start elsewhere, turn back, trade two chords or skip one. */
  _path(count, pass) {
    const r = this._rnd, p = Array.from({ length: count }, (_, i) => i);
    if (!pass) return p;
    const way = r();
    if (way < 0.3) { const k = 1 + Math.floor(r() * (count - 1)); return p.slice(k).concat(p.slice(0, k)); }
    if (way < 0.5) return p.reverse();
    if (way < 0.75) { const k = 1 + Math.floor(r() * (count - 2)); [p[k], p[k + 1]] = [p[k + 1], p[k]]; return p; }
    p.splice(1 + Math.floor(r() * (count - 1)), 1);
    return p;
  }

  /* What the hour asks of the players during `chord`. */
  _asks(chord) {
    return chord.section === 'eclipse' && chord.index === RETURN ? RETURNING : SECTIONS[chord.section];
  }

  /* True if a clearing falls anywhere between the two times. */
  _inClearing(from, to = from) {
    this._planUntil(to + 0.01);
    return this._chords.some((c) => c.thin && from < c.t0 + c.clear && to > c.t0 - 1);
  }

  /* The chord sounding at time t. */
  _chordAt(t) {
    this._planUntil(t + 0.01);
    const c = this._chords;
    for (let i = c.length - 1; i > 0; i--) if (t >= c[i].t0) return c[i];
    return c[0];
  }

  _chordAfter(chord) {
    this._planUntil(chord.t1 + 0.01);
    return this._chords[this._chords.indexOf(chord) + 1];
  }

  _planUntil(t, from) {
    const c = this._chords;
    if (!c.length) c.push(this._planChord(from, null));
    while (c[c.length - 1].t1 < t) c.push(this._planChord(c[c.length - 1].t1, c[c.length - 1]));
    while (c.length > 10) c.shift();
  }

  _planChord(t0, prev) {
    const r = this._rnd;
    const phase = this._phaseAt(t0 + 1), section = this._sectionAt(phase), S = SECTIONS[section];

    // Stay in this room, or move to another.
    let room, tonic, index, path, step = 0, passes = 0;
    const eclipse = section === 'eclipse', still = this._world.rate < 1e-5;
    const stay = prev && prev.section === section && (eclipse ||
      !(prev.step + 1 >= prev.path.length && prev.passes >= 1));
    // One visit a night; planning the same moment again counts as the same visit.
    const since0 = this._litAt == null ? Infinity : Math.abs(t0 - this._litAt);
    const lanterns = section === 'night' && phase >= LANTERNS - 0.002 && phase < LANTERNS + 0.022 &&
      !(prev && prev.room === LANTERN_ROOM) && (since0 < 8 || since0 > 200);
    if (lanterns) {
      this._litAt = t0;
      room = LANTERN_ROOM; tonic = this._chooseTonic(room, prev);
      path = [0, 1, 2]; passes = 1; index = 0;
    } else if (stay) {
      room = prev.room; tonic = prev.tonic; passes = prev.passes; path = prev.path;
      step = prev.step + 1;
      if (step >= path.length) {
        step = 0; passes++;
        path = this._path(room.chords.length, passes);
        // Do not open with the chord that is still sounding.
        if (path[0] === prev.index) path.push(path.shift());
      }
      index = path[step];
    } else {
      room = this._draw(section, ROOMS[section]);
      path = this._path(room.chords.length, 0);
      index = 0;
      tonic = this._chooseTonic(room, prev);
    }

    if (eclipse) {
      // The phase decides which chord this is. If the sun is standing still, the
      // two middle chords turn around each other.
      index = 0;
      while (index < RETURN && phase >= ECLIPSE[index + 1] - 0.002) index++;
      if (still) index = prev && prev.section === 'eclipse' && prev.index === AWE ? STRANGE : AWE;
    }
    const [bassStep, steps, chordScale] = room.chords[index];
    const tones = steps.map((s) => mod12(tonic + s));
    const scale = (chordScale || room.scale).map((s) => mod12(tonic + s));

    // On a return visit the same chord may stand on another of its notes, as long
    // as nothing above sits a semitone over it.
    let root = mod12(tonic + bassStep);
    const lit = room === LANTERN_ROOM;
    if (passes && !eclipse && !lit && r() < 0.35) {
      const all = tones.concat(root);
      const feet = tones.slice(0, 3).filter((pc) => pc !== root && !all.includes(mod12(pc + 1)) && !(prev && pc === mod12(prev.bass)));
      if (feet.length) root = feet[Math.floor(r() * feet.length)];
    }
    // Bass: the octave nearest to the previous one and to the hour's own depth.
    let bass = 0, bestBass = Infinity;
    for (let p = 31; p <= 44; p++) {
      if (mod12(p) !== root) continue;
      const c = (prev ? Math.abs(p - prev.bass) : 0) + Math.abs(p - S.low) * 0.5;
      if (c < bestBass) { bestBass = c; bass = p; }
    }

    // Length, stretched or shortened to land on the next change of light.
    let length = lerp(S.chord[0], S.chord[1], r());
    const rate = this._world.rate;
    if (eclipse && !still) length = Math.max(9, (ECLIPSE[index + 1] - phase) / rate + 1);
    else if (rate > 1e-5) {
      let toMark = Infinity;
      for (const mark of [...Object.values(SECTIONS).map((s) => s.from), LANTERNS]) {
        const d = mark - phase;
        toMark = Math.min(toMark, (d > 1e-4 ? d : d + 1) / rate + 1);
      }
      if (toMark < length * 1.5) length = Math.max(toMark, 13);
      else if (toMark < length * 2.1) length = toMark / 2;
    }

    const arch = lit ? 1 + step * 1.5 : 2.5 * Math.sin((passes * room.chords.length + step) / (room.chords.length * 2) * Math.PI);
    const v = voiceChord(prev ? prev.v : this._lastVoicing, tones, bass, S.centre + arch + (eclipse && index === RETURN ? 5 : 0), 5, r, prev ? prev.stuck * 2.5 : 0);
    const stuck = prev && prev.v[4] === v[4] ? prev.stuck + 1 : 0;
    this._lastVoicing = v;
    // Now and then almost everything stops for one chord.
    const since = prev ? (prev.thin ? 0 : prev.since + 1) : 0;
    const thin = !!prev && since > 3 && step > 0 && !eclipse && !lit && r() < 0.21;
    const clear = lerp(10, 18, r());       // seconds it lasts
    return { t0, t1: t0 + length, section, room, tonic, index, path, step, passes, bass, tones, scale, v, stuck, thin, clear, since, held: [], isNew: !stay || lanterns };
  }

  /* A new key that shares as many notes as possible with where we are. */
  _chooseTonic(room, prev) {
    const r = this._rnd;
    if (!prev) return [2, 9, 4, 7][Math.floor(r() * 4)];
    const [bassStep, steps] = room.chords[0];
    this._keys = (this._keys || []).slice(-3);
    let best = 0, bestScore = -Infinity;
    for (let k = 0; k < 12; k++) {
      let score = r() * 1.6;
      for (const s of steps) {
        const pc = mod12(k + s);
        if (prev.tones.includes(pc)) score += 2;
        else if (prev.tones.includes(mod12(pc + 1)) || prev.tones.includes(mod12(pc - 1))) score -= 0.4;
      }
      // Root movement by fifth, third or step; never a tritone, rarely none.
      const up = mod12(k + bassStep - prev.bass);
      score += [-1, -1.5, 0.8, 1.4, 1.2, 1.6, -3][Math.min(up, 12 - up)];
      if (this._keys.includes(k)) score -= 1.8;
      if (score > bestScore) { bestScore = score; best = k; }
    }
    this._keys.push(best);
    return best;
  }

  /*
   * One chord. Each voice moves on its own time, and a voice whose note is
   * shared with the next chord simply keeps singing through the change.
   */
  _runHarmony(t) {
    const r = this._rnd;
    const chord = this._chordAt(t + 0.03);
    const next = this._chordAfter(chord);
    const after = this._chordAfter(next);
    const S = this._asks(chord);
    this._layers.harmony.next = chord.t1;
    if (this.log) {
      this.log.push({ t, kind: 'chord', section: chord.section, room: chord.room.name, tonic: chord.tonic,
        index: chord.index, bass: chord.bass, v: chord.v.slice(), len: chord.t1 - chord.t0, thin: chord.thin });
    }

    const tide = this._tide(t);
    // First contact: everything draws back before totality opens.
    const role = chord.section === 'eclipse' ? chord.index : -1;
    const shy = role === HUSH ? 0.5 : role === STRANGE ? 0.72 : role === AWE ? 0.8 : role === RETURN ? 1.15 : 1;
    const opening = role === RETURN;       // the sun escapes: everyone arrives together
    // In a clearing one voice is left standing.
    const alone = (c, i) => c.thin && i !== 1 + Math.floor(c.clear) % 4;
    chord.v.forEach((midi, i) => {
      if (chord.held[i] || alone(chord, i)) return;
      let end = chord.t1;
      if (next.v[i] === midi && !alone(next, i) && !(next.section === 'eclipse' && next.index === RETURN)) {
        next.held[i] = true;
        end = next.t1;
        if (after.v[i] === midi && !alone(after, i) && r() < 0.4) { after.held[i] = true; end = after.t1; }
      }
      const start = t + (chord.t0 === this._t0 ? i * 0.9 : opening ? r() * 0.5 : r() * 2.6), stop = end + r() * 1.5;
      const pan = [-0.25, 0.35, -0.5, 0.55, 0.05][i];
      const level = [0.8, 0.85, 0.85, 0.9, 1][i] * lerp(0.85, 1.1, r()) * lerp(0.72, 1.12, tide) * shy;
      this._sustain('pad', 'pad', midi, start, stop, { attack: opening ? 3 : 5 + r() * 2.5, release: 7, level: 0.30 * level, pan, breathe: true, exhale: opening });
      if (i >= 1 && (shy === 1 || role === AWE) && !chord.thin && r() < S.strings * 0.45) {
        this._sustain('strings', 'strings', midi, start + 3 + r() * 8, stop - 1, { attack: 7, release: 6, level: 0.10 * level, pan: -pan, bright: 1300 + 1200 * r() });
      }
    });

    if (!chord.thin) {
      this._sustain('bass', 'bass', chord.bass, t + (opening ? 0 : 0.4 + r() * 0.6), chord.t1 - 0.4, { attack: opening ? 2.4 : 3.2, release: 4.5, level: 0.42 * shy, pan: 0 });
      this._note(t + 1.4, { midi: chord.bass, vel: 0.5, pan: 0, kind: 'bass' });
    }

    if (chord.thin) this._emerge(t + chord.clear - 1, chord);
    else { this._runChoir(t, chord); if (!opening) this._runLeftHand(t, chord); }

    if (chord.room === LANTERN_ROOM && chord.step === 0) this._lanternLights(t, chord);
    const from = this._phaseAt(chord.t0), to = this._phaseAt(chord.t1);
    if (from < DEPARTURE && to >= DEPARTURE && !chord.thin && chord.t1 - t > 25) this._deepCall(t + 1, chord);
    if (opening) {
      // One luminous harmonic, there with the first light and gone in ten seconds.
      const high = this._pitches(t + 1, 83, 91, true, 9);
      if (high.length) this._sustain('glass', 'glass', high[high.length >> 1], t, t + 3.5, { attack: 2.5, release: 6, level: 0.085, pan: 0.1, grand: true });
    }

    // A swell that breathes in towards the next chord.
    if (!next.thin && !chord.thin && (next.section !== 'eclipse' || next.index === RETURN) && r() < (next.section === 'eclipse' ? 1 : next.isNew ? 0.9 : 0.35)) this._bloom(chord.t1, chord, next);
  }

  _runChoir(t, chord) {
    const r = this._rnd, S = this._asks(chord);
    const role = chord.section === 'eclipse' ? chord.index : -1;
    const dark = role >= HUSH && role <= AWE;
    if (!dark && r() > S.choir * (0.55 + 0.7 * this._tide(t))) return;
    // Two voices in the hush, three as a rule, everyone in the middle of totality.
    let parts = chord.v.slice(1);
    if (role === HUSH) parts = [chord.v[2], chord.v[4]];
    else if (role === AWE) {
      parts = chord.v.slice(1);
      for (const p of chord.v.slice(1, 4)) {
        if (p + 12 <= 79 && !parts.some((q) => q === p + 12 || rubs(q, p + 12))) parts.push(p + 12);
      }
    } else parts.splice(Math.floor(r() * 3), 1);
    const ah = role === AWE ? 0.62 : dark ? 0 : 0.12 + 0.25 * this._world.sunset;
    const level = [0.085, 0.12, 0.175, 0.12][role] || 0.13;
    // They come in one after another, over ten seconds or so, not as a block.
    const gap = role === AWE ? 1.4 : (chord.t1 - chord.t0) * 0.14;
    parts.forEach((midi, i) => {
      const start = t + 1 + r() * 2 + i * gap;
      const stop = chord.t1 - (dark ? 0 : 2) + r() * 2;
      const o = { attack: role === AWE ? chord.t1 - start : dark ? 7 : 5.5 + r() * 2, release: role === AWE ? 7 : 6, pan: lerp(-0.75, 0.75, (i + 0.5) / parts.length), grand: role === AWE };
      const g = level * lerp(0.85, 1.1, r());
      if (!this._sustain('choir', 'choirOo', midi, start, stop, Object.assign({ level: g * (1 - ah) }, o))) return;
      this._sustain('choir', 'choirAh', midi, start + 1.5, stop, Object.assign({ level: g * ah, shadow: true }, o));
    });
    this._note(t + 4, { midi: chord.v[4], vel: role === AWE ? 0.9 : 0.5, pan: 0, kind: 'choir' });

    if (role === AWE) this._deepCall(t + 3.5, chord);
    if (role === STRANGE) {
      // One thin, distant tone above the darkness.
      const high = this._pitches(t + 8, 83, 92, true, 14);
      if (high.length) this._sustain('glass', 'glass', high[high.length - 1], t + 6, chord.t1 - 2, { attack: 9, release: 7, level: 0.05, pan: -0.5, grand: true });
    }
    if (role === AWE) {
      // A halo of bowed glass, and the sub-octave opening underneath.
      const crown = chord.v[4] + 12;
      for (const p of [crown, chord.v[2] + 24]) {
        if (p <= 92 && !rubs(p, crown) && !chord.v.some((q) => rubs(p, q))) {
          this._sustain('glass', 'glass', p, t + 6 + r() * 4, chord.t1 + 1, { attack: 9, release: 8, level: 0.055, pan: r() - 0.5, grand: true });
        }
      }
      if (chord.bass - 12 >= 24) this._sustain('bass', 'bass', chord.bass - 12, t + 3, chord.t1, { attack: 14, release: 6, level: 0.22, pan: 0 });
    }
  }

  /* The first lanterns surface: a few very soft high notes, far apart, each a
   * little higher than the last, over one held thread of glass. */
  _lanternLights(t, chord) {
    const r = this._rnd;
    const thread = this._pitches(t + 2, 74, 82, true, 14);
    if (thread.length) this._sustain('glass', 'glass', thread[thread.length >> 1], t + 0.5, t + 14, { attack: 5, release: 8, level: 0.07, pan: -0.2 });
    let at = t + 1, last = 0;
    [74, 78, 76, 81, 79, 83, 86].forEach((target, i) => {
      if (at > chord.t1 - 3) return;
      // Late ones already belong with the swell that leads into the next chord.
      const ahead = at > chord.t1 - 7.5 ? this._chordAfter(chord).v : [];
      const list = this._pitches(at, target - 4, target + 4, true, 4).filter((p) => p !== last && !ahead.some((q) => rubs(p, q) || rubs(p, q + 12)));
      if (list.length) {
        last = list[nearestIndex(list, target)];
        this._bell(at, last, lerp(0.19, 0.27, r()), (i % 2 ? 1 : -1) * lerp(0.2, 0.7, r()));
      }
      at += lerp(2.2, 4, r());
    });
    this._layers.melody.next = Math.max(this._layers.melody.next, t + 15);
  }

  /* While the lanterns climb, the ghosts of the piano answer twice. Elsewhere
   * they come when they like; here they have an appointment. */
  _runSong(t) {
    const layer = this._layers.song, ghost = this._layers.ghost, p = this._phaseAt(t);
    layer.next = t + 1;
    if (p < 0.650 || p > 0.695) { layer.sung = 0; return; }
    if (p < SONG[0]) { layer.sung = 0; ghost.next = Math.max(ghost.next, t + 3); return; }
    if (layer.sung >= 2 || p < SONG[layer.sung] || layer.sung && t + 4 < layer.free || !(this._spoken || []).length) return;
    layer.sung++;
    ghost.sure = true;
    this._ghostEnd = 0;
    this._runGhost(t);
    layer.free = this._ghostEnd - 1;       // the second answer lets the first one finish
    ghost.next = Math.max(ghost.next, t + 48);
    this._layers.melody.next = Math.max(this._layers.melody.next, t + 13);
  }

  /* Something immense passes beneath the water: a very low voice that slides up
   * into its note, twice, far away. */
  _deepCall(t, chord) {
    const midi = chord.bass + 12;
    if (chord.v.some((q) => rubs(q, midi))) return;
    for (const [after, bend, level] of [[0, -2.5, 0.10], [13, 1.5, 0.075]]) {
      const at = t + after, gain = this._gain(0);
      const src = this._voice('choirOo', midi, at, [gain], this._place(this._bus.choir, after ? 0.25 : -0.25), this._rnd(), gain.gain);
      const rate = src.playbackRate.value;
      ramp(src.playbackRate, at, rate * Math.pow(2, bend / 12), at + 5, rate);
      ramp(gain.gain, at, 0, at + 4.5, level);
      ramp(gain.gain, at + 6, level, at + 13, 0);
      src.stop(at + 13.1);
      this._note(at + 3, { midi, vel: 0.5, pan: 0, kind: 'choir' });
      if (this.log) this.log.push({ t: at, end: at + 11, kind: 'deep', midi, level });
    }
  }

  /* Out of a clearing comes one quiet thing, a different one each time. */
  _emerge(t, chord) {
    const r = this._rnd, end = chord.t1;
    const one = (lo, hi, ring) => { const l = this._pitches(t, lo, hi, true, ring); return l.length ? l[Math.floor(r() * l.length)] : 0; };
    const what = this._draw('emerge', ['ghost', 'glass', 'low', 'voice', 'swell']);
    let midi;
    if (what === 'ghost' && this._spoken && this._spoken.length) {
      this._layers.ghost.next = t - 5; this._layers.ghost.sure = true;
    } else if (what === 'low') {
      this._piano(t, chord.bass + (chord.v.some((q) => rubs(q, chord.bass + 12)) ? 0 : 12), 0.38, -0.2);
      if ((midi = one(chord.bass + 19, chord.bass + 31, 6))) this._piano(t + 1.1 + r(), midi, 0.3, 0.1);
    } else if (what === 'voice' && (midi = one(62, 74, 9))) {
      this._sustain('choir', 'choirOo', midi, t - 2, Math.max(end - 1, t + 7), { attack: 6, release: 6, level: 0.12, pan: 0.2 });
    } else if (what === 'swell') this._swell(t - 1);
    else if ((midi = one(74, 88, 4))) this._bell(t, midi, 0.3, 0.3);
  }

  /* Soft low piano notes that mark a new chord, like a hand coming to rest. */
  _runLeftHand(t, chord) {
    const r = this._rnd, S = this._asks(chord);
    if (t - this._t0 < 8 || r() > S.piano * (0.35 + 0.55 * this._tide(t))) return;
    const octave = chord.bass + 12;
    const notes = [chord.v.some((q) => rubs(q, octave)) ? chord.bass : octave];
    const upper = this._pitches(t, chord.bass + 18, chord.bass + 31, true, 6);
    if (upper.length) notes.push(upper[Math.floor(r() * upper.length)]);
    let at = t + 1.2 + r() * 1.2;
    if (this._ringing.some((n) => n.end > at + 0.2 && n.end < at + 3 && notes.some((m) => rubs(m, n.midi)))) at += 2.4;
    notes.forEach((midi, i) => {
      this._piano(at, midi, 0.36 + r() * 0.08 - i * 0.04, -0.2 + i * 0.15);
      at += 0.35 + r() * 0.5;
    });
  }

  /* An inward breath: bowed glass swelling up to a chord change. */
  _bloom(t, chord, next) {
    const r = this._rnd;
    const list = next.v.filter((p) => !chord.v.some((q) => rubs(p, q) || rubs(p + 12, q)));
    if (!list.length) return;
    const top = list[list.length - 1], pan = r() - 0.5;
    this._sustain('glass', 'glass', top + 12 > 91 ? top : top + 12, t - 6, t, { attack: 6, release: 4, level: 0.075, pan });
    if (list.length > 1) this._sustain('glass', 'glass', list[0] + 12, t - 5, t + 1, { attack: 6, release: 4, level: 0.05, pan: -pan });
  }

  /* ------------------------------------------------------- pitch material */

  /*
   * Notes in [lo, hi] that sit well at time t. With `strict`, only chord tones;
   * otherwise any scale note that does not rub against a sounding voice. `ring`
   * is how long the note lasts: if it outlives the chord, it must also agree
   * with the next one.
   */
  _pitches(t, lo, hi, strict, ring) {
    const chord = this._chordAt(t);
    const next = t + ring > chord.t1 + 1 ? this._chordAfter(chord) : null;
    const fits = (p, c) => !c.v.some((q) => rubs(p, q)) && !rubs(p, c.bass) && !rubs(p, c.bass + 12);
    const until = t + (ring > 6 ? ring : Math.min(ring, 4));   // struck notes fade sooner
    const near = this._ringing.filter((n) => n.t < until - 0.8 && n.end > t + 0.8);
    const list = [], safe = [];
    for (let p = Math.ceil(lo); p <= hi; p++) {
      const pc = mod12(p);
      if (!(strict ? chord.tones : chord.scale).includes(pc) || !fits(p, chord)) continue;
      if (near.some((n) => rubs(p, n.midi))) continue;
      list.push(p);
      if (!next || (fits(p, next) && next.scale.includes(pc))) safe.push(p);
    }
    return safe.length > 1 || (ring > 6 && safe.length) ? safe : list;
  }

  /* Remembers a sounding pitch for the check above. */
  _ring(midi, t, end) {
    const list = this._ringing;
    if (list.length > 160) this._ringing = list.filter((n) => n.end > this.ctx.currentTime - 1);
    this._ringing.push({ midi, t, end });
  }

  /* -------------------------------------------------------------- melody */

  /*
   * One phrase per call. A theme is stated, answered, developed and closed,
   * then rests. Themes are remembered, and come back later in the day under
   * different harmony.
   */
  _runMelody(t) {
    const r = this._rnd, m = this._melody, layer = this._layers.melody;
    const chord = this._chordAt(t), S = this._asks(chord);
    if (this._inClearing(t, t + 9)) { layer.next = t + 4; return; }
    if (this._sectionAt(this._phaseAt(t + 6)) === 'eclipse' && chord.section === 'day') { layer.next = t + 8; return; }
    const activity = S.piano * (0.6 + 0.6 * this._tide(t)) * (1 - 0.95 * smooth(this._world.eclipse * 1.6));
    if (activity < 0.12) { layer.next = t + 5; m.form = []; return; }
    // At low tide the piano says nothing at all for a while.
    if (!m.form.length && this._tide(t) < 0.3 && t - this._t0 > 60) { layer.next = t + 9; return; }

    if (!m.form.length) {
      m.form = this._draw('forms', FORMS).slice();
      m.fresh = true;            // each group of phrases finds its own register
      if (!m.theme || m.section !== chord.section || r() < 0.25) {
        if (this._memory.length > 2 && r() < 0.4) {
          // An old theme, but time has passed: one inner note has moved for good.
          const k = Math.floor(r() * (this._memory.length - 1));
          m.theme = this._memory[k].map((x) => x.slice());
          const n = Math.floor(r() * (m.theme.length - 1));
          m.theme[n][0] += r() < 0.5 ? 1 : -1;
          if (r() < 0.4) m.theme[n][1] *= r() < 0.5 ? 1.5 : 0.75;
          this._memory.splice(k, 1);
        } else m.theme = this._draw('motifs', MOTIFS);
        this._memory.push(m.theme);
        if (this._memory.length > 7) this._memory.shift();
        m.section = chord.section;
        m.home = { dawn: 73, day: 74, dusk: 70, night: 68 }[chord.section] || 71;
        m.beat = { dawn: 1.4, day: 1.3, dusk: 1.35, night: 1.7 }[chord.section] || 1.4;
      }
    }

    if (m.fresh) { m.anchor = m.home + this._draw('register', [0, 0, 3, -3, -5]); m.fresh = false; }
    const role = m.form.shift();
    const cells = this._develop(m.theme, role);
    // Memory is never exact. When a theme comes back it may lose a note, take
    // its time, sit a little higher or lower, or leave its last word unsaid.
    const heard = m.heard || (m.heard = new Map());
    const times = heard.get(m.theme) || 0;
    heard.set(m.theme, times + 1);
    const again = times > 0;
    if (again && cells.length > 3 && r() < 0.4) {
      const k = 1 + Math.floor(r() * (cells.length - 2));
      cells[k - 1][1] += cells[k][1] * 0.7;
      cells.splice(k, 1);
    }
    const beat = m.beat * (again && r() < 0.6 ? lerp(1.3, 1.8, r()) : 1);
    const lean = again ? [0, 0, -3, 2, 4][Math.floor(r() * 5)] : 0;
    const shift = lean + (role === 'lift' ? 3 : role === 'mirror' ? 2 : role === 'close' ? -2 : 0);
    const total = cells.reduce((s, c) => s + c[1], 0);
    let at = t, beats = 0, last = null;
    const line = [];
    // The first phrases after the eclipse stay in the middle of the keyboard.
    const now = this._phaseAt(t), low = now >= ECLIPSE[RETURN] && now < 0.54;
    const top = low ? Math.min(81, m.anchor + 9) : Math.min(88, m.anchor + 15);
    cells.forEach(([step, length], i) => {
      const long = length >= 2 || i === cells.length - 1;
      const scale = this._pitches(at, m.anchor - 13, top, false, 3);
      const ladder = long ? this._pitches(at, m.anchor - 13, top, true, 6) : scale;
      if (!ladder.length || !scale.length) return;
      // Walk the contour on the open scale, then settle long notes on the chord.
      const home = nearestIndex(scale, m.anchor + shift);
      const want = scale[clamp(home + step, 0, scale.length - 1)];
      let k = nearestIndex(ladder, want);
      if (ladder[k] === last && ladder.length > 2) {
        k = clamp(k + (i && step < cells[i - 1][0] ? -1 : 1), 0, ladder.length - 1);
      }
      const midi = last = ladder[k];
      const x = beats / total;
      const arc = Math.sin(Math.PI * clamp(x * 0.9 + 0.15, 0, 1));
      const vel = clamp(0.36 + 0.20 * arc + (long ? 0.05 : -0.03) + (r() - 0.5) * 0.08 - (role === 'close' ? 0.06 : 0), 0.2, 0.8);
      line.push({ at, midi, vel, long });
      // Rubato: lean in, move on, and slow into the last note.
      const pull = 1 + 0.16 * Math.cos(TAU * x) + (i === cells.length - 2 ? 0.2 : 0);
      at += length * beat * pull * lerp(0.95, 1.06, r());
      beats += length;
    });
    if (line.length > 1) {
      // Remember what was said, for the ghosts.
      this._spoken = (this._spoken || []).slice(-7);
      this._spoken.push(line.map((n) => ({ after: n.at - t, midi: n.midi })));
    }

    const pan = 0.12;
    // The last note is sometimes only remembered: it arrives late and reversed.
    const tail = line[line.length - 1];
    if (again && line.length > 2 && tail.at + 0.7 - t > 4.6 && r() < 0.28) {
      line.pop();
      this._ghost(tail.at + 0.7, tail.midi, tail.vel * 0.65, -0.3);
    }
    line.forEach((n, i) => {
      this._piano(n.at, n.midi, n.vel, pan + (n.midi - 70) * 0.012);
      const final = i === line.length - 1;
      if (n.long && r() < (final ? 0.55 : 0.2)) {
        // A quiet companion a third to a tenth below.
        const under = this._pitches(n.at, n.midi - 16, n.midi - 3, true, 6);
        if (under.length) this._piano(n.at + 0.03 + r() * 0.05, under[Math.floor(r() * under.length)], n.vel * 0.62, pan - 0.2);
      }
      // Sometimes the top of a phrase catches the light.
      if (n.long && r() < 0.22 * S.bell) {
        const above = this._pitches(n.at + m.beat * 1.5, n.midi + 5, n.midi + 14, true, 4);
        if (above.length) this._bell(n.at + m.beat * 1.5, above[above.length - 1], 0.24, r() * 1.2 - 0.6);
      }
    });

    // Mostly a breath between phrases, now and then a long look out of the window.
    layer.next = at + (m.form.length ? (r() < 0.2 ? 8 + r() * 6 : 2.8 + r() * 3.4) : (20 + r() * 26) / activity);
  }

  _develop(theme, role) {
    const r = this._rnd;
    const c = theme.map((x) => x.slice());
    const end = c.length - 1;
    if (role === 'answer') { c[end][0] += c[end][0] > 1 ? -1 : 1; if (r() < 0.4) c[0][1] *= 1.5; }
    if (role === 'mirror') { const top = c[0][0]; c.forEach((x) => { x[0] = 2 * top - x[0]; }); }
    if (role === 'fragment') c.length = Math.max(2, end);
    if (role === 'close') { c[end][0] = 0; c.forEach((x) => { x[1] *= 1.12; }); c[end][1] *= 1.3; }
    if (role === 'lift' && r() < 0.5) c.splice(end, 0, [c[end][0] + 1, 0.75]);
    return c;
  }

  /*
   * Half-remembered melody. A phrase the piano played some minutes ago returns
   * far away: backwards, slower, and bent to fit the harmony of now.
   */
  _runGhost(t) {
    const r = this._rnd, layer = this._layers.ghost;
    const S = this._asks(this._chordAt(t + 5));
    layer.next = t + lerp(38, 80, r());
    const spoken = this._spoken || [];
    const sure = layer.sure;
    layer.sure = false;
    if (!sure && this._inClearing(t, t + 8)) return;
    // Ghosts speak in the piano's silences, not over it.
    if (!sure && this._layers.melody.next < t + 8) { layer.next = t + 4; return; }
    if (!spoken.length || !sure && r() > S.ghost * (1 - smooth(this._world.eclipse * 1.6))) return;
    const phrase = spoken[Math.floor(r() * Math.max(1, spoken.length - 1))];
    const length = phrase[phrase.length - 1].after, slow = lerp(1.4, 1.9, r());
    const shift = r() < 0.35 && phrase.every((n) => n.midi <= 72) ? 12 : 0;
    let last = 0;
    phrase.slice().reverse().forEach((n, i) => {
      const peak = t + 4.2 + (length - n.after) * slow;
      const list = this._pitches(peak - 3, n.midi + shift - 7, n.midi + shift + 7, true, 6);
      if (!list.length) return;
      let k = nearestIndex(list, n.midi + shift);
      if (list[k] === last && list.length > 1) k += k ? -1 : 1;
      last = list[k];
      this._ghost(peak, last, lerp(0.5, 0.38, i / phrase.length), r() - 0.5);
      this._ghostEnd = peak;
    });
  }

  /* --------------------------------------------------------- glass loops */

  /* Tape loops of unequal length, each holding one to three glass notes.
   * They drift against each other and never repeat a combination. */
  _makeLoops(t) {
    const r = this._rnd;
    return [[19.7, 76], [26.9, 83], [33.1, 88], [41.3, 79]].map(([period, target], i) => ({
      period: period * lerp(0.94, 1.06, r()),
      target, next: t + i * 5.3 + r() * 3,
      pan: [-0.6, 0.5, 0.75, -0.3][i],
      notes: Array.from({ length: 1 + Math.floor(r() * 2.3) }, (_, k) => ({
        after: k * lerp(1.1, 2.4, r()), step: k ? Math.floor(r() * 5) - 2 : 0,
      })),
    }));
  }

  _runLoops(t) {
    const r = this._rnd;
    const S = this._asks(this._chordAt(t));
    const quiet = 1 - 0.95 * smooth(this._world.eclipse * 1.6);
    let soonest = Infinity;
    for (const loop of this._loops) {
      if (loop.next <= t + 0.01) {
        if (!this._inClearing(t, t + 3) && r() < S.bell * quiet * (0.12 + 0.7 * this._tide(t))) {
          for (const n of loop.notes) {
            const at = Math.max(loop.next, t) + n.after + r() * 0.12;
            const list = this._pitches(at, loop.target - 8, loop.target + 8, true, 4);
            if (!list.length) continue;
            const midi = list[clamp(nearestIndex(list, loop.target) + n.step, 0, list.length - 1)];
            this._bell(at, midi, lerp(0.22, 0.4, r()) * (n.after ? 0.8 : 1) * (at - this._t0 < 16 ? 0.72 : 1), loop.pan);
          }
        }
        loop.next += loop.period;
        // Each pass wears the loop a little; over the hour it becomes another.
        if (r() < 0.12) loop.target = clamp(loop.target + Math.floor(r() * 5) - 2, 74, 91);
      }
      soonest = Math.min(soonest, loop.next);
    }
    this._layers.loops.next = soonest;
  }

  /* One high thread of bowed glass that wanders by small steps, a new note on
   * each breath. Overlapping notes melt together, so it seems to change colour
   * rather than pitch. */
  _runAurora(t) {
    const r = this._rnd, tide = this._tide(t + 90);
    const inhale = this._breathWhen(t, Math.floor(this._breathPhase(t)) + 1);
    this._layers.aurora.next = inhale + 0.5;
    const from = Math.max(t, inhale - 0.3);
    const list = this._pitches(from + 4, 74, 91, true, 13);
    const section = this._chordAt(from).section;
    // It comes and goes with the tide, staying away for minutes at a time.
    if (!list.length || tide < 0.42 || section === 'eclipse' || this._inClearing(from, from + 10)) { this._thread = null; return; }
    const near = list.filter((p) => p !== this._thread && (!this._thread || Math.abs(p - this._thread) <= 5));
    const pool = near.length ? near : list;
    const midi = this._thread = pool[Math.floor(r() * pool.length)];
    this._sustain('glass', 'glass', midi, from, from + 7.5, { attack: 6, release: 7, level: 0.085 * smooth((tide - 0.35) * 3), pan: r() - 0.5 });
  }

  /* The sun returns: four glass notes, far apart in pitch and unevenly in time,
   * more like light finding things than like an arpeggio. */
  _firstLight(t) {
    if (this.mode !== 'generative') return;
    const r = this._rnd;
    const shape = [[64, 71, 79, 88], [67, 79, 74, 88], [71, 64, 81, 86]][Math.floor(r() * 3)];
    // The sun itself: an open octave and fifth, struck once, softly.
    const chord = this._chordAt(t), root = chord.bass + 12;
    if (!chord.v.some((q) => rubs(q, root))) {
      this._piano(t, root, 0.44, -0.15);
      const fifth = this._pitches(t, root + 5, root + 16, true, 5);
      if (fifth.length) this._piano(t + 0.22, fifth[fifth.length >> 1], 0.38, 0.1);
    }
    let at = t + 0.5, last = 0;
    shape.forEach((target, i) => {
      const list = this._pitches(at, target - 5, target + 5, true, 4).filter((p) => p !== last);
      if (list.length) {
        last = list[nearestIndex(list, target)];
        this._bell(at, last, [0.28, 0.34, 0.25, 0.31][i], [-0.5, 0.35, -0.15, 0.6][i]);
      }
      at += [2.8, 3.8, 2.6, 0][i] * lerp(0.88, 1.15, r());
    });
    this._layers.melody.next = Math.max(this._layers.melody.next, at + 2.5);
  }

  /* -------------------------------------------------------- string swells */

  _runStrings(t) {
    const r = this._rnd, layer = this._layers.strings;
    const S = this._asks(this._chordAt(t));
    layer.next = t + 19 + r() * 19;
    if (this._inClearing(t, t + 12) || r() > S.strings * (0.5 + 0.7 * this._tide(t))) return;
    this._swell(t);
  }

  /* One long swell, and often a second note it leans into. Strings, lower as
   * the day goes on; at dawn it is sometimes a single high voice instead. */
  _swell(t) {
    const r = this._rnd, hour = this._chordAt(t).section;
    let [bus, name, lo, hi, level, bright] = {
      dawn: ['strings', 'strings', 62, 76, 0.155, 2600], dusk: ['strings', 'strings', 57, 74, 0.17, 2700],
      night: ['strings', 'strings', 54, 71, 0.17, 2400],
    }[hour] || ['strings', 'strings', 62, 78, 0.16, 2800];
    if (hour === 'dawn' && r() < 0.45) [bus, name, lo, hi, level, bright] = ['choir', 'choirOo', 67, 76, 0.13, 1500];
    const first = this._pitches(t, lo, hi, true, 9);
    if (!first.length) return;
    const a = first[Math.floor(r() * first.length)];
    const length = 7 + r() * 4, pan = r() < 0.5 ? -0.4 : 0.4;
    if (!this._sustain(bus, name, a, t, t + length, { attack: 5.5, release: 5 + r() * 2, level, pan, bright, sing: bus === 'choir' })) return;
    this._note(t + 3, { midi: a, vel: 0.5, pan, kind: 'strings' });
    // The line leans to a neighbour before it goes.
    if (r() < 0.65) {
      const second = this._pitches(t + length, a - 6, Math.min(hi, a + 6), true, 8).filter((p) => p !== a && !rubs(p, a));
      if (second.length) {
        const b = second[Math.floor(r() * second.length)];
        this._sustain(bus, name, b, t + length - 1.5, t + length + 7, { attack: 4.5, release: 6, level: level * 0.82, pan: pan * 0.6, bright: bright * 0.8, sing: bus === 'choir' });
      }
    }
  }

  /* ----------------------------------------------------------- sea and air */

  _startOcean(t) {
    const out = this._bus.ocean.input;
    const source = (offset, ...chain) => {
      const s = this.ctx.createBufferSource();
      s.buffer = this._noise; s.loop = true;
      let node = s;
      for (const n of chain) { node.connect(n); node = n; }
      node.connect(out);
      s.start(t, offset);
    };
    // Deep water: constant, almost below notice.
    source(0, this._filter('lowpass', 210, 0.3), this._filter('highpass', 45, 0.4), this._gain(0.16));
    // Surf: silent until _runSurf raises a wave.
    this._surf = [0, 1].map((i) => {
      const lp = this._filter('lowpass', 500, 0.2), hp = this._filter('highpass', 170, 0.3);
      const gain = this._gain(0), pan = this._panner(i ? 0.45 : -0.45);
      source(3 + i * 4.1, lp, hp, gain, pan);
      return { lp: lp.frequency, gain: gain.gain };
    });
    // Wind: a soft band of air whose pitch wanders.
    const band = this._filter('bandpass', 480, 1.1);
    this._wind = this._gain(0.05);
    source(7.7, band, this._wind);
    this._windTone = band.frequency;
  }

  /* Waves follow the breath, but loosely: they crest early or late, differ in
   * size, sometimes miss a turn, and every few minutes the water lies almost
   * still for two or three breaths. */
  _runSurf(t) {
    const r = this._rnd, sea = this._sea || (this._sea = { calm: 0, since: 0 });
    const cycle = Math.floor(this._breathPhase(t) + 0.02);
    const when = (phase) => this._breathWhen(t, phase);
    this._layers.surf.next = when(cycle + 1);
    sea.since++;
    if (!sea.calm && sea.since > 7 && r() < 0.22) { sea.calm = 2 + Math.floor(r() * 2); sea.since = 0; }
    let size = lerp(0.35, 1, r());
    if (sea.calm) { sea.calm--; size = 0.07; } else if (r() < 0.14) return;
    const s = this._surf[((cycle % 2) + 2) % 2];
    const from = Math.max(t, when(cycle + 0.05 + r() * 0.15));
    const crest = Math.max(from + 2, when(cycle + lerp(0.44, 0.74, r()))), gone = when(cycle + lerp(1.3, 1.95, r()));
    ramp(s.gain, from, 0, crest, 0.155 * size);
    ramp(s.gain, crest, 0.155 * size, gone, 0);
    ramp(s.lp, from, 420, crest + 0.2, 1300 + 1500 * size);
    ramp(s.lp, crest + 0.2, 1300 + 1500 * size, gone, 420);
    if (this.log) this.log.push({ t: crest, kind: 'wave', size });
  }

  _runWind(t) {
    this._windTone.setTargetAtTime(lerp(330, 820, this._rnd()), t, 4);
    this._layers.wind.next = t + lerp(7, 15, this._rnd());
  }

  /* --------------------------------------------------------- instruments */

  /* Starts a sample through `chain` and tears everything down when it ends.
   * `offset` 0..1 makes it a loop entered at that point. */
  _voice(name, midi, t, chain, out, offset, fade) {
    let s = this._bank[name][0];
    for (const b of this._bank[name]) if (Math.abs(b.midi - midi) < Math.abs(s.midi - midi)) s = b;
    const src = this.ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = Math.pow(2, (midi - s.midi) / 12);
    let node = src;
    for (const n of chain) { node.connect(n); node = n; }
    node.connect(out);
    const voice = { src, fade };
    this._active.add(voice);
    this.voiceCount++;
    src.onended = () => {
      this.voiceCount--;
      this._active.delete(voice);
      src.disconnect();
      chain.forEach((n) => n.disconnect());
    };
    if (offset != null) { src.loop = true; src.start(t, offset * s.buffer.duration); } else src.start(t);
    return src;
  }

  /* A long note from a looping wavetable, with a slow rise and fall. */
  _sustain(bus, name, midi, t, end, o) {
    if (o.level < 0.004) return false;
    if (!o.shadow && bus !== 'pad' && bus !== 'bass' && !this._hasRoom(bus, midi, t, end, o.grand)) return false;
    const attack = Math.min(o.attack, Math.max(2, (end - t) * (o.grand ? 0.95 : 0.6)));
    end = Math.max(end, t + attack + 0.5);
    // Equal power is not equal loudness: hold the top back a little.
    const level = o.level * db(-(midi - 60) * 0.11);
    const gain = this._gain(0), chain = [gain];
    if (o.bright) {
      // Swells open as they grow, as a bow does.
      const lp = this._filter('lowpass', 450, 0.3);
      ramp(lp.frequency, t, 450, t + attack * 1.1, o.bright);
      ramp(lp.frequency, Math.max(end, t + attack * 1.1), o.bright, end + o.release, 420);
      chain.unshift(lp);
    }
    const src = this._voice(name, midi, t, chain, this._place(this._bus[bus], o.pan), this._rnd(), gain.gain);
    if (o.sing) this._vibrato(src, t + attack * 0.5, end);
    ramp(gain.gain, t, 0, t + attack, level);
    let from = level;
    if (o.breathe) {
      // Long notes are never still.
      let at = t + attack;
      while (end - at > 8) {
        const span = lerp(6, 9, this._rnd()), to = level * (o.exhale ? 0.5 : from === level ? lerp(0.6, 0.78, this._rnd()) : 1);
        if (at + span > end - 0.5) break;
        ramp(gain.gain, at, from, at + span, to);
        at += span; from = to;
      }
    }
    ramp(gain.gain, end, from, end + o.release, 0);
    src.stop(end + o.release + 0.05);
    this._ring(midi, t + attack * 0.3, end + 1.5);
    if (this.log) this.log.push({ t, end, kind: name, midi, level: o.level });
    return true;
  }

  /* A singer's vibrato: absent at first, a few cents deep in the middle of the
   * note, gone again before the end. */
  _vibrato(voice, t, end) {
    const lfo = this.ctx.createBufferSource(), depth = this._gain(0, voice.playbackRate);
    lfo.buffer = this._sine; lfo.loop = true;
    lfo.playbackRate.value = lerp(4.1, 4.8, this._rnd());
    lfo.connect(depth);
    const cents = voice.playbackRate.value * 0.0035, top = lerp(t, end, 0.6);
    ramp(depth.gain, t, 0, top, cents);
    ramp(depth.gain, top, cents, end + 1.5, 0);
    lfo.start(t); lfo.stop(end + 2);
    lfo.onended = () => { lfo.disconnect(); depth.disconnect(); };
  }

  /*
   * Orchestration: at most three long voices per family and five in all beside
   * the pads, and no two families on the same note. `grand` passages, the heart
   * of the eclipse, are exempt.
   */
  _hasRoom(family, midi, t, end, grand) {
    const now = this.ctx.currentTime;
    this._long = (this._long || []).filter((n) => n.end > now - 5);
    const with_ = this._long.filter((n) => n.t < end - 3 && n.end > t + 3);
    const mine = with_.filter((n) => n.family === family).length;
    if (!grand && (mine >= 3 || with_.length >= 5 || with_.some((n) => n.midi === midi))) return false;
    this._long.push({ family, midi, t, end });
    return true;
  }

  /* How much felt the hammers wear, 0 to 1. None from the last of the day until
   * the sun returns: the eclipse is played as it always was. */
  _felt(p) {
    if (p < 0.36) return 0.4 * (1 - smooth((p - 0.33) / 0.03));
    if (p < ECLIPSE[RETURN]) return 0;
    return lerp(1, 0.4, smooth((p - 0.56) / 0.04));
  }

  /* When struck notes gather, each new one steps back a little, so a cascade
   * never grows brighter than a single note. Returns dB, 0 to -3. */
  _yield(t) {
    const list = this._strikes = (this._strikes || []).filter((x) => x > this.ctx.currentTime - 3);
    const near = list.filter((x) => Math.abs(x - t) < 1.7 && Math.abs(x - t) > 0.12).length;
    list.push(t);
    return -Math.min(3, near * 1.1);
  }

  /* Felt piano. The pedal changes with the harmony if the note would blur it. */
  _piano(t, midi, vel, pan) {
    // High notes are struck with more felt, most of all just after the eclipse.
    const felt = this._felt(this._phaseAt(t)) * clamp((midi - 71) / 10, 0, 1.2);
    const soft = vel > 0.48 ? 0.48 + (vel - 0.48) * 0.6 : vel;     // no note insists
    const less = this._yield(t);
    const tone = this._filter('lowpass', (700 + 5000 * soft * soft + midi * 10) * (1 + less * 0.07) * (1 - 0.4 * felt), 0.2);
    const gain = this._gain(Math.pow(soft, 1.5) * 1.05 * db(less - 2.5 * felt));
    const src = this._voice('piano', midi, t, [tone, gain], this._place(this._bus.piano, pan), null, gain.gain);
    // Stronger notes hold their first moment back by almost 2 dB, then let the
    // string sing as before, so nothing steps forward out of the haze.
    const hard = 2.7 * clamp((vel - 0.38) / 0.14, 0, 1), held = hard + 2.2 * felt, full = gain.gain.value * db(hard * 0.36);
    if (held > 0) {
      gain.gain.setValueAtTime(full * db(-held), t);
      gain.gain.setTargetAtTime(full, t + 0.09, 0.22);
    }
    const chord = this._chordAt(t), next = this._chordAfter(chord);
    if (next.v.some((q) => rubs(q, midi)) || !next.scale.includes(mod12(midi))) {
      const off = Math.max(chord.t1 - 0.5, t + 1.5);
      gain.gain.setTargetAtTime(0, off, 0.45);
      src.stop(off + 4);
    }
    this._ring(midi, t, t + 4);
    this._note(t, { midi, vel, pan, kind: 'piano' });
    if (this.log) this.log.push({ t, kind: 'piano', midi, vel });
  }

  /* Reversed piano, timed so that it arrives at `peak`. */
  _ghost(peak, midi, vel, pan) {
    const near = this._bank.ghost.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));
    const t = peak - near.buffer.duration / Math.pow(2, (midi - near.midi) / 12);
    if (t < this.ctx.currentTime + 0.02) return;
    const tone = this._filter('lowpass', 1500, 0.2), gain = this._gain(vel);
    this._voice('ghost', midi, t, [tone, gain], this._place(this._bus.ghost, pan), null, gain.gain);
    this._ring(midi, peak - 2, peak + 0.5);
    this._note(peak, { midi, vel, pan, kind: 'ghost' });
    if (this.log) this.log.push({ t: peak, kind: 'ghost', midi, vel });
  }

  _bell(t, midi, vel, pan, bus = 'bell', kind = 'bell') {
    const less = bus === 'bell' ? this._yield(t) : 0;
    const tone = this._filter('lowpass', (1500 + 7000 * vel) * (1 + less * 0.07), 0.2);
    const gain = this._gain(vel * 0.62 * db(less) * db(-Math.max(0, midi - 76) * 0.28));
    this._voice('bell', midi, t, [tone, gain], this._place(this._bus[bus], pan), null, gain.gain);
    this._ring(midi, t, t + 2.5);
    this._note(t, { midi, vel, pan, kind });
    if (this.log) this.log.push({ t, kind, midi, vel });
  }

  /* --------------------------------------------------------------- touch */

  /*
   * The water was touched. x: -1..1, y: 0 near .. 1 far, strength: 0..1.
   * Position picks the note, so a drag plays something like a harp. Rapid
   * touches grow softer and sparser instead of piling up.
   */
  touch(x, y, strength = 0.6) {
    if (!this.started || this.paused) return;
    const now = this.ctx.currentTime, r = this._handRnd;
    const since = now - (this._lastTouch == null ? -9 : this._lastTouch);
    const crowd = (this._crowd || 0) * Math.exp(-since / 1.6);
    if (since < 0.085 + 0.012 * crowd) return;
    this._lastTouch = now;
    this._crowd = crowd + 1;
    x = clamp(x, -1, 1); y = clamp(y, 0, 1); strength = clamp(strength, 0, 1);

    const target = lerp(63, 87, y) + x * 6;
    const list = this._handNotes(now, target - 11, Math.min(96, target + 11));
    if (!list.length) return;
    const recent = this._recentTouches || (this._recentTouches = []);
    let midi = list[0], best = Infinity;
    for (const p of list) {
      const i = recent.lastIndexOf(p);
      const cost = Math.abs(p - target) + (i < 0 ? 0 : 3 + i * 2.5) + r() * 2.5;
      if (cost < best) { best = cost; midi = p; }
    }
    recent.push(midi);
    if (recent.length > 3) recent.shift();

    const ease = 1 / (1 + 0.24 * Math.max(0, crowd - 0.5));
    const vel = clamp((0.34 + 0.38 * strength) * ease * lerp(1, 0.8, y), 0.1, 0.8);
    this._bell(now + 0.004, midi, vel, x * 0.8, 'touch', 'touch');
    // Close to the shore the note has a body under it.
    if (y < 0.45 && crowd < 2) {
      const low = this._handNotes(now, midi - 14, midi - 7);
      if (low.length) this._bell(now + 0.05, low[low.length - 1], vel * 0.5, x * 0.5, 'touch', 'touch');
    }
  }

  /* A falling star: a quick glitter of glass descending across the sky. */
  skyTouch(x = 0) {
    if (!this.started || this.paused) return;
    const now = this.ctx.currentTime, r = this._handRnd;
    if (now - (this._lastStar == null ? -9 : this._lastStar) < 0.6) return;
    this._lastStar = now;
    x = clamp(x, -1, 1);
    const drift = x > 0 ? -1 : 1;

    // The rush of air.
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise; src.loop = true;
    const band = this._filter('bandpass', 5200, 1.4), gain = this._gain(0), pan = this._panner(x);
    ramp(band.frequency, now, 5200, now + 2.2, 900);
    ramp(gain.gain, now, 0, now + 0.35, 0.11);
    ramp(gain.gain, now + 0.35, 0.11, now + 2.4, 0);
    if (pan.pan) ramp(pan.pan, now, x, now + 2.2, clamp(x + drift * 0.8, -1, 1));
    src.connect(band); band.connect(gain); gain.connect(pan); pan.connect(this._bus.touch.input);
    src.start(now, r() * 9); src.stop(now + 2.5);
    this.voiceCount++;
    src.onended = () => { this.voiceCount--; [src, band, gain, pan].forEach((n) => n.disconnect()); };

    // The glitter: chord tones from high to low, slowing as it burns out.
    const list = this._handNotes(now, 71, 98).reverse();
    let at = now + 0.03;
    for (let i = 0; i < Math.min(10, list.length); i++) {
      const k = i / 9;
      this._bell(at, list[i], lerp(0.32, 0.13, k), clamp(x + drift * k * 0.8, -1, 1), 'touch', 'star');
      at += lerp(0.075, 0.24, k * k) * lerp(0.9, 1.15, r());
    }
  }

  /* Notes for the listener's hand: chord tones of the score, or, over their
   * own music, the pentatonic scale that best fits what is heard. */
  _handNotes(t, lo, hi) {
    if (this.mode === 'generative') return this._pitches(t, lo, hi, true, 3);
    const pcs = this._trackScale(), list = [];
    for (let p = Math.ceil(lo); p <= hi; p++) if (pcs.includes(mod12(p))) list.push(p);
    return list;
  }

  /* ------------------------------------------------------ visual feedback */

  _note(t, info) {
    const q = this._notes;
    let i = q.length;
    while (i > 0 && q[i - 1].t > t) i--;
    q.splice(i, 0, { t, info });
  }

  /* Call once per animation frame: delivers onNote as notes become audible. */
  update() {
    const heard = this._heard();
    const q = this._notes;
    while (q.length && q[0].t <= heard) {
      const { t, info } = q.shift();
      const silent = this.paused || (this.mode === 'tracks' && info.kind !== 'touch' && info.kind !== 'star');
      if (heard - t < 0.4 && !silent && this.onNote) this.onNote(info);
    }
    this._analyse();
  }

  /* Smoothed 0..1 meters, measured before the volume control. */
  levels() {
    this._analyse();
    return this._levels;
  }

  _analyse() {
    const now = performance.now();
    const dt = Math.min(1, (now - (this._analysedAt || 0)) / 1000);
    if (dt < 0.007) return;
    this._analysedAt = now;
    const s = this._lastSpectrum, old = this._spectrum;
    this._spectrum = s; this._lastSpectrum = old;
    this._analyser.getByteFrequencyData(s);
    const bin = this.ctx.sampleRate / this._analyser.fftSize;
    const band = (lo, hi) => {
      const a = Math.max(1, Math.round(lo / bin)), b = Math.round(hi / bin);
      let sum = 0;
      for (let i = a; i <= b; i++) sum += s[i];
      return sum / (b - a + 1) / 255;
    };
    const raw = this._raw || (this._raw = {});
    raw.bass = band(30, 170); raw.mid = band(170, 1300); raw.high = band(1300, 7000);
    raw.level = raw.bass * 0.35 + raw.mid * 0.45 + raw.high * 0.2;
    // Each band is read against its own last half minute: a steady sound rests
    // near the middle, swells and notes rise above it, dips fall below. That
    // way soft pads and loud masters both give the visuals something to do.
    const history = this._history || (this._history = {});
    for (const key in raw) {
      const v = raw[key] * 80;                // dB above the analyser's floor
      const h = history[key] || (history[key] = { mean: v, spread: 4, age: 0 });
      h.age += dt;
      const slow = 1 - Math.exp(-dt / clamp(h.age, 1, 20));
      h.mean += (v - h.mean) * slow;
      h.spread += (clamp(Math.abs(v - h.mean), 1.5, 14) - h.spread) * slow;
      const x = smooth(0.45 + (v - h.mean) / (5 * h.spread)) * smooth(v / 14);
      this._levels[key] += (x - this._levels[key]) * (1 - Math.exp(-dt / (x > this._levels[key] ? 0.09 : 0.35)));
    }
    if (this.mode === 'tracks' && this._deck && !this.paused && dt < 0.2) this._listen(s, old, bin, dt);
  }

/* ======================================================================== *
 * 4. User tracks
 * ======================================================================== */

  /* Adds files to the playlist and returns how many were accepted. Does not
   * start playback: call useTracks(). */
  addFiles(files) {
    let added = 0;
    for (const file of Array.from(files || [])) {
      if (!/^(audio|video)\//.test(file.type) && !/\.(mp3|m4a|aac|ogg|oga|opus|flac|wav|webm|mp4|aiff?|wma)$/i.test(file.name)) {
        this._report(file.name);
        continue;
      }
      this.tracks.push({ name: file.name.replace(/\.[^.]+$/, ''), file, bad: false });
      added++;
    }
    this._changed();
    return added;
  }

  /* Plays the playlist from `index`. Returns false if nothing is playable. */
  useTracks(index = 0) {
    if (!this.tracks.some((t) => !t.bad)) return false;
    if (this.mode !== 'tracks') {
      this.mode = 'tracks';
      this._fade(this._scoreFade.gain, 0, 3.5);
    }
    this._open(index, 1);
    return true;
  }

  useGenerative() {
    this._dropDeck(this._deck, 2.5);
    this._deck = null;
    this.current = -1;
    if (this.mode !== 'generative') {
      this.mode = 'generative';
      if (this.started) {
        this.scheduleUntil(this.ctx.currentTime + LOOKAHEAD);
        this._fade(this._scoreFade.gain, 1, 4);
      }
    }
    this._changed();
  }

  next() { this._skip(1); }
  prev() { this._skip(-1); }

  _skip(step) {
    if (!this.tracks.length) return;
    if (this.mode !== 'tracks') this.useTracks(step > 0 ? 0 : this.tracks.length - 1);
    else this._open(this.current + step, step);
  }

  /* Opens the first playable track at or after `index`, going in direction `step`. */
  _open(index, step) {
    const n = this.tracks.length;
    let i = ((index % n) + n) % n, tries = 0;
    while (this.tracks[i].bad && tries++ < n) i = (i + step + n) % n;
    if (this.tracks[i].bad) { this.useGenerative(); return; }

    this._dropDeck(this._deck, 1.6);
    const track = this.tracks[i];
    const el = new Audio();
    const deck = { el, track, url: URL.createObjectURL(track.file), dead: false };
    deck.source = this.ctx.createMediaElementSource(el);
    deck.gain = this._gain(0, this._trackBus);
    deck.source.connect(deck.gain);
    if (!this._ear) {
      // A long window for hearing which notes the listener's music uses.
      this._ear = this.ctx.createAnalyser();
      this._ear.fftSize = 16384;
      this._ear.smoothingTimeConstant = 0;
      this._trackBus.connect(this._ear);
      this._earData = new Float32Array(this._ear.frequencyBinCount);
    }
    this._chroma = new Float32Array(12);
    el.onended = () => { if (!deck.dead) this._open(this.tracks.indexOf(track) + 1, 1); };
    el.onerror = () => this._failed(deck, step);
    el.src = deck.url;
    this._deck = deck;
    this.current = i;
    this._fade(deck.gain.gain, TRACK_TRIM, 1.6);
    if (!this.paused) this._play(deck, step);
    this._changed();
  }

  _play(deck, step = 1) {
    const p = deck.el.play();
    if (!p) return;
    p.catch((e) => {
      // A refused autoplay is not the file's fault: resume() will try again.
      if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return;
      this._failed(deck, step);
    });
  }

  _failed(deck, step) {
    if (deck.dead) return;
    deck.track.bad = true;
    this._dropDeck(deck, 0);
    if (this._deck === deck) this._deck = null;
    this._report(deck.track.name);
    if (this.mode === 'tracks' && !this._deck) this._open(this.tracks.indexOf(deck.track) + step, step);
  }

  /* Fades a deck out, then frees its element and blob URL. */
  _dropDeck(deck, seconds) {
    if (!deck || deck.dead) return;
    deck.dead = true;
    this._fade(deck.gain.gain, 0, seconds);
    setTimeout(() => {
      deck.el.onended = deck.el.onerror = null;
      deck.el.pause();
      deck.el.removeAttribute('src');
      deck.el.load();
      deck.source.disconnect();
      deck.gain.disconnect();
      URL.revokeObjectURL(deck.url);
    }, seconds * 1000 + 50);
  }

  _changed() { if (this.onChange) this.onChange(); }
  _report(name) { if (this.onError) this.onError(name); }

  /* Onsets by spectral flux, and a slow picture of the harmony. */
  _listen(s, old, bin, dt) {
    let flux = 0, best = 0, at = 0;
    const from = Math.max(2, Math.round(70 / bin)), to = Math.min(s.length, Math.round(5000 / bin));
    for (let i = from; i < to; i++) {
      const d = s[i] - old[i];
      if (d > 0) { flux += d; if (d * s[i] > best) { best = d * s[i]; at = i; } }
    }
    flux /= (to - from) * dt * 60;
    const f = this._flux || (this._flux = { mean: flux, last: 0 });
    const now = this.ctx.currentTime;
    if (flux > f.mean * 1.7 + 0.8 && now - f.last > 0.13 && at) {
      f.last = now;
      // Interpolate between bins: down here they are wider than a semitone.
      const l = s[at - 1], c = s[at], h = s[at + 1], bend = 2 * c - l - h;
      const peak = at + (bend > 0 ? clamp((h - l) / (2 * bend), -0.5, 0.5) : 0);
      let midi = Math.round(69 + 12 * Math.log2(peak * bin / 440));
      // Settle on the track's own scale: the nearest neighbour, if it is not in it.
      const scale = this._trackScale();
      if (!scale.includes(mod12(midi))) midi += scale.includes(mod12(midi - 1)) ? -1 : 1;
      const vel = clamp((flux - f.mean) / (f.mean * 4 + 8), 0.15, 1);
      if (this.onNote) this.onNote({ midi, vel, pan: clamp((midi - 62) / 40, -1, 1) * (this._side = -(this._side || 1)), kind: 'track' });
    }
    f.mean = lerp(f.mean, flux, 1 - Math.exp(-dt / 1.2));

    if (now - (this._earAt || 0) < 0.3) return;
    this._earAt = now;
    const d = this._earData, w = this.ctx.sampleRate / this._ear.fftSize;
    this._ear.getFloatFrequencyData(d);
    const c = this._chroma;
    for (let i = 0; i < 12; i++) c[i] *= 0.95;
    for (let i = Math.round(110 / w), end = Math.round(1800 / w); i < end; i++) {
      if (d[i] > -75 && d[i] > d[i - 1] && d[i] >= d[i + 1] && d[i] > d[i - 3] + 6 && d[i] > d[i + 3] + 6) {
        c[mod12(Math.round(69 + 12 * Math.log2(i * w / 440)))] += db(d[i] * 0.6);
      }
    }
    // The strongest triad root, for the visuals. A challenger must clearly win.
    const triad = (k) => c[k] + 0.8 * c[(k + 7) % 12] + 0.6 * Math.max(c[(k + 3) % 12], c[(k + 4) % 12]);
    let root = this._chordInfo.root;
    for (let k = 0; k < 12; k++) if (triad(k) > triad(root) * 1.2) root = k;
    if (root !== this._chordInfo.root) this._setChord(root, now, 'track');
  }

  /* The major pentatonic (equally, its relative minor) that best covers the track. */
  _trackScale() {
    const c = this._chroma || new Float32Array(12);
    let best = 0, bestScore = -Infinity;
    for (let k = 0; k < 12; k++) {
      let score = 0;
      for (const s of [0, 2, 4, 7, 9]) score += c[(k + s) % 12];
      for (const s of [1, 3, 6, 8, 10]) score -= 0.5 * c[(k + s) % 12];
      if (score > bestScore) { bestScore = score; best = k; }
    }
    return [0, 2, 4, 7, 9].map((s) => (best + s) % 12);
  }
}

global.Music = Music;
})(typeof window !== 'undefined' ? window : globalThis);
