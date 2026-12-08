import { Engine, BONUSES, UP, LEFT, DOWN, RIGHT, rev, HOP } from "./engine.js";
import { RarimanView, THEMES } from "./renderer.js?v=2";
import { Sound } from "./audio.js";
import { drawItemIcon } from "./textures.js";

const $ = (id) => document.getElementById(id);
const embedded = window.parent !== window;
const params = new URLSearchParams(location.search);
const capture = params.has("capture");
const POINT_CAP = 400;
const CAMERAS = ["arcade", "chase", "top"];

const sound = new Sound();
let engine = new Engine(1234);
let attract = true;
let runId = 0;
let sentPoints = -1;
let freeze = 0;
let feedbackTimer, toastTimer;
let cameraMode = "arcade";
let effects = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let muted = false;
let best = 0;
let lastHud = "";
let slowFrames = 0;
let stats = { bots: 0, bonuses: 0, hops: 0 };
let respawnPending = false;

try {
  muted = localStorage.getItem("rariman-muted") === "1";
  effects = localStorage.getItem("rariman-effects") === "0" ? false : effects;
  cameraMode = CAMERAS.includes(localStorage.getItem("rariman-camera")) ? localStorage.getItem("rariman-camera") : "arcade";
  best = Number(localStorage.getItem("rariman-best")) || 0;
} catch {
    /* storage unavailable (private mode) */
  }
sound.setMuted(muted);

const view = new RarimanView($("scene"), {
  onFallback: (msg) => {
    toast(msg);
    if (engine.phase === "play") pause();
  },
  onLightning: ({ near, delay }) => {
    if (!effects) return;
    flashScreen("storm");
    setTimeout(() => sound.thunder(near), delay * 1000);
  },
});
view.setEffects(effects);
view.setCamera(cameraMode);
view.attract = true;

// ---------------------------------------------------------------- attract mode
function startAttract() {
  attract = true;
  view.attract = true;
  engine = new Engine((Math.random() * 1e9) | 0);
  engine.auto = true;
  engine.newGame();
  engine.drain();
  view.setTheme(0);
  view.dotsChanged(engine);
  document.body.dataset.phase = "ready";
  sound.stopMusic();
  sound.frightStop();
  status();
}

// ---------------------------------------------------------------- run control
function startRun() {
  sound.ensure();
  sound.click();
  attract = false;
  view.attract = false;
  engine = new Engine((Math.random() * 1e9) | 0);
  engine.newGame();
  runId++;
  sentPoints = -1;
  stats = { bots: 0, bonuses: 0, hops: 0 };
  freeze = 0;
  view.setTheme(0);
  view.dotsChanged(engine);
  view.hero.dead = false;
  document.body.dataset.phase = "play";
  closeDialog();
  sound.intro();
  sound.startMusic(0);
  sound.setTempo(112);
  showFeedback("GET READY", `LEVEL 01 · ${THEMES[0].name}`, 2200);
  publishScore();
  status();
  renderHud(true);
}

function endRun(reason = "over") {
  const finalScore = engine.score;
  const isBest = finalScore > best;
  if (isBest) {
    best = finalScore;
    try {
      localStorage.setItem("rariman-best", String(best));
    } catch {
    /* storage unavailable (private mode) */
  }
  }
  publishScore(true);
  post({ channel: "rariman-run-end", version: 1, run: runId, score: finalScore, points: pointsFor(finalScore), level: engine.level, reason });
  sound.stopMusic();
  sound.frightStop();
  if (reason === "over") sound.gameOver();
  openDialog("over", isBest);
}

function pointsFor(score) {
  return Math.min(POINT_CAP, Math.floor(score / 100));
}

// ---------------------------------------------------------------- platform bridge
function post(message) {
  if (embedded) parent.postMessage(message, location.origin);
}
function publishScore(final = false) {
  if (attract) return;
  const points = pointsFor(engine.score);
  if (!final && points === sentPoints) return;
  sentPoints = points;
  post({ channel: "rariman-score", version: 1, run: runId, score: engine.score, points, level: engine.level, final });
}
function active() {
  return !attract && ["intro", "play", "dying", "clear"].includes(engine.phase);
}
function status() {
  post({ channel: "rariman-status", phase: attract ? "ready" : engine.phase, paused: engine.paused, active: active(), camera: cameraMode });
}

window.addEventListener("message", (e) => {
  if (!embedded || e.origin !== location.origin || e.source !== parent) return;
  const d = e.data;
  if (!d || d.channel !== "rariman-control") return;
  if (d.command === "pause") return togglePause();
  if (d.command === "camera") return cycleCamera();
  if (d.command === "hop") return d.pressed !== false && doHop();
  if (["up", "down", "left", "right"].includes(d.command) && d.pressed !== false) steerScreen(d.command);
});

