// The Abyss: screens, career management UI, HUD, input, sound cues and the Rarible Droid points bridge.
import { Match, SCORE, summarize, FL, FW } from "./engine.js";
import { CREWS, OPPONENTS, ARENAS, LEAGUES, CYBER, ARMORY, WEAPONS, ROLE_NAME, ROLES, makeRoster, effStats, maxHp, rating } from "./data.js";
import * as C from "./career.js";
import { AbyssView } from "./renderer.js";
import { Sound } from "./audio.js";
import { portrait, weaponIcon, hex } from "./textures.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const embedded = window.parent !== window && params.has("embed"); // inside the Rarible Droid page
const capture = params.has("capture");
const POINT_CAP = 400;
const CH = "the-abyss";
const ZONE_NAME = { gate: "THROUGH THE GATE", ring: "RING SHOT", eye: "THROUGH THE EYE", carry: "CARRIED IN" };
const HOW = { time: "FULL TIME", sudden: "SUDDEN DEATH SCORE", fatality: "SUDDEN DEATH FATALITY", incap: "TOTAL INCAPACITATION", health: "DECIDED ON HEALTH", forfeit: "FORFEIT" };

if (capture) window.__abyssCapture = true;
const sound = new Sound();
const view = new AbyssView($("scene"), { onFallback: (m) => toast(m) });
let match = null;
let attract = true;
let mode = "attract"; // attract | career | quick
let career = C.load();
let oppId = null;
let quickCfg = null;
let runId = 0;
let sentPoints = -1;
let bonus = 0;
let effects = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let muted = false;
let best = 0;
let slowFrames = 0;
let toastTimer;
let calloutTimer;
let sel = 0;
let swapFrom = null;
let tab = "fixture";
let resultShown = false;
let lastCtrl = null;
let lastWeapon = "";
let hintTimer = 0;
const feedItems = [];

try {
  muted = localStorage.getItem("abyss-muted") === "1";
  effects = localStorage.getItem("abyss-effects") === "0" ? false : effects;
  best = Number(localStorage.getItem("abyss-best")) || 0;
} catch {
  /* storage unavailable */
}
sound.setMuted(muted);
view.setEffects(effects);

const clone = (src) => {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
};
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------------------------------------------------------------- screens
function screen(name) {
  document.body.dataset.screen = name;
  status();
}
function startAttract() {
  attract = true;
  mode = "attract";
  const ids = Object.keys(OPPONENTS);
  const a = ids[Math.floor(Math.random() * ids.length)];
  let b = ids[Math.floor(Math.random() * ids.length)];
  if (b === a) b = ids[(ids.indexOf(a) + 3) % ids.length];
  const arenas = Object.keys(ARENAS);
  match = new Match({
    home: { def: OPPONENTS[a], roster: makeRoster(11, OPPONENTS[a].level), level: 3 },
    away: { def: OPPONENTS[b], roster: makeRoster(29, OPPONENTS[b].level), level: 3 },
    human: null,
    arena: arenas[Math.floor(Math.random() * arenas.length)],
    seed: (Math.random() * 1e9) | 0,
    quarterTime: 900,
  });
  match.phaseTimer = 0.3;
  view.attract = true;
  view.load(match);
  sound.stopMusic();
  $("best-line").textContent = `BEST MATCH ${fmt(best)}`;
  $("career-btn").firstChild.textContent = career ? "CONTINUE CAREER" : "CAREER";
  screen("title");
}

// ---------------------------------------------------------------- crew select
function showCrews() {
  sound.ensure();
  sound.ui();
  const box = $("crews");
  box.innerHTML = "";
  CREWS.forEach((crew, i) => {
    const roster = makeRoster(500 + i, 4.2, crew.bias);
    const b = document.createElement("button");
    b.className = "crew";
    b.style.setProperty("--tc", hex(crew.color));
    const bias = Object.entries(crew.bias).filter(([, v]) => v > 0).map(([k]) => ({ spd: "SPEED", str: "POWER", skl: "SKILL", arm: "ARMOUR" })[k]);
    b.innerHTML = `<span class="pt"></span><b>${esc(crew.name)}</b><small>${esc(crew.motto)}<br>${bias.length ? "STRONG: " + bias.join(" · ") : "NO WEAKNESS"}</small><span class="mates"></span>`;
    b.querySelector(".pt").appendChild(clone(portrait(roster[6].look, crew, 150, roster[6].num)));
    for (const p of roster.slice(0, 5)) b.querySelector(".mates").appendChild(clone(portrait(p.look, crew, 60, p.num)));
    b.addEventListener("click", () => {
      career = C.newCareer(crew.id);
      C.save(career);
      sel = 0;
      tab = "fixture";
      toast(`${crew.name} signed. Welcome to the Cell Block League.`);
      showBlock();
    });
    box.appendChild(b);
  });
  screen("crew");
  box.querySelector("button")?.focus();
}

// ---------------------------------------------------------------- quick match
function showQuick() {
  sound.ensure();
  sound.ui();
  const opt = (list) => list.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("");
  $("q-crew").innerHTML = opt(CREWS.map((c) => [c.id, c.name]));
  $("q-opp").innerHTML = opt(Object.values(OPPONENTS).map((o) => [o.id, `${o.name} · ${Math.round(o.level * 10)}`]));
  $("q-arena").innerHTML = opt([["auto", "Opponent's prison"], ...Object.values(ARENAS).map((a) => [a.id, `${a.name} · ${a.city}`])]);
  $("q-opp").value = "rats";
  screen("quick");
}
function startQuick() {
  const crew = CREWS.find((c) => c.id === $("q-crew").value) || CREWS[0];
  const opp = OPPONENTS[$("q-opp").value] || OPPONENTS.rats;
  const arena = $("q-arena").value === "auto" ? opp.arena : $("q-arena").value;
  quickCfg = { crew: crew.id, opp: opp.id, arena, len: Number($("q-len").value) || 75, seed: (Math.random() * 1e9) | 0 };
  mode = "quick";
  launch({
    home: { def: crew, roster: makeRoster(quickCfg.seed, Math.max(4.5, opp.level - 0.3), crew.bias), level: 3 },
    away: { def: opp, roster: makeRoster(quickCfg.seed + 7, opp.level), level: 2.6 },
    arena,
    quarterTime: quickCfg.len,
  });
}

