// Heads-up display: speed, distance, FPS, time of day and camera mode; loading screen progress.
const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.el = {
      speed: $('hud-speed'),
      distance: $('hud-distance'),
      fps: $('hud-fps'),
      time: $('hud-time'),
      camera: $('hud-camera'),
    };
    this.frames = 0;
    this.acc = 0;
    this.fps = 0;
    this.textAcc = 0;
  }

  update(dt, { speed, distance, timeLabel, cameraMode }) {
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.5) {
      this.fps = Math.round(this.frames / this.acc);
      this.frames = 0;
      this.acc = 0;
      this.el.fps.textContent = String(this.fps);
      this.el.fps.style.color = this.fps >= 55 ? '#8ef08e' : this.fps >= 30 ? '#ffd166' : '#ff6b6b';
    }
    this.textAcc += dt;
    if (this.textAcc >= 0.1) {
      this.textAcc = 0;
      this.el.speed.textContent = (speed * 3.6).toFixed(1);
      this.el.distance.textContent = (distance / 1000).toFixed(2);
      this.el.time.textContent = timeLabel;
      this.el.camera.textContent = cameraMode === 'chase' ? 'Chase' : 'Orbit';
    }
  }
}

export function setLoading(progress, text) {
  const fill = $('loading-fill');
  if (fill) fill.style.width = `${Math.round(progress * 100)}%`;
  if (text) $('loading-text').textContent = text;
}

export function hideLoading() {
  $('loading').classList.add('hidden');
}

export function showError(err) {
  const t = $('loading-text');
  if (t) {
    t.textContent = `Error: ${err && err.message ? err.message : err}`;
    t.style.color = '#ff8080';
  }
}
