import { Match, MATCH_TIME, SCORE } from "./engine.js?v=2";
import { TEAMS, teamById } from "./teams.js";
import { DodgeView } from "./renderer.js?v=2";
import { Sound } from "./audio.js";
import { portrait, hex } from "./textures.js";

const $ = (id) => document.getElementById(id);
const embedded = window.parent !== window;
const params = new URLSearchParams(location.search);
const capture = params.has("capture");
const POINT_CAP = 400;
const CH = "volt-dodge";
const SUPER_COLOR = { lance: "#f3ff45", split: "#ff4fd8", crusher: "#ff8a1f", comet: "#9ff3ff", phase: "#a66bff", nova: "#ff5a1f" };

const sound = new Sound();
const view = new DodgeView($("scene"), { onFallback: (m) => toast(m) });
let match = null;
let attract = true;
let runId = 0;
let sentPoints = -1;
let effects = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let muted = false;
let best = 0;
let slowFrames = 0;
let toastTimer, feedbackTimer;
let dialogType = "";
const cup = { team: null, rung: 0, order: [], total: 0, active: false };

try {
  muted = localStorage.getItem("voltdodge-muted") === "1";
  effects = localStorage.getItem("voltdodge-effects") === "0" ? false : effects;
  best = Number(localStorage.getItem("voltdodge-best")) || 0;
} catch {
  /* storage unavailable */
}
sound.setMuted(muted);
view.setEffects(effects);

// ---------------------------------------------------------------- screens
function screen(name) {
  document.body.dataset.screen = name;
  status();
}

function startAttract() {
  attract = true;
  cup.active = false;
  const a = Math.floor(Math.random() * 6);
  const b = (a + 1 + Math.floor(Math.random() * 5)) % 6;
  match = new Match({ teams: [TEAMS[a].id, TEAMS[b].id], human: null, rung: 4, seed: (Math.random() * 1e9) | 0 });
  match.phaseTimer = 0.2;
  view.attract = true;
  view.load(match);
  sound.stopMusic();
  screen("title");
}

function showSelect() {
  sound.ensure();
  sound.ui();
  const box = $("teams");
  box.innerHTML = "";
  for (const t of TEAMS) {
    const cap = t.players[0];
    const avg = (k) => t.players.reduce((a, p) => a + p[k], 0) / 4;
    const btn = document.createElement("button");
    btn.className = "team";
    btn.style.setProperty("--tc", hex(t.color));
    btn.innerHTML = `<span class="pt"></span><span><b>${t.name}</b><span class="sup">SUPER · ${t.super.name}</span><small>${t.super.copy}</small>
      <span class="bars"><span>SPEED</span><i style="--v:${((avg("spd") - 5.5) / 2) * 100}%"></i><span>POWER</span><i style="--v:${((avg("pow") - 0.9) / 0.5) * 100}%"></i><span>CATCH</span><i style="--v:${avg("cat") * 110}%"></i><span>HEALTH</span><i style="--v:${((avg("hp") - 50) / 26) * 100}%"></i></span>
      <span class="roster"></span></span>`;
    btn.querySelector(".pt").appendChild(clone(portrait(t, cap, 192)));
    for (const p of t.players.slice(1)) btn.querySelector(".roster").appendChild(clone(portrait(t, p, 96)));
    btn.addEventListener("click", () => pickTeam(t.id));
    box.appendChild(btn);
  }
  screen("select");
  box.querySelector("button")?.focus();
}

function clone(src) {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}

function pickTeam(id) {
  sound.ui();
  runId++;
  sentPoints = -1;
  cup.team = id;
  cup.rung = 0;
  cup.total = 0;
  cup.active = true;
  // opponents in a fixed order of rising strength, skipping your own team
  const order = ["glacier", "prism", "orbit", "void", "solar", "volts"].filter((t) => t !== id);
  cup.order = order.slice(0, 5);
  showLadder();
}