// ---------------------------------------------------------------- the block (career hub)
function showBlock() {
  if (!career) return showCrews();
  sound.ensure();
  C.autoLineup(career);
  if (attract === false) startAttract();
  renderBlock();
  screen("block");
}
function renderBlock() {
  const c = career;
  const L = C.league(c);
  const crew = C.crewOf(c);
  document.documentElement.style.setProperty("--c0", hex(crew.color));
  $("b-league").textContent = c.champion ? "GEOSPHERE CHAMPIONS · DEFENDING THE CROWN" : `${L.tier} · ${L.name} · ROUND ${c.season.round + 1} OF ${c.season.fixtures.length}`;
  $("b-crew").textContent = crew.name;
  $("b-crew").style.color = hex(crew.color);
  $("b-credits").textContent = `₵${fmt(c.credits)}`;
  $("b-record").textContent = `${c.record.w}W · ${c.record.l}L · TEAM ${C.teamRating(c)}`;
  const hc = C.healAllCost(c);
  $("heal-all").textContent = hc ? `HEAL ALL ₵${fmt(hc)}` : "ALL FIT";
  $("heal-all").disabled = !hc || c.credits < hc;
  renderRoster();
  renderTab();
}
function renderRoster() {
  const c = career;
  const crew = C.crewOf(c);
  const ol = $("roster");
  ol.innerHTML = "";
  c.roster.forEach((p, i) => {
    const li = document.createElement("li");
    const s = effStats(p);
    const mh = maxHp(p);
    const f = p.status === "dead" ? 0 : p.hp / mh;
    li.className = `${i === sel ? "sel" : ""} ${swapFrom === i ? "swap" : ""} ${p.status === "dead" ? "dead" : ""} ${i === 8 ? "bench-start" : ""}`;
    li.innerHTML = `<span class="slot">${i < 8 ? ROLES[i] : "BN"}</span><span class="pt"></span>
      <span class="nm"><b>#${p.num} ${esc(p.nick.toUpperCase())}</b><small>${esc(p.name)} · ${ROLE_NAME[p.role]}</small></span>
      <span><span class="hpbar" style="--v:${f * 100}%;--hc:${f > 0.8 ? "var(--good)" : f > 0.4 ? "var(--warn)" : "var(--blood)"}"><i></i></span><span class="status ${p.status}">${p.status === "dead" ? "DECEASED" : p.status === "injured" ? `INJURED ${Math.round(p.hp)}` : `FIT ${Math.round(p.hp)}`}</span></span>
      <span class="st">${["spd", "str", "skl", "arm"].map((k) => `<b>${s[k]}<span>${{ spd: "SPD", str: "POW", skl: "SKL", arm: "ARM" }[k]}</span></b>`).join("")}</span>`;
    li.querySelector(".pt").appendChild(clone(portrait(p.look, crew, 80, p.num)));
    li.addEventListener("click", () => {
      sound.ui();
      if (swapFrom != null && swapFrom !== i) {
        C.swap(c, swapFrom, i);
        swapFrom = null;
        sel = i;
        C.save(c);
        toast("Lineup changed.");
      } else {
        sel = i;
        swapFrom = null;
        tab = "player";
      }
      renderBlock();
    });
    ol.appendChild(li);
  });
}
function setTab(t) {
  tab = t;
  renderTab();
}
function renderTab() {
  for (const b of $("tabs").querySelectorAll("button")) b.classList.toggle("on", b.dataset.tab === tab);
  for (const t of ["fixture", "player", "armory", "market", "table"]) $("tab-" + t).hidden = t !== tab;
  const c = career;
  const crew = C.crewOf(c);
  const box = $("tab-" + tab);
  const btn = (label, cls, fn, dis = false) => {
    const b = document.createElement("button");
    b.className = "mini " + (cls || "");
    b.textContent = label;
    b.disabled = dis;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  };
  const act = (ok, msg) => {
    if (ok) {
      sound.ui();
      C.save(c);
      if (msg) toast(msg);
    } else toast("Not enough credits.");
    renderBlock();
  };
  box.innerHTML = "";
  if (tab === "fixture") {
    const id = C.nextOpponent(c);
    const o = OPPONENTS[id];
    const ar = ARENAS[o.arena];
    const p = C.perks(c);
    const card = document.createElement("div");
    card.className = "fx-card";
    card.style.setProperty("--tc", hex(o.color));
    card.innerHTML = `<p class="eyebrow">NEXT FIXTURE · ${C.league(c).tier}</p><h3>${esc(o.name)}</h3>
      <div class="kv"><span>PRISON</span><b>${ar.name} · ${ar.city}</b><span>THEIR RATING</span><b>${Math.round(o.level * 10)}</b><span>YOUR RATING</span><b>${C.teamRating(c)}</b><span>STYLE</span><b>${o.aggression > 0.75 ? "Butchers. Expect weapons." : o.aggression > 0.6 ? "Physical" : "Ball first"}</b><span>WIN PAYS</span><b>₵${fmt(C.league(c).prize)} + bonuses</b><span>KIT</span><b>${Object.keys(p).length ? Object.keys(p).map((k) => ARMORY[k].name).join(", ") : "none queued"}</b></div>
      <p>Four quarters of ${75} seconds. Score in the gate (1), the rings (3) or the Eye (5). Draws go to sudden death.</p>`;
    box.appendChild(card);
    const dead = c.roster.filter((q) => q.status === "dead").length;
    const hurt = c.roster.slice(0, 8).filter((q) => q.status === "injured").length;
    if (dead || hurt) {
      const n = document.createElement("p");
      n.className = "sub";
      n.textContent = `${hurt ? `${hurt} starter${hurt > 1 ? "s are" : " is"} injured (they limp and vomit). ` : ""}${dead ? `${dead} dead — free rookies fill their places at kick-off, or hire in the Market.` : ""}`;
      box.appendChild(n);
    }
  } else if (tab === "player") {
    const p = c.roster[sel];
    if (!p) return;
    const s = effStats(p);
    const head = document.createElement("div");
    head.className = "p-head";
    head.innerHTML = `<span class="pt"></span><span><b>#${p.num} “${esc(p.nick)}” ${esc(p.name)}</b><small>${sel < 8 ? "STARTER · " + ROLE_NAME[ROLES[sel]] : "BENCH"} · NATURAL ${ROLE_NAME[p.role].toUpperCase()} · ${p.games} GAMES · ${p.goals} PTS · ${p.kos} KO · ${p.kills} KILLS</small>
      <span class="hpbar" style="margin-top:8px;--v:${p.status === "dead" ? 0 : (p.hp / maxHp(p)) * 100}%"><i></i></span><span class="status ${p.status}">${p.status === "dead" ? "DECEASED" : `${Math.round(p.hp)} / ${maxHp(p)} HP`}</span></span>`;
    head.querySelector(".pt").appendChild(clone(portrait(p.look, crew, 96, p.num)));
    box.appendChild(head);
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
    if (p.status === "dead") {
      row.appendChild(btn("DRAFT FREE ROOKIE", "go", () => act(C.draft(c, sel), "A rookie from general population takes the slot.")));
    } else {
      const hc = C.healCost(c, p);
      row.appendChild(btn(hc ? `HEAL ₵${fmt(hc)}` : "FULL HEALTH", "", () => act(C.heal(c, p), "Patched up in the med bay."), !hc || c.credits < hc));
    }
    row.appendChild(
      btn(swapFrom === sel ? "CANCEL MOVE" : "MOVE / SWAP", "", () => {
        swapFrom = swapFrom === sel ? null : sel;
        if (swapFrom != null) toast("Now tap the player to swap places with.");
        renderBlock();
      }),
    );
    if (sel >= 8) row.appendChild(btn("RELEASE", "bad", () => act(C.release(c, sel), "Released back to general population.")));
    box.appendChild(row);
    if (p.status !== "dead") {
      const names = { spd: "SPEED", str: "POWER", skl: "SKILL", arm: "ARMOUR" };
      for (const k of C.STATS) {
        const r = document.createElement("div");
        r.className = "stat-row";
        const cost = C.trainCost(c, p, k);
        r.innerHTML = `<span>${names[k]}</span><i class="${s[k] > p.stats[k] ? "cy" : ""}" style="--v:${(s[k] / 12) * 100}%;--b:${(p.stats[k] / s[k]) * 100}%"></i><b>${s[k]}</b>`;
        r.appendChild(btn(p.stats[k] >= 10 ? "MAXED" : `TRAIN ₵${cost}`, "", () => act(C.train(c, p, k), `${names[k]} up.`), p.stats[k] >= 10 || c.credits < cost));
        box.appendChild(r);
      }
      const h = document.createElement("p");
      h.className = "eyebrow";
      h.textContent = "CYBERNETICS";
      box.appendChild(h);
      for (const u of Object.values(CYBER)) {
        const own = p.cyb.includes(u.id);
        const r = document.createElement("div");
        r.className = "cyb" + (own ? " owned" : "");
        r.innerHTML = `<span><b>${u.name}</b><small>${u.copy}</small></span>`;
        r.appendChild(btn(own ? "INSTALLED" : `₵${fmt(u.cost)}`, own ? "" : "go", () => act(C.install(c, p, u.id), `${u.name} installed.`), own || c.credits < u.cost));
        box.appendChild(r);
      }
    }
  } else if (tab === "armory") {
    for (const a of Object.values(ARMORY)) {
      const r = document.createElement("div");
      r.className = "cyb" + (c.armory[a.id] ? " owned" : "");
      r.innerHTML = `<span><b>${a.name} <span class="chip">${c.armory[a.id]} QUEUED</span></b><small>${a.copy} Used up by the next match.</small></span>`;
      r.appendChild(btn(`BUY ₵${a.cost}`, "go", () => act(C.buyArmory(c, a.id), `${a.name} ready for the next match.`), c.credits < a.cost || c.armory[a.id] >= 3));
      box.appendChild(r);
    }
    const w = document.createElement("p");
    w.className = "sub";
    w.textContent = "Weapons also drop from the roof chutes during play, and the inmates throw a few in. Run over one to pick it up.";
    box.appendChild(w);
  } else if (tab === "market") {
    const deadIx = c.roster.findIndex((q) => q.status === "dead");
    const benchSel = sel >= 8 ? sel : -1;
    const intro = document.createElement("p");
    intro.className = "sub";
    intro.textContent = deadIx >= 0 ? "A new signing takes the first dead player's slot." : c.roster.length < 12 ? "You have an open bench slot." : benchSel >= 0 ? `A new signing replaces your selected bench player, #${c.roster[benchSel].num}.` : "Roster full. Select a bench player to replace, or release one.";
    box.appendChild(intro);
    c.market.forEach((p, k) => {
      const r = document.createElement("div");
      r.className = "cyb";
      const s = effStats(p);
      r.innerHTML = `<span style="display:flex;gap:10px;align-items:center"><span class="pt"></span><span><b>#${p.num} “${esc(p.nick)}” ${esc(p.name)}</b><small>${ROLE_NAME[p.role]} · SPD ${s.spd} · POW ${s.str} · SKL ${s.skl} · ARM ${s.arm} · RATING ${rating(p)}</small></span></span>`;
      r.querySelector(".pt").appendChild(clone(portrait(p.look, crew, 48, p.num)));
      const can = deadIx >= 0 || c.roster.length < 12 || benchSel >= 0;
      r.appendChild(btn(`HIRE ₵${fmt(p.price)}`, "go", () => act(C.hire(c, k, deadIx >= 0 ? deadIx : c.roster.length < 12 ? undefined : benchSel), `${p.nick} signed.`), !can || c.credits < p.price));
      box.appendChild(r);
    });
  } else if (tab === "table") {
    const st = C.standings(c);
    const t = document.createElement("table");
    t.className = "table";
    t.innerHTML = `<tr><th>#</th><th>CREW</th><th>W</th><th>L</th><th>+/−</th></tr>` + st.map((e, i) => `<tr class="${e.id === "me" ? "me" : ""}"><td>${i + 1}</td><td>${esc(e.id === "me" ? crew.name : OPPONENTS[e.id].name)}</td><td>${e.w}</td><td>${e.l}</td><td>${e.pd > 0 ? "+" : ""}${e.pd}</td></tr>`).join("");
    box.appendChild(t);
    const lad = document.createElement("div");
    lad.className = "kv";
    lad.innerHTML = LEAGUES.map((L, i) => `<span>${L.tier}</span><b style="color:${i === c.leagueIx ? "var(--volt)" : c.titles.includes(L.id) ? "var(--good)" : "inherit"}">${L.name}${c.titles.includes(L.id) ? " · WON" : i === c.leagueIx ? " · NOW" : ""}</b>`).join("");
    box.appendChild(lad);
    const n = document.createElement("p");
    n.className = "sub";
    n.textContent = "Finish top of the table to win the title and move up. Win the GeoSphere to become world champions.";
    box.appendChild(n);
  }
}
function startCareerMatch() {
  const c = career;
  oppId = C.nextOpponent(c);
  const o = OPPONENTS[oppId];
  const L = C.league(c);
  mode = "career";
  launch({
    home: { def: C.crewOf(c), roster: C.lineup(c), level: 3 },
    away: { def: o, roster: C.opponentRoster(c, oppId), level: L.ai },
    arena: o.arena,
    perks: C.perks(c),
  });
  C.save(c);
}

