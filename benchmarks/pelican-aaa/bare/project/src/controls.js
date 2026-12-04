// Input: keyboard (W/S speed, A/D steer, C camera) and the on-screen sliders, quality select and mute button.
const $ = (id) => document.getElementById(id);

export class Controls {
  constructor({ onCamera, onQuality, onMute, onTime, onFirstInteraction }) {
    this.keys = new Set();
    this.ui = {
      speed: $('speed-slider'),
      speedValue: $('speed-value'),
      time: $('time-slider'),
      timeValue: $('time-value'),
      quality: $('quality-select'),
      mute: $('mute-button'),
    };
    this.targetKmh = parseFloat(this.ui.speed.value);
    this.timeDragging = false;
    let interacted = false;
    const first = () => {
      if (!interacted) {
        interacted = true;
        onFirstInteraction?.();
      }
    };

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC'].includes(e.code)) return;
        e.target.blur();
      }
      first();
      this.keys.add(e.code);
      if (e.code === 'KeyC' && !e.repeat) onCamera?.();
      if (e.code === 'KeyM' && !e.repeat) this.ui.mute.click();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('pointerdown', first);

    this.ui.speed.addEventListener('input', () => {
      this.targetKmh = parseFloat(this.ui.speed.value);
      this.refreshSpeedLabel();
    });
    this.ui.time.addEventListener('input', () => onTime?.(parseFloat(this.ui.time.value)));
    this.ui.time.addEventListener('pointerdown', () => (this.timeDragging = true));
    window.addEventListener('pointerup', () => (this.timeDragging = false));
    this.ui.quality.addEventListener('change', () => {
      onQuality?.(this.ui.quality.value);
      this.ui.quality.blur();
    });
    this.ui.mute.addEventListener('click', () => {
      first();
      const muted = onMute?.();
      this.ui.mute.textContent = muted ? 'Unmute' : 'Mute';
      this.ui.mute.classList.toggle('active', !!muted);
      this.ui.mute.blur();
    });
    this.refreshSpeedLabel();
  }

  refreshSpeedLabel() {
    this.ui.speedValue.textContent = `${this.targetKmh.toFixed(0)} km/h`;
  }

  update(dt) {
    const max = parseFloat(this.ui.speed.max);
    let changed = false;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
      this.targetKmh = Math.min(max, this.targetKmh + 14 * dt);
      changed = true;
    }
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
      this.targetKmh = Math.max(0, this.targetKmh - 20 * dt);
      changed = true;
    }
    if (changed) {
      this.ui.speed.value = String(this.targetKmh);
      this.refreshSpeedLabel();
    }
  }

  get braking() {
    return this.keys.has('KeyS') || this.keys.has('ArrowDown');
  }

  get steer() {
    let s = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s -= 1;
    return s;
  }

  get targetSpeed() {
    return this.targetKmh / 3.6;
  }

  setTimeDisplay(hours, label) {
    if (!this.timeDragging) this.ui.time.value = String(hours);
    this.ui.timeValue.textContent = label;
  }

  setQuality(name) {
    this.ui.quality.value = name;
  }
}