function showLadder() {
  const box = $("rungs");
  box.innerHTML = "";
  cup.order.forEach((id, i) => {
    const t = teamById(id);
    const d = document.createElement("div");
    d.className = "rung" + (i < cup.rung ? " done" : i === cup.rung ? " next" : "");
    d.style.setProperty("--tc", hex(t.color));
    d.appendChild(clone(portrait(t, t.players[0], 160)));
    d.insertAdjacentHTML("beforeend", `<b>${t.short}</b><small>MATCH ${i + 1} · ${t.arena}</small>`);
    box.appendChild(d);
  });
  const opp = teamById(cup.order[cup.rung]);
  $("ladder-kicker").textContent = `VOLT CUP · MATCH ${cup.rung + 1} OF 5`;
  $("ladder-title").textContent = cup.rung === 0 ? "The road to the cup" : `Next up: ${opp.name}`;
  $("fight").innerHTML = `FIGHT ${opp.short} AT ${opp.arena.toUpperCase()} <span>↗</span>`;
  screen("ladder");
  $("fight").focus();
}

function startMatch() {
  sound.ensure();
  attract = false;
  view.attract = false;
  const opp = cup.order[cup.rung];
  match = new Match({ teams: [cup.team, opp], human: 0, rung: cup.rung + 1, seed: (Math.random() * 1e9) | 0 });
  view.load(match);
  buildHud();
  showVs();
  screen("match");
  sound.intro();
  sound.startMusic(cup.rung % 2);
  sound.tempo = 128 + cup.rung * 4;
  publish();
}

function showVs() {
  const [a, b] = match.teams.map((t) => t.def);
  const side = (t) => {
    const w = document.createElement("div");
    w.style.setProperty("--tc", hex(t.color));
    w.appendChild(clone(portrait(t, t.players[0], 256)));
    w.insertAdjacentHTML("beforeend", `<span class="vn">${t.name.toUpperCase()}</span><span class="vsub">SUPER · ${t.super.name}</span>`);
    return w;
  };
  $("vs-l").replaceChildren(...side(a).childNodes);
  $("vs-l").style.setProperty("--tc", hex(a.color));
  $("vs-r").replaceChildren(...side(b).childNodes);
  $("vs-r").style.setProperty("--tc", hex(b.color));
  $("vs").classList.add("show");
  setTimeout(() => $("vs").classList.remove("show"), 2600);
}

// ---------------------------------------------------------------- hud
function buildHud() {
  for (const side of [0, 1]) {
    const t = match.teams[side].def;
    const el = $("side" + side);
    el.style.setProperty("--tc", hex(t.color));
    el.innerHTML = `<div class="tn"><b>${t.name.toUpperCase()}</b><span>${side === 0 ? "YOU" : "CPU"}</span></div><div class="meter"><i></i></div><div class="ready"></div><div class="mates"></div>`;
    const mates = el.querySelector(".mates");
    for (const p of match.players.filter((q) => q.side === side)) {
      const d = document.createElement("div");
      d.className = "mate" + (p.out ? " out" : "");
      d.dataset.id = p.id;
      d.appendChild(clone(portrait(t, p.def, 96)));
      d.insertAdjacentHTML("beforeend", `<div class="hp"><i></i></div><small>${p.def.name.toUpperCase()}</small>`);
      mates.appendChild(d);
    }
  }
  $("match-label").textContent = `MATCH ${cup.rung + 1} / 5`;
}

let lastHud = "";
function renderHud() {
  if (!match || attract) return;
  const key = [Math.ceil(match.clock), match.teams[0].meter | 0, match.teams[1].meter | 0, match.controlled, match.players.map((p) => p.hp + (p.ko ? "k" : "")).join(",")].join("|");
  if (key === lastHud) return;
  lastHud = key;
  const c = Math.ceil(match.clock);
  $("clock").textContent = c;
  $("clock").classList.toggle("hurry", c <= 10 && match.phase === "play");
  for (const side of [0, 1]) {
    const el = $("side" + side);
    const m = match.teams[side].meter;
    el.querySelector(".meter i").style.transform = `scaleX(${m / 100})`;
    el.querySelector(".meter").classList.toggle("full", m >= 100);
    el.querySelector(".ready").textContent = m >= 100 ? `SUPER READY · ${match.teams[side].def.super.name}` : "";
    for (const d of el.querySelectorAll(".mate")) {
      const p = match.players[+d.dataset.id];
      d.querySelector(".hp i").style.width = `${p.out ? 100 : (p.hp / p.maxHp) * 100}%`;
      d.classList.toggle("ko", p.ko);
      d.classList.toggle("low", !p.ko && p.hp / p.maxHp < 0.3);
      d.classList.toggle("me", match.human === side && match.controlled === p.id);
    }
  }
}