// ---------------------------------------------------------------- match
function launch(o) {
  sound.ensure();
  runId++;
  sentPoints = -1;
  bonus = 0;
  resultShown = false;
  attract = false;
  view.attract = false;
  match = new Match({ ...o, human: 0, seed: (Math.random() * 1e9) | 0 });
  view.load(match);
  buildHud();
  screen("match");
  showVs();
  sound.startMusic();
  hintTimer = 9;
  $("keys-hint").classList.remove("gone");
}
function showVs() {
  const [a, b] = match.teams;
  const pa = match.players.find((p) => p.team === 0 && p.role === "FW") || match.players[0];
  const pb = match.players.find((p) => p.team === 1 && p.role === "FW") || match.players[8];
  const draw = (id, pl, def) => {
    const cv = $(id);
    cv.getContext("2d").drawImage(portrait(pl.look, def, 160, pl.num), 0, 0);
    cv.style.setProperty("--tc", hex(def.color));
  };
  draw("vs-l", pa, a.def);
  draw("vs-r", pb, b.def);
  $("vs-ln").textContent = a.def.name;
  $("vs-ln").style.setProperty("--tc", hex(a.def.color));
  $("vs-rn").textContent = b.def.name;
  $("vs-rn").style.setProperty("--tc", hex(b.def.color));
  $("vs-lr").textContent = `RATING ${Math.round(match.players.filter((p) => p.team === 0).reduce((s, p) => s + rating(p.rec), 0) / 8)}`;
  $("vs-rr").textContent = `RATING ${Math.round(match.players.filter((p) => p.team === 1).reduce((s, p) => s + rating(p.rec), 0) / 8)}`;
  const ar = ARENAS[match.arena];
  $("vs-arena").textContent = `${ar.name} · ${ar.city.toUpperCase()}`;
  $("vs").classList.add("show");
  setTimeout(() => $("vs").classList.remove("show"), 2200);
}
function buildHud() {
  const [a, b] = match.teams;
  document.documentElement.style.setProperty("--c0", hex(a.def.color));
  document.documentElement.style.setProperty("--c1", hex(b.def.color));
  $("h-n0").textContent = a.def.short;
  $("h-n1").textContent = b.def.short;
  $("feed").innerHTML = "";
  feedItems.length = 0;
  lastCtrl = null;
  lastWeapon = "#";
}
function renderHud(dt) {
  if (!match || attract) return;
  const m = match;
  $("h-g0").textContent = m.goals[0];
  $("h-g1").textContent = m.goals[1];
  $("h-q").textContent = m.sudden ? "SUDDEN DEATH" : m.phase === "break" ? `END Q${m.quarter}` : innerWidth < 600 ? `Q${m.quarter}` : `QUARTER ${m.quarter}`;
  $("h-clock").textContent = m.sudden ? `+${Math.floor(m.suddenT)}s` : `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, "0")}`;
  $("h-clock").parentElement.classList.toggle("sudden", m.sudden);
  $("h-heat").style.width = `${Math.min(100, m.hype * 100)}%`;
  $("h-heat").parentElement.parentElement.classList.toggle("riot", m.riot > 0);
  const p = m.ctrl;
  if (p) {
    if (p !== lastCtrl) {
      lastCtrl = p;
      const cv = $("h-pt");
      const g = cv.getContext("2d");
      g.clearRect(0, 0, 96, 96);
      g.drawImage(portrait(p.look, m.teams[0].def, 96, p.num), 0, 0);
      $("h-name").textContent = `#${p.num} ${p.nick.toUpperCase()}`;
      $("h-role").textContent = `${ROLE_NAME[p.role].toUpperCase()} · ${p.name.toUpperCase()}`;
    }
    const f = p.hp / p.maxHp;
    $("h-hp").style.width = `${Math.max(0, f * 100)}%`;
    $("h-hp").style.background = f > 0.8 ? "var(--good)" : f > 0.4 ? "var(--warn)" : "var(--blood)";
    $("h-st").style.width = `${p.stamina * 100}%`;
    const wk = p.weapon ? `${p.weapon.id}:${p.weapon.uses}` : "";
    if (wk !== lastWeapon) {
      lastWeapon = wk;
      const g = $("h-wi").getContext("2d");
      g.clearRect(0, 0, 40, 40);
      if (p.weapon) {
        g.drawImage(weaponIcon(p.weapon.id, hex(WEAPONS[p.weapon.id].color), 40), 0, 0);
        $("h-wn").textContent = `${WEAPONS[p.weapon.id].name.toUpperCase()} · ${p.weapon.uses}`;
      } else $("h-wn").textContent = matchMedia("(pointer:coarse)").matches ? "UNARMED" : "UNARMED · L TO GRAPPLE";
    }
    $("h-charge").classList.toggle("on", p.charge >= 0);
    if (p.charge >= 0) $("h-chg").style.width = `${p.charge * 100}%`;
  }
  // feed ageing
  for (let i = feedItems.length - 1; i >= 0; i--) {
    feedItems[i].t -= dt;
    if (feedItems[i].t <= 0) {
      feedItems[i].el.remove();
      feedItems.splice(i, 1);
    }
  }
  if (hintTimer > 0) {
    hintTimer -= dt;
    if (hintTimer <= 0) $("keys-hint").classList.add("gone");
  }
  drawRadar();
}
function drawRadar() {
  const cv = $("radar");
  if (cv.offsetParent === null) return;
  const g = cv.getContext("2d");
  const W = cv.width;
  const H = cv.height;
  const sx = (x) => W / 2 + (x / (FL + 1)) * (W / 2 - 6);
  const sz = (z) => H / 2 + (z / (FW + 1)) * (H / 2 - 6);
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "#2c343a";
  g.lineWidth = 1;
  g.strokeRect(sx(-FL), sz(-FW), sx(FL) - sx(-FL), sz(FW) - sz(-FW));
  g.beginPath();
  g.moveTo(sx(0), sz(-FW));
  g.lineTo(sx(0), sz(FW));
  g.stroke();
  g.fillStyle = "#ffffff55";
  g.fillRect(sx(FL) - 1, sz(-4), 3, sz(4) - sz(-4));
  g.fillRect(sx(-FL) - 1, sz(-4), 3, sz(4) - sz(-4));
  const m = match;
  for (const o of m.crowd) {
    g.strokeStyle = "#ff3b3b";
    g.beginPath();
    g.arc(sx(o.tx), sz(o.tz), 4, 0, 7);
    g.stroke();
  }
  for (const w of m.pickups) {
    g.fillStyle = hex(WEAPONS[w.id].color);
    g.fillRect(sx(w.x) - 2, sz(w.z) - 2, 4, 4);
  }
  for (const p of m.players) {
    if (p.state === "dead") {
      g.fillStyle = "#ff2f3a";
      g.font = "8px monospace";
      g.fillText("✕", sx(p.x) - 3, sz(p.z) + 3);
      continue;
    }
    g.fillStyle = p.state === "ko" ? "#555" : hex(m.teams[p.team].def.color);
    g.beginPath();
    g.arc(sx(p.x), sz(p.z), p === m.ctrl ? 4 : 3, 0, 7);
    g.fill();
    if (p === m.ctrl) {
      g.strokeStyle = "#fff";
      g.stroke();
    }
  }
  if (m.ball.kind !== "hidden") {
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(sx(m.ball.x), sz(m.ball.z), 2.5, 0, 7);
    g.fill();
  }
}
function feed(text, color = "#fff", fatal = false) {
  const li = document.createElement("li");
  li.textContent = text;
  li.style.setProperty("--fc", color);
  if (fatal) li.className = "fatal";
  $("feed").prepend(li);
  feedItems.push({ el: li, t: fatal ? 9 : 6 });
  while (feedItems.length > 5) {
    const old = feedItems.shift();
    old.el.remove();
  }
}
function callout(big, small = "", color = "#fff", ms = 1500) {
  const el = $("callout");
  el.querySelector("b").textContent = big;
  el.querySelector("small").textContent = small;
  el.style.setProperty("--cc", color);
  el.classList.remove("on");
  void el.offsetWidth;
  el.classList.add("on");
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => el.classList.remove("on"), ms);
}
function popup(text, x, y, z, color = "#fff") {
  if (capture || $("popups").childElementCount > 14) return;
  const s = view.toScreen(x, y, z);
  if (s.behind) return;
  const d = document.createElement("div");
  d.className = "pop";
  d.textContent = text;
  d.style.left = s.x + "px";
  d.style.top = s.y + "px";
  d.style.color = color;
  $("popups").appendChild(d);
  setTimeout(() => d.remove(), 1100);
}
function flash(color = "#fff") {
  if (!effects) return;
  const f = $("flash");
  f.style.setProperty("--fl", color);
  f.classList.remove("go");
  void f.offsetWidth;
  f.classList.add("go");
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
}
const nick = (p) => (p ? p.nick.toUpperCase() : "THE BLOCK");
const tcol = (p) => (p ? hex(match.teams[p.team].def.glow) : "#ff3b3b");

