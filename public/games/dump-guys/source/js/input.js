// Unified input: keyboard + mouse (pointer lock), gamepad, touch.
export const Settings = {
  sens: 1,
  invertY: false,
  load() {
    try {
      const s = JSON.parse(localStorage.getItem('dumpguys.settings') || '{}');
      Object.assign(this, s);
    } catch (e) {}
  },
  save() {
    try {
      localStorage.setItem('dumpguys.settings', JSON.stringify({ sens: this.sens, invertY: this.invertY }));
    } catch (e) {}
  },
};

const keys = {};
let mouseDX = 0, mouseDY = 0, mouseL = false, mouseR = false;
const touch = { mx: 0, my: 0, jump: false, dive: false, grab: false, special: false, lookDX: 0, lookDY: 0 };
let prev = { jump: false, dive: false, special: false, pause: false };
export const InputState = {
  mx: 0, my: 0, jump: false, jumpP: false, diveP: false, grab: false, specialP: false,
  lookX: 0, lookY: 0, pauseP: false, usingPad: false, isTouch: false,
};
let canvasEl = null;
export let pointerLocked = false;

export function initInput(canvas, onAnyGesture) {
  canvasEl = canvas;
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    InputState.usingPad = false;
    onAnyGesture && onAnyGesture();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseL = mouseR = false; });
  canvas.addEventListener('mousedown', (e) => {
    onAnyGesture && onAnyGesture();
    if (!pointerLocked && canvas.requestPointerLock && !InputState.isTouch) {
      try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
    }
    if (e.button === 0) mouseL = true;
    if (e.button === 2) mouseR = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseL = false;
    if (e.button === 2) mouseR = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });
  window.addEventListener('mousemove', (e) => {
    if (pointerLocked) { mouseDX += e.movementX; mouseDY += e.movementY; }
  });
  // Drag-to-look fallback when pointer lock is unavailable
  let dragging = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && !pointerLocked) { dragging = true; lx = e.clientX; ly = e.clientY; }
  });
  window.addEventListener('pointermove', (e) => {
    if (dragging && !pointerLocked && e.pointerType === 'mouse') {
      mouseDX += (e.clientX - lx) * 1.2; mouseDY += (e.clientY - ly) * 1.2; lx = e.clientX; ly = e.clientY;
    }
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  initTouch(onAnyGesture);
}

export function releasePointer() {
  if (document.exitPointerLock && pointerLocked) document.exitPointerLock();
}

function initTouch(onAnyGesture) {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  InputState.isTouch = isTouch && matchMedia('(pointer: coarse)').matches;
  const ui = document.getElementById('touchUI');
  if (!ui) return;
  if (InputState.isTouch) ui.hidden = false;
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  let stickId = null, sx = 0, sy = 0;
  const R = 56;
  const zone = document.getElementById('stickZone');
  zone.addEventListener('touchstart', (e) => {
    onAnyGesture && onAnyGesture();
    const t = e.changedTouches[0];
    stickId = t.identifier; sx = t.clientX; sy = t.clientY;
    stick.style.left = sx - 70 + 'px'; stick.style.top = sy - 70 + 'px';
    stick.classList.add('on');
    e.preventDefault();
  }, { passive: false });
  zone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== stickId) continue;
      let dx = t.clientX - sx, dy = t.clientY - sy;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      touch.mx = dx / R; touch.my = -dy / R;
    }
    e.preventDefault();
  }, { passive: false });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== stickId) continue;
      stickId = null; touch.mx = touch.my = 0;
      knob.style.transform = ''; stick.classList.remove('on');
    }
  };
  zone.addEventListener('touchend', endStick);
  zone.addEventListener('touchcancel', endStick);

  // Look zone
  const look = document.getElementById('lookZone');
  let lookId = null, llx = 0, lly = 0;
  look.addEventListener('touchstart', (e) => {
    onAnyGesture && onAnyGesture();
    const t = e.changedTouches[0];
    lookId = t.identifier; llx = t.clientX; lly = t.clientY;
    e.preventDefault();
  }, { passive: false });
  look.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== lookId) continue;
      touch.lookDX += (t.clientX - llx) * 2.2; touch.lookDY += (t.clientY - lly) * 2.2;
      llx = t.clientX; lly = t.clientY;
    }
    e.preventDefault();
  }, { passive: false });
  const endLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
  look.addEventListener('touchend', endLook);
  look.addEventListener('touchcancel', endLook);

  for (const name of ['jump', 'dive', 'grab', 'special']) {
    const b = document.getElementById('tb_' + name);
    if (!b) continue;
    b.addEventListener('touchstart', (e) => { onAnyGesture && onAnyGesture(); touch[name] = true; b.classList.add('down'); e.preventDefault(); }, { passive: false });
    const up = (e) => { touch[name] = false; b.classList.remove('down'); e.preventDefault(); };
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('touchcancel', up, { passive: false });
  }
}

const dz = (v, d = 0.18) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

export function pollInput(dt) {
  let mx = 0, my = 0;
  if (keys.KeyW || keys.ArrowUp) my += 1;
  if (keys.KeyS || keys.ArrowDown) my -= 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  let jump = !!keys.Space;
  let dive = !!(keys.KeyE || keys.ControlLeft || keys.ControlRight || keys.KeyC || mouseR);
  let grab = !!(keys.ShiftLeft || keys.ShiftRight || mouseL);
  let special = !!(keys.KeyQ || keys.KeyF);
  let pause = !!(keys.Escape || keys.KeyP);
  let lookX = mouseDX * 0.0022 * Settings.sens;
  let lookY = mouseDY * 0.0022 * Settings.sens;
  mouseDX = mouseDY = 0;

  // Gamepad
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    const ax = dz(p.axes[0] || 0), ay = dz(p.axes[1] || 0);
    const rx = dz(p.axes[2] || 0, 0.15), ry = dz(p.axes[3] || 0, 0.15);
    const b = (i) => p.buttons[i] && p.buttons[i].pressed;
    if (ax || ay || rx || ry || p.buttons.some((x) => x.pressed)) InputState.usingPad = true;
    mx += ax; my -= ay;
    lookX += rx * 3.2 * dt * Settings.sens;
    lookY += ry * 2.4 * dt * Settings.sens;
    if (b(0)) jump = true;
    if (b(2) || b(1)) dive = true;
    if (b(5) || b(7) || b(4) || b(6)) grab = true;
    if (b(3)) special = true;
    if (b(9)) pause = true;
    if (b(12)) my = 1; if (b(13)) my = -1; if (b(14)) mx = -1; if (b(15)) mx = 1;
    break;
  }

  // Touch
  mx += touch.mx; my += touch.my;
  if (touch.jump) jump = true;
  if (touch.dive) dive = true;
  if (touch.grab) grab = true;
  if (touch.special) special = true;
  lookX += touch.lookDX * 0.0022 * Settings.sens;
  lookY += touch.lookDY * 0.0022 * Settings.sens;
  touch.lookDX = touch.lookDY = 0;

  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const S = InputState;
  S.mx = mx; S.my = my;
  S.jumpP = jump && !prev.jump;
  S.jump = jump;
  S.diveP = dive && !prev.dive;
  S.grab = grab;
  S.specialP = special && !prev.special;
  S.pauseP = pause && !prev.pause;
  S.lookX = lookX;
  S.lookY = (Settings.invertY ? -1 : 1) * lookY;
  prev = { jump, dive, special, pause };
  return S;
}