// ---------------------------------------------------------------- platform
function pointsFor(score) {
  return Math.min(POINT_CAP, Math.floor(score / 100));
}
function runScore() {
  return cup.total + (match && !attract ? match.score[0] : 0);
}
function post(msg) {
  if (embedded) parent.postMessage(msg, location.origin);
}
function publish(final = false) {
  if (attract || !cup.active) return;
  const score = runScore();
  const points = pointsFor(score);
  if (!final && points === sentPoints) return;
  sentPoints = points;
  post({ channel: CH + "-score", version: 1, run: runId, score, points, match: cup.rung + 1, final });
}
function active() {
  return !attract && match && document.body.dataset.screen === "match" && match.phase !== "end";
}
function status() {
  post({ channel: CH + "-status", phase: document.body.dataset.screen, paused: !!match?.paused, active: !!active() && !match.paused });
}
function endRun(reason) {
  const score = runScore();
  if (score > best) {
    best = score;
    try {
      localStorage.setItem("voltdodge-best", String(best));
    } catch {
      /* storage unavailable */
    }
  }
  publish(true);
  post({ channel: CH + "-run-end", version: 1, run: runId, score, points: pointsFor(score), match: cup.rung + 1, reason });
  cup.active = false;
}

// ---------------------------------------------------------------- input
const held = new Set();
const KEYS = { ArrowLeft: "l", KeyA: "l", ArrowRight: "r", KeyD: "r", ArrowUp: "u", KeyW: "u", ArrowDown: "d", KeyS: "d" };
let lastTap = { key: "", t: 0 };
let tapDash = false;
let touch = { x: 0, z: 0, dash: false };

function applyMove() {
  if (!match || attract) return;
  let x = (held.has("r") ? 1 : 0) - (held.has("l") ? 1 : 0);
  let z = (held.has("d") ? 1 : 0) - (held.has("u") ? 1 : 0);
  let dash = held.has("shift") || tapDash;
  if (Math.abs(touch.x) + Math.abs(touch.z) > 0.05) {
    x = touch.x;
    z = touch.z;
  }
  dash = dash || touch.dash;
  const m = Math.hypot(x, z);
  if (m > 1) {
    x /= m;
    z /= m;
  }
  if (!x && !z) tapDash = false;
  match.setMove(x, z, dash);
}

function act(a) {
  if (!match || attract || match.paused) return;
  match.act(a);
}

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const open = !$("dialog").hidden;
  if (e.code === "Escape" || e.code === "KeyP") {
    e.preventDefault();
    if (open && dialogType === "pause") return resume();
    if (open && dialogType === "help") return closeDialog();
    return pause();
  }
  if (e.code === "KeyM") return toggleSound();
  if (open) return;
  if (e.code === "Enter" && document.body.dataset.screen === "title") return showSelect();
  if (KEYS[e.code]) {
    e.preventDefault();
    const k = KEYS[e.code];
    if (!e.repeat && (k === "l" || k === "r")) {
      const now = performance.now();
      if (lastTap.key === k && now - lastTap.t < 260) tapDash = true;
      lastTap = { key: k, t: now };
    }
    held.add(k);
    applyMove();
  } else if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
    held.add("shift");
    applyMove();
  } else if (!e.repeat && (e.code === "KeyJ" || e.code === "KeyZ")) {
    e.preventDefault();
    act("throw");
  } else if (!e.repeat && (e.code === "KeyK" || e.code === "KeyX")) {
    e.preventDefault();
    act("pass");
  } else if (!e.repeat && (e.code === "Space" || e.code === "KeyL" || e.code === "KeyC")) {
    e.preventDefault();
    act("jump");
  }
});
window.addEventListener("keyup", (e) => {
  if (KEYS[e.code]) held.delete(KEYS[e.code]);
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") held.delete("shift");
  applyMove();
});
window.addEventListener("blur", () => {
  held.clear();
  applyMove();
  if (!embedded && active() && !match.paused) pause();
});