function handleEvents() {
  for (const ev of match.drain()) {
    view.handle(ev);
    if (attract) continue;
    const m = match;
    switch (ev.type) {
      case "quarter":
        callout(`QUARTER ${ev.quarter}`, ev.quarter === 1 ? `${ARENAS[m.arena].name} · ${ARENAS[m.arena].city.toUpperCase()}` : "BALL DROPS IN 2", "#f3ff45", 1400);
        break;
      case "whistle":
        sound.whistle();
        break;
      case "launch":
        sound.launch();
        break;
      case "quarterEnd":
        callout(ev.sudden ? "LEVEL" : `END OF Q${ev.quarter}`, ev.sudden ? "SUDDEN DEATH NEXT" : "KNOCKED-OUT PLAYERS GET BACK UP", "#fff", 2200);
        sound.whistle();
        break;
      case "suddenDeath":
        callout("SUDDEN DEATH", "NEXT SCORE, KILL OR WIPE-OUT WINS", "#ff2f3a", 2400);
        break;
      case "goal": {
        const mine = ev.team === 0;
        callout(`+${ev.pts}`, ZONE_NAME[ev.zone] + (ev.by ? ` · ${nick(ev.by)}` : ""), mine ? hex(m.teams[0].def.glow) : "#ff3b3b", 2200);
        feed(`${ev.by ? nick(ev.by) : m.teams[ev.team].def.short} scores ${ev.pts} · ${ev.zone.toUpperCase()}`, hex(m.teams[ev.team].def.glow));
        sound.goal(ev.pts);
        flash(mine ? hex(m.teams[0].def.glow) : "#ff2f3a");
        break;
      }
      case "save":
        feed(`SAVE · ${nick(ev.p)}`, tcol(ev.p));
        popup("SAVED", ev.p.x, 2.6, ev.p.z, "#fff");
        sound.save();
        break;
      case "shot":
        sound.shot(ev.zone);
        if (ev.aerial) popup("SLAM!", ev.p.x, 3, ev.p.z, "#ff2f3a");
        break;
      case "pass":
        sound.whoosh();
        break;
      case "relay":
        if (m.ball.shooter) popup("ONE-TWO", m.ball.x, m.ball.y + 1, m.ball.z, "#6ff6ff");
        break;
      case "catch":
        sound.catchBall();
        break;
      case "steal":
        popup("STEAL", ev.p.x, 2.4, ev.p.z, tcol(ev.p));
        break;
      case "intercept":
        popup("PICKED OFF", ev.p.x, 2.4, ev.p.z, tcol(ev.p));
        break;
      case "fumble":
        popup("FUMBLE", ev.p.x, 2.4, ev.p.z, "#f3c13a");
        break;
      case "act":
        if (ev.kind === "move") sound.whoosh();
        break;
      case "hit": {
        if (ev.dmg >= 14) sound.crunch();
        else sound.punch();
        if (ev.weapon && ["shiv", "chain", "chainsaw"].includes(ev.weapon)) sound.slash();
        if (ev.weapon === "pipe" || ev.weapon === "hammer" || ev.weapon === "shield") sound.clang();
        if (ev.dmg >= 6 && ev.name) popup(ev.dmg >= 15 ? `${ev.name.toUpperCase()} ${ev.dmg}` : String(ev.dmg), ev.x, ev.y + 0.8, ev.z, ev.p.team === 0 ? "#ff6b73" : "#ffffff");
        if (ev.p === m.ctrl && ev.dmg >= 10) flash("#ff2f3a");
        break;
      }
      case "injury":
        if (ev.p.team === 0) {
          feed(`${nick(ev.p)} is injured`, "#f3c13a");
          popup("INJURED", ev.p.x, 2.8, ev.p.z, "#f3c13a");
        }
        break;
      case "vomit":
        sound.vomit();
        popup("BLEUGH", ev.p.x, 2.5, ev.p.z, "#9fd83a");
        break;
      case "ko":
        sound.ko();
        feed(`${nick(ev.src)} ▸ ${nick(ev.p)} · ${ev.name || "KO"}`, tcol(ev.src || null));
        break;
      case "fatality":
        sound.fatality();
        callout("FATALITY", `${nick(ev.p)} · ${ev.name ? ev.name.toUpperCase() : ""}`, "#ff2f3a", 2400);
        feed(`☠ ${nick(ev.src)} killed ${nick(ev.p)} · ${ev.name || ""}`, "#ff2f3a", true);
        flash("#ff2f3a");
        break;
      case "sub":
        feed(`SUB · ${nick(ev.p)} replaces ${nick(ev.out)}`, tcol(ev.p));
        break;
      case "pickup":
        if (ev.p === m.ctrl) {
          toast(`${WEAPONS[ev.weapon].name}! Press L to use it.`);
          sound.ui();
        }
        sound.clang();
        break;
      case "weaponDrop":
        if (ev.chute) sound.clang();
        break;
      case "fire":
        sound.gun(ev.weapon);
        break;
      case "rail":
        sound.rail();
        break;
      case "saw":
        sound.saw();
        break;
      case "explode":
        sound.explode();
        flash("#ff8a2a");
        break;
      case "emp":
        sound.zap(true);
        break;
      case "gas":
        sound.hiss();
        break;
      case "shock":
        sound.zap();
        break;
      case "wallSlam":
        sound.zap();
        if (ev.big) sound.crunch();
        break;
      case "slam":
        sound.crunch();
        feed(`${nick(ev.p)} ${{ suplex: "suplexes", piledriver: "pile-drives", cageslam: "cage-slams" }[ev.id]} ${nick(ev.t)}`, tcol(ev.p));
        break;
      case "crowdThrow":
        sound.crowdThrow();
        break;
      case "crowdLand":
        if (ev.kind === "bottle") sound.glass();
        else if (ev.kind === "battery") sound.zap();
        else sound.thud(false);
        break;
      case "crowdHit":
        feed(`The block hits ${nick(ev.p)} with a ${ev.kind === "slop" ? "tray of slop" : ev.kind}`, "#ff3b3b");
        popup("BONK", ev.p.x, 2.7, ev.p.z, "#ff3b3b");
        break;
      case "riot":
        callout("RIOT!", "THE CELL BLOCK IS LOSING IT", "#ff2f3a", 2000);
        sound.riot();
        break;
      case "block":
        sound.clang();
        break;
      case "incap":
        callout("WIPED OUT", `${m.teams[ev.team].def.name.toUpperCase()} CAN'T STAND`, "#ff2f3a", 2400);
        break;
      case "end": {
        sound.stopMusic();
        const won = ev.winner === 0;
        if (won) sound.win();
        else sound.lose();
        callout(won ? "VICTORY" : "DEFEAT", HOW[ev.how] || "", won ? "#2bd67b" : "#ff2f3a", 3000);
        setTimeout(() => finishMatch(), 3600);
        break;
      }
      default:
        break;
    }
  }
}