// ---------------------------------------------------------------- input
const KEY = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };

function steerScreen(dir) {
  if (attract || engine.paused) return;
  const p = engine.player;
  if (cameraMode === "chase") {
    // relative steering: left/right turn from the droid's heading, down reverses
    const face = p.moving ? p.d : p.face;
    if (dir === "up") engine.steer(face);
    else if (dir === "down") engine.steer(rev(face));
    else if (dir === "left") engine.steer((face + 1) & 3);
    else engine.steer((face + 3) & 3);
  } else {
    engine.steer({ up: UP, left: LEFT, down: DOWN, right: RIGHT }[dir]);
  }
}

function doHop() {
  if (engine.hop()) stats.hops++;
}

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dialogOpen = !$("dialog").hidden;
  if (e.code === "Enter" && document.body.dataset.phase === "ready" && !dialogOpen) {
    e.preventDefault();
    return startRun();
  }
  if (e.code === "Escape" || e.code === "KeyP") {
    e.preventDefault();
    if (dialogOpen && dialogType === "pause") return resume();
    if (dialogOpen && dialogType === "help") return closeDialog();
    return togglePause();
  }
  if (e.code === "KeyC") return cycleCamera();
  if (e.code === "KeyM") return toggleSound();
  if (dialogOpen) return;
  if (KEY[e.code]) {
    e.preventDefault();
    if (!e.repeat || cameraMode !== "chase") steerScreen(KEY[e.code]);
  } else if (e.code === "Space") {
    e.preventDefault();
    doHop();
  }
});

// swipe anywhere on the stage
let swipe = null;
$("stage").addEventListener("pointerdown", (e) => {
  if (e.target.closest("button")) return;
  swipe = { x: e.clientX, y: e.clientY, t: performance.now(), done: false };
});
$("stage").addEventListener("pointermove", (e) => {
  if (!swipe || swipe.done) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (Math.hypot(dx, dy) < 22) return;
  swipe.done = true;
  steerScreen(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down");
});
$("stage").addEventListener("pointerup", (e) => {
  if (swipe && !swipe.done && performance.now() - swipe.t < 220 && e.pointerType === "touch" && !attract) {
    // quick tap = hop
    doHop();
  }
  swipe = null;
});

for (const btn of document.querySelectorAll("[data-command]")) {
  const cmd = btn.dataset.command;
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    btn.classList.add("pressed");
    if (cmd === "hop") doHop();
    else steerScreen(cmd);
  });
  const up = () => btn.classList.remove("pressed");
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("pointerleave", up);
}

// gamepad
let padPrev = {};
function pollPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && [...pads].find(Boolean);
  if (!gp) return;
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
  const b = (i) => gp.buttons[i]?.pressed;
  const now = {
    up: b(12) || ay < -0.6,
    down: b(13) || ay > 0.6,
    left: b(14) || ax < -0.6,
    right: b(15) || ax > 0.6,
    hop: b(0),
    start: b(9),
  };
  for (const k of ["up", "down", "left", "right"]) if (now[k] && !padPrev[k]) steerScreen(k);
  if (now.hop && !padPrev.hop) {
    if (attract) startRun();
    else doHop();
  }
  if (now.start && !padPrev.start) {
    if (attract) startRun();
    else togglePause();
  }
  padPrev = now;
}