// touch stick + buttons
const stick = $("stick"), knob = $("stick-knob");
let stickId = null;
function stickMove(e) {
  const r = stick.getBoundingClientRect();
  let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let dz = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const m = Math.hypot(dx, dz);
  if (m > 1) {
    dx /= m;
    dz /= m;
  }
  knob.style.transform = `translate(${dx * 38}px,${dz * 38}px)`;
  touch.x = Math.abs(dx) > 0.18 ? dx : 0;
  touch.z = Math.abs(dz) > 0.18 ? dz : 0;
  touch.dash = touch.dash || m > 1.25;
  applyMove();
}
stick.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  stickId = e.pointerId;
  stick.setPointerCapture(e.pointerId);
  stickMove(e);
});
stick.addEventListener("pointermove", (e) => e.pointerId === stickId && stickMove(e));
const stickEnd = () => {
  stickId = null;
  knob.style.transform = "";
  touch.x = touch.z = 0;
  applyMove();
};
stick.addEventListener("pointerup", stickEnd);
stick.addEventListener("pointercancel", stickEnd);
for (const b of document.querySelectorAll("[data-act]")) {
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    b.classList.add("pressed");
    act(b.dataset.act);
  });
  const up = () => b.classList.remove("pressed");
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  b.addEventListener("pointerleave", up);
}
const dashBtn = document.querySelector("[data-hold=dash]");
dashBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  dashBtn.classList.add("pressed");
  touch.dash = true;
  applyMove();
});
for (const ev of ["pointerup", "pointercancel", "pointerleave"])
  dashBtn.addEventListener(ev, () => {
    dashBtn.classList.remove("pressed");
    touch.dash = false;
    applyMove();
  });

// site controls (embedded)
window.addEventListener("message", (e) => {
  if (!embedded || e.origin !== location.origin || e.source !== parent) return;
  const d = e.data;
  if (!d || d.channel !== CH + "-control") return;
  if (d.command === "move") {
    touch.x = Math.max(-1, Math.min(1, Number(d.x) || 0));
    touch.z = Math.max(-1, Math.min(1, Number(d.z) || 0));
    applyMove();
  } else if (d.command === "dash") {
    touch.dash = d.pressed !== false;
    applyMove();
  } else if (["throw", "pass", "jump"].includes(d.command) && d.pressed !== false) act(d.command);
  else if (d.command === "pause" && d.pressed !== false) pause();
});