function finishMatch() {
  if (resultShown || !match || attract) return;
  resultShown = true;
  const m = match;
  const won = m.winner === 0;
  let rep = null;
  if (mode === "career" && career) {
    rep = C.applyResult(career, summarize(m), oppId);
    if (rep.seasonEnd?.champ) {
      bonus = Math.round(SCORE.title * [0.2, 0.5, 1][LEAGUES.indexOf(rep.seasonEnd.league)]);
    }
    C.save(career);
  }
  endRun(won ? "won" : "lost");
  const score = runScore();
  const deaths = summarize(m).fallen.filter((p) => p.team === 0);
  const champ = rep?.seasonEnd?.champ;
  const title = champ ? (career.champion && rep.seasonEnd.league.id === "geo" ? "WORLD CHAMPIONS" : `${rep.seasonEnd.league.name} CHAMPIONS`) : won ? "VICTORY" : "DEFEAT";
  let html = `<p class="eyebrow">${HOW[m.how] || "FULL TIME"}</p><h2 class="${champ ? "champ" : won ? "win" : "lose"}">${title}</h2>
    <div class="final"><span><small>${esc(m.teams[0].def.short)}</small>${m.goals[0]}</span><span style="color:#59636a">–</span><span><small>${esc(m.teams[1].def.short)}</small>${m.goals[1]}</span></div>
    <p>Match score <strong>${fmt(score)}</strong> · <strong>${pointsFor(score)}</strong> Rarible points${embedded ? " added" : ""}.${bonus ? ` Includes a ${fmt(bonus)} title bonus.` : ""}</p>`;
  if (deaths.length) html += `<div class="obit">☠ ${deaths.map((p) => `#${p.num} “${esc(p.nick)}” ${esc(p.name)}`).join(", ")} ${deaths.length > 1 ? "did" : "did"} not leave the cage.</div>`;
  if (rep) {
    html += `<div class="ledger">${rep.lines.map(([k, v]) => `<div><span>${esc(k)}</span><b>₵${fmt(v)}</b></div>`).join("")}<div class="tot"><span>PRIZE MONEY</span><b>₵${fmt(rep.prize)}</b></div></div>`;
    if (rep.injuries.length) html += `<p>${rep.injuries.length} injured. Heal them in the Block before the next match, or they'll limp and vomit.</p>`;
    if (rep.seasonEnd) {
      const se = rep.seasonEnd;
      html += se.champ
        ? `<p><strong>Title won.</strong> ${career.champion && se.league.id === "geo" ? "Your crew rules the GeoSphere. Defend the crown." : `Promoted to ${C.league(career).name}.`}</p>`
        : `<p>Season over: you finished ${se.place}${["st", "nd", "rd"][se.place - 1] || "th"}. The ${se.league.name} starts again.</p>`;
    }
  }
  html += `<div class="dlg-actions">${mode === "career" ? `<button class="primary" data-act="block">BACK TO THE BLOCK<span>→</span></button>` : `<button class="secondary" data-act="menu">MENU<span>←</span></button><button class="primary" data-act="rematch">REMATCH<span>↻</span></button>`}</div>`;
  openDialog(html, "result");
}

