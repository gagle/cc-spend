// Procedural WebAudio: filtered-noise wind that follows speed and gusts, chain whir while pedaling,
// freewheel ticks while coasting. Starts on the first user gesture (browser autoplay policy).

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.tickPhase = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Pink-ish noise buffer.
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
    const noise = () => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = Math.random();
      src.start(0, Math.random() * 2);
      return src;
    };

    // Wind: low rumble + airy whistle layer.
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise().connect(this.windFilter).connect(this.windGain).connect(this.master);

    this.whistleFilter = ctx.createBiquadFilter();
    this.whistleFilter.type = 'bandpass';
    this.whistleFilter.frequency.value = 1800;
    this.whistleFilter.Q.value = 6;
    this.whistleGain = ctx.createGain();
    this.whistleGain.gain.value = 0;
    noise().connect(this.whistleFilter).connect(this.whistleGain).connect(this.master);

    // Chain whir.
    this.chainFilter = ctx.createBiquadFilter();
    this.chainFilter.type = 'bandpass';
    this.chainFilter.frequency.value = 2600;
    this.chainFilter.Q.value = 2.5;
    this.chainGain = ctx.createGain();
    this.chainGain.gain.value = 0;
    noise().connect(this.chainFilter).connect(this.chainGain).connect(this.master);

    // Tyre roll on asphalt / gravel.
    this.rollFilter = ctx.createBiquadFilter();
    this.rollFilter.type = 'lowpass';
    this.rollFilter.frequency.value = 300;
    this.rollGain = ctx.createGain();
    this.rollGain.gain.value = 0;
    noise().connect(this.rollFilter).connect(this.rollGain).connect(this.master);

    // Click buffer for freewheel pawls and chain link engagement.
    const clickLen = Math.floor(ctx.sampleRate * 0.006);
    this.clickBuf = ctx.createBuffer(1, clickLen, ctx.sampleRate);
    const cd = this.clickBuf.getChannelData(0);
    for (let i = 0; i < clickLen; i++) cd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (clickLen * 0.15));
    this.clickFilter = ctx.createBiquadFilter();
    this.clickFilter.type = 'highpass';
    this.clickFilter.frequency.value = 2500;
    this.clickGain = ctx.createGain();
    this.clickGain.gain.value = 0.5;
    this.clickFilter.connect(this.clickGain).connect(this.master);
    this.nextClick = 0;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  click(time, gain) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.clickBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.clickFilter);
    src.start(time);
  }

  // speed m/s, wheelRate rad/s, crankRate rad/s, wind 0..1.5, offRoad bool
  update(dt, { speed, wheelRate, crankRate, pedaling, wind, offRoad }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const k = Math.min(1, speed / 12);
    this.windGain.gain.setTargetAtTime(0.05 + k * 0.35 + wind * 0.08, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(280 + k * 900 + wind * 200, t, 0.3);
    this.whistleGain.gain.setTargetAtTime(Math.max(0, k - 0.35) * 0.08 + wind * 0.01, t, 0.3);
    this.whistleFilter.frequency.setTargetAtTime(1400 + k * 1200 + Math.sin(t * 0.7) * 300, t, 0.4);

    const cadence = Math.abs(crankRate) / (Math.PI * 2);
    this.chainGain.gain.setTargetAtTime(pedaling ? Math.min(0.12, cadence * 0.08) : 0, t, 0.08);
    this.chainFilter.frequency.setTargetAtTime(1800 + cadence * 900, t, 0.1);
    this.rollGain.gain.setTargetAtTime(k * (offRoad ? 0.5 : 0.22), t, 0.15);
    this.rollFilter.frequency.setTargetAtTime(offRoad ? 900 : 350, t, 0.2);

    // Clicks: chain link engagement while pedaling (subtle), freewheel ticks while coasting (clear).
    const rate = pedaling
      ? cadence * 40 * 0.25 // a fraction of 40 teeth per revolution, as audible rattle
      : (Math.abs(wheelRate) / (Math.PI * 2)) * 18;
    if (rate > 0.5 && speed > 0.3) {
      if (this.nextClick < t) this.nextClick = t + 0.01;
      const horizon = t + 0.1;
      let n = 0;
      while (this.nextClick < horizon && n < 40) {
        this.click(this.nextClick, pedaling ? 0.12 : 0.35);
        this.nextClick += (1 / rate) * (0.9 + Math.random() * 0.2);
        n++;
      }
    } else {
      this.nextClick = 0;
    }
  }
}
