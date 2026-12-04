// Procedural WebAudio (D11, V4): no audio files. The AudioContext is made only in start(),
// which main.js calls from the first keydown/pointerdown (autoplay policy).

const LOOKAHEAD = 0.12;   // s of ticks scheduled ahead of currentTime
const MASTER = 0.8;

function noiseBuffer(ctx, seconds) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = 0x2545f491;
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    d[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }
  return buf;
}

export function createAudio() {
  let ctx = null;
  let master, windFilter, windGain, gustDepth, noise, tickBus;
  let muted = false;
  let nextChain = 0, nextFree = 0;
  let speed = 0, cadence = 0, coasting = false;

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    noise = noiseBuffer(ctx, 2);

    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    master.connect(comp).connect(ctx.destination);

    // Wind: looped white noise → band-pass → gain; slow LFO adds gusts.
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 300;
    windFilter.Q.value = 0.8;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    src.connect(windFilter).connect(windGain).connect(master);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.047;
    gustDepth = ctx.createGain();
    gustDepth.gain.value = 0;
    lfo.connect(gustDepth);
    lfo2.connect(gustDepth);
    gustDepth.connect(windGain.gain);
    src.start();
    lfo.start();
    lfo2.start();

    // Chain/freewheel ticks: high-passed noise bursts.
    tickBus = ctx.createBiquadFilter();
    tickBus.type = 'highpass';
    tickBus.frequency.value = 2400;
    tickBus.connect(master);
    nextChain = nextFree = ctx.currentTime + 0.05;
    return true;
  }

  function tick(t, level, dur) {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(g).connect(tickBus);
    s.start(t, Math.random() * 1.9, dur + 0.01);
  }

  function schedule() {
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    // Pedalling: 2 chain clicks per crank revolution (cadence in rev/s).
    if (!coasting && cadence > 0.05 && speed > 0.3) {
      const period = 1 / (cadence * 2);
      if (nextChain < now) nextChain = now + 0.01;
      while (nextChain < horizon) {
        tick(nextChain, 0.09 + 0.05 * Math.random(), 0.035);
        nextChain += period * (0.97 + 0.06 * Math.random());
      }
    } else {
      nextChain = now;
    }
    // Freewheel: pawl ticks while coasting (speed falls to a lower target).
    if (coasting && speed > 0.3) {
      const rate = Math.min(28, (speed / 0.34 / (Math.PI * 2)) * 18); // ~18 pawl clicks per wheel rev
      const period = 1 / rate;
      if (nextFree < now) nextFree = now + 0.01;
      while (nextFree < horizon) {
        tick(nextFree, 0.05, 0.012);
        nextFree += period;
      }
    } else {
      nextFree = now;
    }
  }

  return {
    /** Call from a user gesture. Safe to call many times. */
    start() {
      if (!ctx && !build()) return;
      if (ctx.state === 'suspended') ctx.resume();
    },
    get started() { return !!ctx; },
    /** speed m/s, cadence crank rev/s, coasting = speed above target (extra, additive to D3). */
    update({ speed: sp = 0, cadence: cd = 0, coasting: co = false } = {}) {
      speed = sp; cadence = cd; coasting = co;
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const k = Math.min(1, sp / 12);
      windFilter.frequency.setTargetAtTime(260 + 900 * k, t, 0.3);
      const base = 0.015 + 0.22 * k * k;
      windGain.gain.setTargetAtTime(base, t, 0.4);
      gustDepth.gain.setTargetAtTime(base * 0.35, t, 0.5); // 2 LFOs → ±70 % of base, gain stays > 0
      schedule();
    },
    setMuted(b) {
      muted = !!b;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.05);
    },
    get muted() { return muted; },
  };
}