// ---------------------------------------------------------------- dialogs
let dialogType = "";
function openDialog(html, type) {
  dialogType = type;
  $("dialog-body").innerHTML = html;
  const d = $("dialog");
  if (!d.open) d.showModal();
  d.querySelector("button")?.focus();
  status();
}
function closeDialog() {
  const d = $("dialog");
  if (d.open) d.close();
  dialogType = "";
  status();
}
$("dialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  if (dialogType === "pause") resume();
  else if (dialogType === "howto" || dialogType === "continue") closeDialog();
});
$("dialog").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  sound.ui();
  const a = b.dataset.act;
  if (a === "resume") resume();
  else if (a === "block") {
    closeDialog();
    showBlock();
  } else if (a === "menu") {
    closeDialog();
    startAttract();
  } else if (a === "rematch") {
    closeDialog();
    startQuick();
  } else if (a === "forfeit") {
    closeDialog();
    match.paused = false;
    match.finish(1, "forfeit");
  } else if (a === "quit") {
    closeDialog();
    if (cupActive()) endRun("quit");
    startAttract();
  } else if (a === "continue") {
    closeDialog();
    showBlock();
  } else if (a === "new") {
    closeDialog();
    C.wipe();
    career = null;
    showCrews();
  } else if (a === "howto") howTo(true);
  else if (a === "close") closeDialog();
});
function howTo(fromPause = false) {
  openDialog(
    `<p class="eyebrow">HOW TO PLAY</p><h2>Rules of the cage</h2><div class="howto">
    <h3>SCORE</h3><ul><li>Carry the ball through the enemy <b>gate</b> or shoot it in: <b>1</b>. Hit one of the two <b>rings</b>: <b>3</b>. Slam it through the red <b>Eye</b>: <b>5</b>.</li><li>Tap shoot for a low drive at the gate. Hold to charge: half charge aims at a ring, full charge at the Eye. Jump and shoot in the air for an aerial slam at the Eye.</li><li>Four quarters. A draw goes to <b>sudden death</b>: next score, any fatality, or wiping out the other crew wins.</li></ul>
    <h3>CONTROLS</h3><ul><li><kbd>←↑→↓</kbd>/<kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint</li><li><kbd>J</kbd>/<kbd>Z</kbd> with the ball: shoot (hold to charge). Without: tackle, punch combos, slide tackles, body checks, stomps.</li><li><kbd>K</kbd>/<kbd>X</kbd> pass. Tap twice fast for a one-two. Without the ball: switch player.</li><li><kbd>Space</kbd> jump. Jump + <kbd>J</kbd>: aerial slam shot, flying knee or dropkick.</li><li><kbd>L</kbd>/<kbd>C</kbd> use your weapon. Unarmed: grapples (headbutt, suplex, pile-driver, cage slam near the fence, elbow drop on the fallen).</li><li><kbd>P</kbd> pause · <kbd>M</kbd> sound. Gamepad: A shoot, B pass, X weapon, Y jump, triggers sprint.</li></ul>
    <h3>VIOLENCE</h3><ul><li>15 weapons drop from the roof chutes and get thrown in by inmates. Run over one to pick it up.</li><li>Under 80% health your player limps and may vomit. At zero they're knocked out for the quarter, or killed for good.</li><li>The cage is electrified. The crowd throws bottles, bricks and power cells. Watch for the red target on the floor.</li></ul>
    <h3>CAREER</h3><ul><li>Win prize money, heal injuries, train stats, install cybernetics, buy armory kit, hire free agents and set your lineup between matches.</li><li>Top the Cell Block League to reach the Iron Circuit, then the GeoSphere.</li></ul>
    </div><div class="dlg-actions">${fromPause ? `<button class="secondary" data-act="resume">BACK<span>←</span></button>` : `<button class="primary" data-act="close">GOT IT<span>✓</span></button>`}</div>`,
    fromPause ? "pause" : "howto",
  );
}
function pause() {
  if (!active() || match.paused) return;
  match.paused = true;
  setInput(0, 0);
  openDialog(
    `<p class="eyebrow">PAUSED</p><h2>Time out</h2><p>${mode === "career" ? "Forfeiting counts as a loss with the current injuries." : "Quitting ends this match."}</p>
    <div class="dlg-actions"><button class="secondary" data-act="howto">CONTROLS<span>?</span></button><button class="secondary" data-act="${mode === "career" ? "forfeit" : "quit"}">${mode === "career" ? "FORFEIT" : "QUIT"}<span>✕</span></button><button class="primary" data-act="resume">RESUME<span>▶</span></button></div>`,
    "pause",
  );
  sound.suspend();
}
function resume() {
  closeDialog();
  if (match) match.paused = false;
  sound.ensure();
  last = performance.now();
  status();
}