// ---------------------------------------------------------------- top bar
function cycleCamera() {
  cameraMode = CAMERAS[(CAMERAS.indexOf(cameraMode) + 1) % CAMERAS.length];
  view.setCamera(cameraMode);
  $("camera").textContent = "VIEW · " + cameraMode.toUpperCase();
  try {
    localStorage.setItem("rariman-camera", cameraMode);
  } catch {
    /* storage unavailable (private mode) */
  }
  toast(cameraMode === "chase" ? "Chase view: left and right turn the droid, down turns back." : cameraMode === "top" ? "Top view: the whole grid at once." : "Arcade view.");
  status();
}
function toggleSound() {
  muted = !muted;
  sound.setMuted(muted);
  if (!muted) {
    sound.ensure();
    if (!attract) sound.startMusic(view.themeIndex);
  }
  $("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("sound").setAttribute("aria-pressed", String(!muted));
  try {
    localStorage.setItem("rariman-muted", muted ? "1" : "0");
  } catch {
    /* storage unavailable (private mode) */
  }
}
function toggleEffects() {
  effects = !effects;
  view.setEffects(effects);
  $("effects").textContent = effects ? "FX · FULL" : "FX · LITE";
  $("effects").setAttribute("aria-pressed", String(effects));
  try {
    localStorage.setItem("rariman-effects", effects ? "1" : "0");
  } catch {
    /* storage unavailable (private mode) */
  }
}
$("camera").textContent = "VIEW · " + cameraMode.toUpperCase();
$("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
$("effects").textContent = effects ? "FX · FULL" : "FX · LITE";
$("camera").addEventListener("click", cycleCamera);
$("sound").addEventListener("click", toggleSound);
$("effects").addEventListener("click", toggleEffects);
$("pause").addEventListener("click", togglePause);
$("start").addEventListener("click", startRun);
$("how").addEventListener("click", () => openDialog("help"));

// ---------------------------------------------------------------- dialogs
let dialogType = "";
function openDialog(type, flag) {
  dialogType = type;
  const d = $("dialog");
  const main = $("dialog-main"), second = $("dialog-secondary");
  $("end-stats").innerHTML = "";
  second.hidden = false;
  if (type === "pause") {
    $("dialog-kicker").textContent = "PAUSED";
    $("dialog-title").textContent = "Take a breath.";
    $("dialog-copy").innerHTML = `<p>Score ${engine.score.toLocaleString("en-US")} · level ${engine.level}. The bots will wait.</p>`;
    main.textContent = "RESUME ↗";
    second.textContent = "END RUN";
  } else if (type === "over") {
    $("dialog-kicker").textContent = flag ? "NEW PERSONAL BEST" : "DROID OFFLINE";
    $("dialog-title").textContent = flag ? "Grid record." : "Run complete.";
    $("dialog-copy").innerHTML = `<p>${pointsFor(engine.score)} Rarible points from this run${embedded ? " have been added." : "."}</p>`;
    $("end-stats").innerHTML = `<div class="end-grid"><div><label>SCORE</label><b>${engine.score.toLocaleString("en-US")}</b></div><div><label>LEVEL</label><b>${engine.level}</b></div><div><label>BOTS DOWN</label><b>${stats.bots}</b></div></div>`;
    main.textContent = "PLAY AGAIN ↗";
    second.textContent = "BACK TO MENU";
  } else {
    $("dialog-kicker").textContent = "HOW TO PLAY";
    $("dialog-title").textContent = "Clear the grid.";
    $("dialog-copy").innerHTML = `<div class="help-lines">
      <p><b>Steer</b> with the arrow keys or WASD. On a phone, swipe or use the pad. Turns are buffered, so press early for a corner.</p>
      <p><b>Data bits</b> pay 10. Collect them all to clear the level. Each level speeds up and moves to a new zone.</p>
      <p><b>Volt cores</b> pay 50 and knock every bot offline for a few seconds. Catch offline bots for 200, 400, 800 and 1,600.</p>
      <p><b>Hop</b> with Space or a quick tap. You clear a bot's head while airborne. It recharges in ${HOP.cooldown} seconds.</p>
      <p><b>Drops</b> appear under the bot house twice per level. <b>Warp tunnels</b> on the middle row take you to the other side.</p>
      <p><i style="background:#ff2d55"></i>Rugpull hunts you. <i style="background:#a66bff"></i>Frontrunner cuts you off. <i style="background:#2bffa6"></i>Sandwich flanks with Rugpull. <i style="background:#e9eef7"></i>Paperhands loses nerve up close.</p>
      <p><b>C</b> changes the camera. Chase view steers relative to the droid.</p>
      <p>Every 100 score is 1 Rarible point, up to ${POINT_CAP} a run. A new droid every 10,000.</p></div>`;
    main.textContent = attract ? "START RUN ↗" : "BACK TO THE GRID ↗";
    second.hidden = true;
  }
  d.hidden = false;
  main.focus();
}
function closeDialog() {
  $("dialog").hidden = true;
  dialogType = "";
}
$("dialog-main").addEventListener("click", () => {
  if (dialogType === "pause") resume();
  else if (dialogType === "over") startRun();
  else if (attract) {
    closeDialog();
    startRun();
  } else closeDialog();
});
$("dialog-secondary").addEventListener("click", () => {
  if (dialogType === "pause") {
    closeDialog();
    engine.paused = false;
    endRun("quit");
  } else if (dialogType === "over") {
    closeDialog();
    startAttract();
  } else closeDialog();
});

function pause() {
  if (attract || engine.paused || !active()) return;
  engine.paused = true;
  sound.frightStop();
  sound.stopMusic();
  openDialog("pause");
  status();
}
function resume() {
  closeDialog();
  engine.paused = false;
  sound.ensure();
  sound.startMusic(view.themeIndex);
  if (engine.frightTime > 0) sound.frightStart(engine.frightTime);
  status();
}
function togglePause() {
  if (engine.paused) resume();
  else pause();
}
window.addEventListener("blur", () => {
  if (!embedded && active() && !engine.paused) pause();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (active() && !engine.paused) pause();
    sound.suspend();
  }
});

// ---------------------------------------------------------------- feedback
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}
function showFeedback(title, small = "", ms = 1400) {
  const f = $("feedback");
  f.innerHTML = `${title}${small ? `<small>${small}</small>` : ""}`;
  f.classList.add("show");
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => f.classList.remove("show"), ms);
  $("accessible-state").textContent = `${title} ${small}`;
}
function flashScreen(kind, color) {
  const f = $("flash");
  f.className = "";
  if (color) f.style.setProperty("--flash", color);
  requestAnimationFrame(() => {
    f.className = kind;
  });
}
function popup(x, y, text, color = "#fff", small = "") {
  if (!effects && !small) return;
  const s = view.toScreen(x, y, 1);
  if (!s.visible) return;
  const el = document.createElement("div");
  el.className = "pop";
  el.style.left = s.x + "px";
  el.style.top = s.y + "px";
  el.style.setProperty("--c", color);
  el.innerHTML = `${text}${small ? `<small>${small}</small>` : ""}`;
  $("popups").appendChild(el);
  setTimeout(() => el.remove(), 1150);
}
const hexCss = (n) => "#" + n.toString(16).padStart(6, "0");