// gamepad
let pad = {};
function pollPad() {
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
  if (!gp) return;
  const b = (i) => !!gp.buttons[i]?.pressed;
  const now = { a: b(0), b: b(1), x: b(2), y: b(3), start: b(9), dash: b(7) || b(5) };
  if (match && !attract) {
    const ax = gp.axes[0] || 0, az = gp.axes[1] || 0;
    const dx = (b(15) ? 1 : 0) - (b(14) ? 1 : 0), dz = (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
    touch.x = Math.abs(ax) > 0.2 ? ax : dx;
    touch.z = Math.abs(az) > 0.2 ? az : dz;
    touch.dash = now.dash;
    applyMove();
    if (now.a && !pad.a) act("throw");
    if (now.b && !pad.b) act("pass");
    if ((now.x && !pad.x) || (now.y && !pad.y)) act("jump");
    if (now.start && !pad.start) pause();
  } else if (document.body.dataset.screen === "title" && now.start && !pad.start) showSelect();
  pad = now;
}

// ---------------------------------------------------------------- top bar + dialogs
function toggleSound() {
  muted = !muted;
  sound.setMuted(muted);
  if (!muted && active()) sound.startMusic(cup.rung % 2);
  $("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("sound").setAttribute("aria-pressed", String(!muted));
  try {
    localStorage.setItem("voltdodge-muted", muted ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}
function toggleEffects() {
  effects = !effects;
  view.setEffects(effects);
  $("effects").textContent = effects ? "FX · FULL" : "FX · LITE";
  try {
    localStorage.setItem("voltdodge-effects", effects ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}
$("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
$("effects").textContent = effects ? "FX · FULL" : "FX · LITE";
$("sound").addEventListener("click", toggleSound);
$("effects").addEventListener("click", toggleEffects);
$("pause").addEventListener("click", pause);
$("play").addEventListener("click", showSelect);
$("how").addEventListener("click", () => openDialog("help"));
$("back").addEventListener("click", () => screen("title"));
$("fight").addEventListener("click", startMatch);

function openDialog(type, data = {}) {
  dialogType = type;
  const main = $("dialog-main"), sec = $("dialog-secondary"), body = $("dialog-body");
  sec.hidden = false;
  const stat = (l, v) => `<div><label>${l}</label><b>${v}</b></div>`;
  if (type === "pause") {
    $("dialog-kicker").textContent = "PAUSED";
    $("dialog-title").textContent = "Time out.";
    body.innerHTML = `<p>Match ${cup.rung + 1} of 5 · ${Math.ceil(match.clock)} seconds left.</p>`;
    main.textContent = "RESUME ↗";
    sec.textContent = "QUIT THE CUP";
  } else if (type === "help") {
    $("dialog-kicker").textContent = "HOW TO PLAY";
    $("dialog-title").textContent = "Knock them out.";
    body.innerHTML = `<div class="help">
      <p><b>The goal:</b> each team has three infielders on court and one outfielder behind the other team's back line. Knock out all three enemy infielders to win. When time runs out, the team with more health left wins.</p>
      <p><b>Throwing:</b> pick up the ball and throw. Running (dash) throws and jump throws hit harder. Your outfielder can attack from behind, so pass to them to catch the other side off guard.</p>
      <p><b>Defending:</b> press Throw/Catch right as the ball reaches you to catch it. A perfect catch charges your meter fast. Or press Pass/Dodge to duck out of the way.</p>
      <p><b>Super shots:</b> catching, hitting and passing fill your power meter. When it is full, a dash throw or jump throw becomes your team's super shot.</p>
      <p>Every 100 score is 1 Rarible point, up to ${POINT_CAP} a run. Win all five matches to take the Volt Cup (+${SCORE.champion.toLocaleString("en-US")}).</p>
      <div class="keys"><span>← ↑ → ↓ / WASD</span><span>Move (double-tap or hold Shift to dash)</span><span>J / Z</span><span>Throw · catch</span><span>K / X</span><span>Pass · dodge</span><span>Space / L</span><span>Jump</span><span>P · M</span><span>Pause · sound</span></div></div>`;
    main.textContent = "GOT IT ↗";
    sec.hidden = true;
  } else if (type === "win" || type === "lose" || type === "champion") {
    const s = match.stats;
    const t = match.teams[0].def, o = match.teams[1].def;
    $("dialog-kicker").textContent = type === "champion" ? "VOLT CUP CHAMPIONS" : `MATCH ${cup.rung + 1} · ${t.short} VS ${o.short}`;
    $("dialog-title").textContent = type === "champion" ? `${t.name} lift the cup!` : type === "win" ? (data.how === "time" ? "Won on the clock." : "Clean sweep.") : data.how === "time" ? "Lost on the clock." : "Knocked out.";
    body.innerHTML = `<div class="stats">${stat("RUN SCORE", runScore().toLocaleString("en-US"))}${stat("HITS", s.hits)}${stat("KOS", s.kos)}${stat("CATCHES", s.catches)}${stat("PERFECT", s.perfects)}${stat("SUPER HITS", s.superHits)}</div>
      <p class="note"><strong>${pointsFor(runScore())}</strong> Rarible points this run${embedded ? " have been added." : "."}</p>`;
    if (type === "win") {
      main.textContent = `NEXT: ${teamById(cup.order[cup.rung + 1]).short} ↗`;
      sec.hidden = true;
    } else {
      main.textContent = "NEW CUP RUN ↗";
      sec.textContent = "BACK TO TITLE";
    }
  }
  $("dialog").hidden = false;
  main.focus();
}
function closeDialog() {
  $("dialog").hidden = true;
  dialogType = "";
}
$("dialog-main").addEventListener("click", () => {
  const t = dialogType;
  closeDialog();
  if (t === "pause") return resume();
  if (t === "win") {
    cup.total += match.score[0];
    cup.rung++;
    publish();
    return showLadder();
  }
  if (t === "lose" || t === "champion") return showSelect();
});
$("dialog-secondary").addEventListener("click", () => {
  const t = dialogType;
  closeDialog();
  if (t === "pause") {
    match.paused = false;
    endRun("quit");
    return startAttract();
  }
  startAttract();
});
function pause() {
  if (!active() || match.paused) return;
  match.paused = true;
  held.clear();
  applyMove();
  sound.stopMusic();
  openDialog("pause");
  status();
}
function resume() {
  closeDialog();
  match.paused = false;
  sound.startMusic(cup.rung % 2);
  status();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (active() && !match.paused) pause();
    sound.suspend();
  }
});

// ---------------------------------------------------------------- feedback
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
function feedback(title, small = "", ms = 1200, color = "#f3ff45") {
  const f = $("feedback");
  f.innerHTML = `${title}${small ? `<small>${small}</small>` : ""}`;
  f.style.setProperty("--fc", color + "88");
  f.classList.add("show");
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => f.classList.remove("show"), ms);
  $("accessible-state").textContent = `${title} ${small}`;
}
function flash(color) {
  const f = $("flash");
  f.style.setProperty("--fl", color);
  f.classList.remove("go");
  void f.offsetWidth;
  f.classList.add("go");
}
function popup(x, y, z, text, color = "#fff", small = "") {
  const p = view.toScreen(x, y, z);
  if (!p.visible) return;
  const el = document.createElement("div");
  el.className = "pop";
  el.style.left = p.x + "px";
  el.style.top = p.y + "px";
  el.style.setProperty("--c", color);
  el.innerHTML = `${text}${small ? `<small>${small}</small>` : ""}`;
  $("popups").appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

function handleEvents() {
  for (const ev of match.drain()) {
    view.handle(ev);
    if (attract) {
      if (ev.type === "end") setTimeout(() => attract && startAttract(), 2500);
      continue;
    }
    const P = (id) => match.players[id];
    switch (ev.type) {
      case "whistle":
        sound.whistle();
        feedback("FIGHT!", "", 800);
        break;
      case "throw":
        sound.throw(ev.kind);
        if (ev.superId) sound.superRelease(ev.superId);
        break;
      case "superStart": {
        sound.superCharge();
        const b = $("super-banner");
        b.style.setProperty("--sc", SUPER_COLOR[ev.superId]);
        $("super-name").textContent = ev.name + "!";
        $("super-team").textContent = match.teams[ev.side].def.name.toUpperCase() + " · SUPER SHOT";
        b.classList.remove("show");
        void b.offsetWidth;
        b.classList.add("show");
        flash(SUPER_COLOR[ev.superId]);
        break;
      }
      case "superReady":
        if (ev.side === 0) {
          sound.superReady();
          toast(`Super ready: ${match.teams[0].def.super.name}. Dash or jump and throw.`);
        }
        break;
      case "hit": {
        const big = ev.kind === "super";
        sound.hit(big);
        popup(ev.x, ev.y + 0.6, ev.z, `-${ev.dmg}`, P(ev.id).side === 0 ? "#ff4d6a" : "#ffffff", big ? "SUPER HIT" : ev.kind === "dash" ? "DASH SHOT" : ev.kind === "jump" ? "JUMP SHOT" : "");
        if (ev.superId === "comet") sound.freeze();
        view.hype = 1;
        break;
      }
      case "blast":
        sound.blast();
        break;
      case "catch":
        sound.catch(ev.perfect);
        popup(ev.x, 2.4, ev.z, ev.perfect ? "PERFECT!" : "CATCH!", ev.side === 0 ? "#2bd67b" : "#ffffff");
        break;
      case "dodged":
        sound.dodge();
        popup(P(ev.id).x, 2.2, P(ev.id).z, "DODGE", "#9fe8ff");
        break;
      case "dodgeMove":
        sound.dodge();
        break;
      case "jump":
        sound.jump();
        break;
      case "land":
        sound.land();
        break;
      case "pickup":
      case "receive":
        sound.pickup();
        break;
      case "pass":
        sound.pass();
        break;
      case "bounce":
        if (ev.v > 3) sound.bounce();
        break;
      case "wall":
        sound.wall();
        break;
      case "phaseHop":
        sound.phaseHop();
        break;
      case "ko": {
        sound.ko();
        const p = P(ev.id);
        feedback("K.O.!", p.def.name.toUpperCase(), 1300, p.side === 0 ? "#ff4d6a" : "#f3ff45");
        document.body.classList.add("glitch");
        setTimeout(() => document.body.classList.remove("glitch"), 460);
        break;
      }
      case "suddenDeath":
        feedback("SUDDEN DEATH", "NEXT HIT DECIDES IT", 1600, "#ff4d6a");
        break;
      case "end": {
        sound.stopMusic();
        const won = ev.winner === 0;
        if (won) sound.win();
        else sound.lose();
        feedback(won ? "VICTORY" : "DEFEAT", ev.how === "time" ? "TIME UP" : "", 2000, won ? "#2bd67b" : "#ff4d6a");
        setTimeout(() => {
          if (won && cup.rung >= 4) {
            cup.total += match.score[0] + SCORE.champion;
            match.score[0] = 0;
            endRun("champion");
            openDialog("champion");
          } else if (won) {
            publish();
            openDialog("win", ev);
          } else {
            endRun("lost");
            openDialog("lose", ev);
          }
        }, 2200);
        break;
      }
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  tick(dt);
  requestAnimationFrame(frame);
}
function tick(dt, draw = true) {
  pollPad();
  if (match) {
    const before = match.slow > 0;
    match.update(dt);
    handleEvents();
    view.update(match.slow > 0 || before ? dt * 0.3 : dt);
  }
  renderHud();
  publish();
  if (draw) view.render();
  if (!capture && effects && dt > 1 / 30) {
    if (++slowFrames > 160) {
      toggleEffects();
      toast("Switched to FX lite for a smoother match.");
      slowFrames = 0;
    }
  } else slowFrames = Math.max(0, slowFrames - 1);
}

// ---------------------------------------------------------------- boot
startAttract();
if (view.fallback) $("play").disabled = true;
if (capture) {
  window.__volt = {
    view,
    get match() {
      return match;
    },
    play(a = "volts", b = "solar", rung = 4, seed = 9) {
      attract = false;
      view.attract = false;
      cup.team = a;
      cup.order = [b];
      cup.rung = 0;
      match = new Match({ teams: [a, b], human: null, rung, seed });
      match.phaseTimer = 0.1;
      view.load(match);
      buildHud();
      screen("match");
    },
    step(dt = 1 / 30) {
      tick(dt);
    },
    advance(seconds, dt = 1 / 30) {
      for (let t = 0; t < seconds - 1e-9; t += dt) tick(dt, false);
    },
    render() {
      view.render();
    },
    screen,
    showSelect,
    showVs,
  };
} else {
  if (params.has("debug")) window.__voltDebug = { view, get match() { return match; }, cup };
  requestAnimationFrame(frame);
}
void MATCH_TIME;
