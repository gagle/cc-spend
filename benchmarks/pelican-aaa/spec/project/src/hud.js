import { getQuality, PRESETS } from './quality.js';

const fmtTime = (h) => {
  const hh = Math.floor(h) % 24;
  const mm = Math.floor((h - Math.floor(h)) * 60 + 1e-6);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};
const fmtDist = (m) => (m < 1000 ? `${m.toFixed(m < 100 ? 1 : 0)} m` : `${(m / 1000).toFixed(2)} km`);

function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}

/**
 * HUD (speed, distance, FPS) + glass UI panel (D3).
 * handlers: onSpeed(mps), onTime(hours), onQuality(name), onMute(muted).
 */
export function createHUD({ onSpeed, onTime, onQuality, onMute } = {}, { maxSpeed = 12, hours = 16.5 } = {}) {
  const hud = document.getElementById('hud');
  const ui = document.getElementById('ui');
  hud.textContent = '';
  ui.textContent = '';
  hud.className = 'glass hud';
  ui.className = 'glass panel';

  // ---- HUD readouts ----
  const stat = (label, unit) => {
    const value = el('span', { className: 'v', textContent: '0' });
    const row = el('div', { className: 'stat' }, [
      el('span', { className: 'k', textContent: label }), value, el('span', { className: 'u', textContent: unit }),
    ]);
    hud.append(row);
    return value;
  };
  const speedV = stat('Speed', 'km/h');
  const distV = stat('Distance', '');
  const fpsV = stat('FPS', '');

  // ---- Panel ----
  const range = (id, min, max, step, value) => el('input', { id, type: 'range', min, max, step, value });
  const speedIn = range('ui-speed', 0, maxSpeed, 0.1, 6);
  const speedL = el('output', { htmlFor: 'ui-speed', className: 'out' });
  const timeIn = range('ui-time', 0, 24, 0.1, hours);
  const timeL = el('output', { htmlFor: 'ui-time', className: 'out' });
  const qualIn = el('select', { id: 'ui-quality' }, Object.keys(PRESETS).map((n) => el('option', { value: n, textContent: n })));
  qualIn.value = getQuality().name;
  const muteBtn = el('button', { id: 'ui-mute', type: 'button', textContent: 'Mute' });
  let muted = false;

  const row = (label, input, out) => el('label', { className: 'row' }, [el('span', { className: 'k', textContent: label }), input, out || '']);
  ui.append(
    el('div', { className: 'title', textContent: 'Pelican Ride' }),
    row('Speed', speedIn, speedL),
    row('Time', timeIn, timeL),
    row('Quality', qualIn),
    el('div', { className: 'row' }, [muteBtn]),
    el('div', { className: 'hint', textContent: 'W/S speed · A/D steer · C camera' }),
  );

  const showSpeed = (v) => { speedL.value = `${(v * 3.6).toFixed(0)} km/h`; };
  const showTime = (h) => { timeL.value = fmtTime(h); };
  showSpeed(Number(speedIn.value));
  showTime(hours);

  speedIn.addEventListener('input', () => { const v = Number(speedIn.value); showSpeed(v); onSpeed?.(v); });
  timeIn.addEventListener('input', () => { const h = Number(timeIn.value); showTime(h); onTime?.(h); });
  qualIn.addEventListener('change', () => { onQuality?.(qualIn.value); qualIn.blur(); });
  muteBtn.addEventListener('click', () => {
    muted = !muted;
    muteBtn.textContent = muted ? 'Unmute' : 'Mute';
    muteBtn.setAttribute('aria-pressed', String(muted));
    onMute?.(muted);
    muteBtn.blur();
  });
  // Sliders keep focus after a drag; release it so W/S/A/D reach the game.
  for (const r of [speedIn, timeIn]) r.addEventListener('change', () => r.blur());

  // DOM writes throttled to 5 Hz; FPS = frames over the last ~1 s of real time.
  let frames = 0, fpsT0 = performance.now(), fps = 0, lastDom = 0;
  function update({ speed = 0, distance = 0 } = {}) {
    frames++;
    const now = performance.now();
    if (now - fpsT0 >= 1000) { fps = (frames * 1000) / (now - fpsT0); frames = 0; fpsT0 = now; }
    if (now - lastDom < 200) return;
    lastDom = now;
    speedV.textContent = (speed * 3.6).toFixed(1);
    distV.textContent = fmtDist(distance);
    fpsV.textContent = fps ? fps.toFixed(0) : '–';
  }

  return {
    update,
    setSpeed(v) {
      if (document.activeElement === speedIn) return;
      if (Math.abs(Number(speedIn.value) - v) < 0.05) return;
      speedIn.value = v.toFixed(1);
      showSpeed(v);
    },
    setTime(h) { timeIn.value = String(h); showTime(h); },
    setQuality(name) { qualIn.value = name; },
  };
}