// ---------------------------------------------------------------- events
function handleEvents() {
  for (const ev of engine.drain()) {
    view.handle(ev, engine);
    if (attract) continue;
    switch (ev.type) {
      case "dot":
        sound.bit();
        break;
      case "core":
        sound.core();
        flashScreen("go", "#f3ff45");
        break;
      case "fright":
        sound.frightStart(ev.time);
        showFeedback("OVERDRIVE", "BOTS OFFLINE", 1000);
        break;
      case "frightEnd":
        sound.frightStop();
        break;
      case "botEaten":
        stats.bots++;
        sound.botDown(Math.log2(ev.value / 200));
        popup(ev.x, ev.y, `+${ev.value}`, hexCss(ev.color));
        freeze = 0.42;
        break;
      case "vault":
        sound.vault();
        popup(ev.x, ev.y, "+20", "#ffffff", "VAULT");
        break;
      case "hop":
        sound.hop();
        break;
      case "bonusSpawn":
        sound.bonusSpawn();
        toast(`${ev.name} dropped under the bot house.`);
        break;
      case "bonusEat":
        stats.bonuses++;
        sound.bonusEat();
        popup(ev.x, ev.y, `+${ev.value.toLocaleString("en-US")}`, "#f3ff45", ev.name.toUpperCase());
        break;
      case "extraLife":
        sound.extraLife();
        showFeedback("EXTRA DROID", "", 1300);
        break;
      case "warp":
        sound.warp();
        break;
      case "death":
        sound.frightStop();
        sound.stopMusic();
        sound.death();
        flashScreen("hurt", "#ff2d55");
        respawnPending = engine.lives > 0;
        document.body.classList.add("glitch");
        setTimeout(() => document.body.classList.remove("glitch"), 520);
        break;
      case "clear":
        sound.frightStop();
        sound.stopMusic();
        sound.clear();
        showFeedback("GRID CLEAR", `LEVEL ${String(engine.level).padStart(2, "0")} COMPLETE`, 2400);
        break;
      case "level": {
        const th = THEMES[(engine.level - 1) % THEMES.length];
        document.documentElement.style.setProperty("--accent", hexCss(th.edge));
        showFeedback(`LEVEL ${String(engine.level).padStart(2, "0")}`, th.name, 1900);
        sound.startMusic(engine.level - 1);
        sound.setTempo(Math.min(150, 112 + (engine.level - 1) * 6));
        break;
      }
      case "phase":
        if (ev.phase === "intro" && respawnPending) {
          respawnPending = false;
          showFeedback("READY", `${engine.lives} ${engine.lives === 1 ? "DROID" : "DROIDS"} LEFT`, 1500);
          sound.startMusic(view.themeIndex);
        }
        if (ev.phase === "over") endRun("over");
        status();
        break;
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------- hud
function pad(n, w) {
  return String(n).padStart(w, "0");
}
function renderHud(force = false) {
  if (attract) return;
  const e = engine;
  const fright = e.frightTime > 0;
  const key = [e.score, e.level, e.dotsLeft, e.lives, e.mode, fright, Math.round(e.frightTime * 10), Math.round(e.player.hopCd * 10), e.bonusSpawns].join("|");
  if (!force && key === lastHud) return;
  lastHud = key;
  $("score").textContent = pad(e.score, 6);
  $("best").textContent = Math.max(best, e.score).toLocaleString("en-US");
  $("level").textContent = pad(e.level, 2);
  $("bits").textContent = pad(e.dotsLeft, 3);
  $("zone").textContent = THEMES[(e.level - 1) % THEMES.length].name;
  $("earned").textContent = String(pointsFor(e.score));
  const lives = $("lives");
  if (lives.childElementCount !== Math.max(0, e.lives)) lives.innerHTML = "<i></i>".repeat(Math.max(0, e.lives));
  const panel = document.querySelector(".mode-panel");
  panel.classList.toggle("fright", fright);
  panel.classList.toggle("chase", !fright && e.mode === "chase");
  $("mode").textContent = fright ? "OFFLINE" : e.mode === "chase" ? "CHASE" : "SCATTER";
  const span = fright ? e.tune.fright : e.tune.schedule[e.modeIndex];
  const left = fright ? e.frightTime : e.modeTime;
  $("mode-meter").style.transform = `scaleX(${Number.isFinite(span) && span > 0 ? Math.max(0, Math.min(1, left / span)) : 1})`;
  const cd = e.player.hopCd;
  $("hop-meter").style.transform = `scaleX(${1 - cd / HOP.cooldown})`;
  $("hop-note").textContent = e.player.hop > 0 ? "AIRBORNE" : cd > 0 ? `RECHARGING ${cd.toFixed(1)}s` : "READY";
  const nextBonus = BONUSES[Math.min(e.level - 1 + e.bonusSpawns, BONUSES.length - 1)];
  if ($("bonus-name").dataset.id !== nextBonus.id) {
    $("bonus-name").dataset.id = nextBonus.id;
    $("bonus-name").textContent = `${nextBonus.name.toUpperCase()} · ${nextBonus.value.toLocaleString("en-US")}`;
    const c = $("bonus-icon").getContext("2d");
    c.clearRect(0, 0, 96, 96);
    c.save();
    c.translate(48, 48);
    drawItemIcon(c, nextBonus.id, 34);
    c.restore();
  }
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  // rAF timestamps can precede the startup clock reading: never let time run backwards
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  tick(dt);
  requestAnimationFrame(frame);
}

function tick(dt, draw = true) {
  pollPad();
  if (freeze > 0) {
    freeze -= dt;
    view.update(engine, dt * 0.15);
  } else {
    engine.update(dt);
    handleEvents();
    if (attract && engine.phase === "over") startAttract();
    view.update(engine, dt);
  }
  if (engine.frightTime > 0 && engine.frightTime < 2 && !attract) sound.frightFlash();
  if (!attract) {
    renderHud();
    publishScore();
  }
  if (draw) view.render();
  // automatic quality fallback on slow devices
  if (!capture && effects && dt > 1 / 32) {
    if (++slowFrames > 150) {
      toggleEffects();
      toast("Switched to FX lite for a smoother run.");
      slowFrames = 0;
    }
  } else slowFrames = Math.max(0, slowFrames - 1);
}

// ---------------------------------------------------------------- boot
startAttract();
view.snapCamera(engine);
if (view.fallback) {
  $("start").disabled = true;
  toast("Rariman needs WebGL. Try a current browser.");
}

if (capture) {
  // deterministic stepping for promo capture: window.__rariman.step(dt)
  window.__rariman = {
    view,
    get engine() {
      return engine;
    },
    play(seed = 7) {
      attract = false;
      view.attract = false;
      engine = new Engine(seed);
      engine.auto = true;
      engine.newGame();
      view.setTheme(0);
      view.dotsChanged(engine);
      document.body.dataset.phase = "play";
    },
    menu() {
      startAttract();
    },
    setLevel(level) {
      engine.level = level;
      engine.newLevel();
      view.setTheme(level - 1);
      view.dotsChanged(engine);
    },
    camera(mode) {
      cameraMode = mode;
      view.setCamera(mode);
    },
    step(dt = 1 / 30) {
      tick(dt);
    },
    advance(seconds, dt = 1 / 30) {
      for (let t = 0; t < seconds; t += dt) tick(dt, false);
    },
    render() {
      view.render();
    },
  };
} else {
  if (params.has("debug")) window.__rarimanDebug = { view, get engine() { return engine; } };
  requestAnimationFrame(frame);
}