// ---------------------------------------------------------------- platform bridge
function pointsFor(score) {
  return Math.min(POINT_CAP, Math.floor(score / 100));
}
function runScore() {
  return (match && !attract ? match.score[0] : 0) + bonus;
}
function cupActive() {
  return !attract && match && !resultShown;
}
function post(msg) {
  if (embedded) parent.postMessage(msg, location.origin);
}
function publish(final = false) {
  if (attract || !match) return;
  const score = runScore();
  const points = pointsFor(score);
  if (!final && points === sentPoints) return;
  sentPoints = points;
  post({ channel: CH + "-score", version: 1, run: runId, score, points, mode, final });
}
function active() {
  return !attract && match && document.body.dataset.screen === "match" && match.phase !== "end" && match.phase !== "done";
}
function status() {
  post({ channel: CH + "-status", phase: document.body.dataset.screen, paused: !!match?.paused, active: !!active() && !match.paused });
}
function endRun(reason) {
  const score = runScore();
  if (score > best) {
    best = score;
    try {
      localStorage.setItem("abyss-best", String(best));
    } catch {
      /* storage unavailable */
    }
  }
  publish(true);
  post({ channel: CH + "-run-end", version: 1, run: runId, score, points: pointsFor(score), mode, reason });
}

// ---------------------------------------------------------------- input
const keys = new Set();
let touch = { x: 0, z: 0 };
let embedMove = { x: 0, z: 0 };
let sprintHeld = { key: false, touch: false, pad: false, embed: false };
function setInput(x, z) {
  if (!match) return;
  match.input.mx = x;
  match.input.mz = z;
}
function syncInput() {
  if (!match || attract) return;
  let x = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
  let z = (keys.has("down") ? 1 : 0) - (keys.has("up") ? 1 : 0);
  x += touch.x + embedMove.x + pad.x;
  z += touch.z + embedMove.z + pad.z;
  const l = Math.hypot(x, z);
  if (l > 1) {
    x /= l;
    z /= l;
  }
  setInput(x, z);
  match.input.sprint = sprintHeld.key || sprintHeld.touch || sprintHeld.pad || sprintHeld.embed;
}
const KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" };
const ACTMAP = { KeyJ: "shoot", KeyZ: "shoot", KeyK: "pass", KeyX: "pass", Space: "jump", KeyL: "brawl", KeyC: "brawl" };
addEventListener("keydown", (e) => {
  if (e.target.closest?.("select,input")) return;
  if (e.code === "KeyM") return toggleSound();
  if (e.code === "KeyP" || (e.code === "Escape" && !$("dialog").open)) {
    if (active()) {
      e.preventDefault();
      return match.paused ? resume() : pause();
    }
  }
  if (!active() || match.paused) return;
  if (KEYMAP[e.code]) {
    keys.add(KEYMAP[e.code]);
    e.preventDefault();
  }
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") sprintHeld.key = true;
  const a = ACTMAP[e.code];
  if (a) {
    e.preventDefault();
    if (!e.repeat) match.press(a, true);
  }
  syncInput();
});
addEventListener("keyup", (e) => {
  if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]);
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") sprintHeld.key = false;
  const a = ACTMAP[e.code];
  if (a && match && !attract) match.press(a, false);
  syncInput();
});
addEventListener("blur", () => {
  keys.clear();
  sprintHeld = { key: false, touch: false, pad: false, embed: false };
  if (match && !attract) match.press("shoot", false);
  syncInput();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active() && !match.paused) pause();
});
// touch dock
{
  const stick = $("stick");
  const knob = stick.querySelector("i");
  let id = null;
  const move = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dz = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dz);
    if (m > 1) {
      dx /= m;
      dz /= m;
    }
    knob.style.transform = `translate(${dx * 36}px,${dz * 36}px)`;
    touch = { x: Math.abs(dx) > 0.15 ? dx : 0, z: Math.abs(dz) > 0.15 ? dz : 0 };
    syncInput();
  };
  stick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    id = e.pointerId;
    stick.setPointerCapture(id);
    move(e);
  });
  stick.addEventListener("pointermove", (e) => e.pointerId === id && move(e));
  const up = () => {
    id = null;
    knob.style.transform = "";
    touch = { x: 0, z: 0 };
    syncInput();
  };
  stick.addEventListener("pointerup", up);
  stick.addEventListener("pointercancel", up);
  for (const b of $("controls").querySelectorAll("button[data-act]")) {
    const a = b.dataset.act;
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add("held");
      sound.ensure();
      if (!active() || match.paused) return;
      if (a === "sprint") sprintHeld.touch = true;
      else match.press(a, true);
      syncInput();
    });
    const rel = () => {
      b.classList.remove("held");
      if (a === "sprint") sprintHeld.touch = false;
      else if (match && !attract) match.press(a, false);
      syncInput();
    };
    b.addEventListener("pointerup", rel);
    b.addEventListener("pointercancel", rel);
  }
}
// site controls (embedded): the page draws the stick and buttons above its own nav
addEventListener("message", (e) => {
  if (!embedded || e.origin !== location.origin || e.source !== parent) return;
  const d = e.data;
  if (!d || d.channel !== CH + "-control") return;
  if (d.command === "pause") return active() && (match.paused ? resume() : pause());
  if (!active() || match.paused) return;
  if (d.command === "move") {
    const x = Number(d.x);
    const z = Number(d.z);
    embedMove = { x: Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0, z: Number.isFinite(z) ? Math.max(-1, Math.min(1, z)) : 0 };
  } else if (d.command === "sprint") sprintHeld.embed = !!d.pressed;
  else if (["shoot", "pass", "jump", "brawl"].includes(d.command)) match.press(d.command, d.pressed !== false);
  syncInput();
});
// gamepad
const pad = { x: 0, z: 0, prev: [] };
function pollPad() {
  const gp = navigator.getGamepads?.()[0];
  if (!gp) return;
  const dz = (v) => (Math.abs(v) > 0.18 ? v : 0);
  pad.x = dz(gp.axes[0] || 0) + (gp.buttons[15]?.pressed ? 1 : 0) - (gp.buttons[14]?.pressed ? 1 : 0);
  pad.z = dz(gp.axes[1] || 0) + (gp.buttons[13]?.pressed ? 1 : 0) - (gp.buttons[12]?.pressed ? 1 : 0);
  const map = { 0: "shoot", 1: "pass", 2: "brawl", 3: "jump" };
  const now = gp.buttons.map((b) => b.pressed);
  if (active() && !match.paused) {
    for (const [i, a] of Object.entries(map)) {
      if (now[i] && !pad.prev[i]) match.press(a, true);
      if (!now[i] && pad.prev[i]) match.press(a, false);
    }
    sprintHeld.pad = !!(now[6] || now[7] || now[5] || now[4]);
  }
  if (now[9] && !pad.prev[9] && active()) match.paused ? resume() : pause();
  pad.prev = now;
  syncInput();
}

// ---------------------------------------------------------------- buttons
function toggleSound() {
  muted = !muted;
  sound.setMuted(muted);
  $("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("sound").setAttribute("aria-pressed", String(!muted));
  try {
    localStorage.setItem("abyss-muted", muted ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}
function toggleEffects() {
  effects = !effects;
  view.setEffects(effects);
  $("effects").textContent = effects ? "FX · FULL" : "FX · LITE";
  $("effects").setAttribute("aria-pressed", String(effects));
  try {
    localStorage.setItem("abyss-effects", effects ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}
$("sound").addEventListener("click", () => {
  sound.ensure();
  toggleSound();
});
$("effects").addEventListener("click", toggleEffects);
$("pause").addEventListener("click", () => (active() ? (match.paused ? resume() : pause()) : null));
$("career-btn").addEventListener("click", () => {
  sound.ensure();
  sound.ui();
  if (career) {
    openDialog(
      `<p class="eyebrow">CAREER</p><h2>${esc(C.crewOf(career).name)}</h2><p>${C.league(career).name} · round ${career.season.round + 1} · ₵${fmt(career.credits)} · ${career.record.w}W ${career.record.l}L</p><div class="dlg-actions"><button class="secondary" data-act="new">NEW CAREER<span>✕</span></button><button class="primary" data-act="continue">CONTINUE<span>→</span></button></div>`,
      "continue",
    );
  } else showCrews();
});
$("quick-btn").addEventListener("click", showQuick);
$("howto-btn").addEventListener("click", () => {
  sound.ensure();
  howTo(false);
});
$("q-start").addEventListener("click", startQuick);
for (const b of document.querySelectorAll("[data-back]")) b.addEventListener("click", () => screen("title"));
$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) {
    sound.ui();
    setTab(b.dataset.tab);
  }
});
$("heal-all").addEventListener("click", () => {
  if (C.healAll(career)) {
    sound.ui();
    C.save(career);
    toast("Whole crew patched up.");
  }
  renderBlock();
});
$("b-menu").addEventListener("click", () => startAttract());
$("b-play").addEventListener("click", startCareerMatch);
$("sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
$("effects").textContent = effects ? "FX · FULL" : "FX · LITE";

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
    match.update(dt);
    handleEvents();
    view.update(match.slow > 0 ? dt * 0.35 : dt);
    if (!attract) sound.setHype(Math.min(1, match.hype));
    if (attract && match.phase === "done") startAttract();
  }
  renderHud(dt);
  publish();
  if (draw) view.render();
  if (!capture && effects && dt > 1 / 28 && !attract) {
    if (++slowFrames > 180) {
      toggleEffects();
      toast("Switched to FX lite for a smoother match.");
      slowFrames = 0;
    }
  } else slowFrames = Math.max(0, slowFrames - 1);
}

// ---------------------------------------------------------------- boot
startAttract();
if (view.fallback) {
  $("career-btn").disabled = true;
  $("quick-btn").disabled = true;
}
if (capture) {
  window.__abyss = {
    view,
    C,
    get match() {
      return match;
    },
    get career() {
      return career;
    },
    play(crew = "reapers", opp = "oni", arena = null, seed = 9, human = null) {
      const cr = CREWS.find((c) => c.id === crew) || CREWS[0];
      const o = OPPONENTS[opp];
      mode = "quick";
      attract = false;
      view.attract = false;
      resultShown = false;
      match = new Match({ home: { def: cr, roster: makeRoster(seed, 6, cr.bias), level: 3 }, away: { def: o, roster: makeRoster(seed + 3, o.level), level: 3 }, human, arena: arena || o.arena, seed });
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
    showCrews,
    showBlock,
    showQuick,
    newCareer(id = "reapers") {
      career = C.newCareer(id, 77);
      return career;
    },
    showVs,
    finishMatch,
  };
} else {
  if (params.has("debug")) window.__abyssDebug = { view, get match() { return match; }, get career() { return career; } };
  requestAnimationFrame(frame);
}
