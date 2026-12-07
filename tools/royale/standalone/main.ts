// Standalone build of Primal Royale (solo vs bots), used to play outside the Rarible Droid app.
import { setAssetBase } from "../../../src/lib/royale/assets";
import { levelFromXp, levelName, loadProfile, saveProfile } from "../../../src/lib/royale/game/progression";
import type { RoyaleHandle } from "../../../src/lib/royale/game/game";

setAssetBase("royale/", { packed: true });

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lobby = $("lobby"), stage = $("stage"), mount = $("mount"), loading = $("loading");
const bar = $("bar"), pct = $("pct"), label = $("label"), err = $("err");
const nameIn = $<HTMLInputElement>("callsign"), botsIn = $<HTMLInputElement>("bots"), botsOut = $("botsOut");
let handle: RoyaleHandle | null = null;

function renderProfile() {
  const p = loadProfile();
  const lv = levelFromXp(p.xp);
  $("lvl").textContent = `Lv ${lv.level}`;
  $("lvlName").textContent = levelName(lv.level);
  $("stats").textContent = `${p.matches} matches · ${p.wins} wins · ${p.kills} kills`;
  if (!nameIn.value) nameIn.value = p.name && p.name !== "Droid" ? p.name : "Ape";
}
renderProfile();

// ape picker: remembered per browser
const APE_KEY = "primal-royale-ape";
let ape = 0;
try {
  ape = Math.max(0, Math.min(7, Number(localStorage.getItem(APE_KEY) ?? 0) || 0));
} catch {
  /* storage blocked */
}
const apeBtns = [...document.querySelectorAll<HTMLButtonElement>("#apes [data-ape]")];
function pickApe(i: number) {
  ape = i;
  apeBtns.forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.ape! === i)));
  try {
    localStorage.setItem(APE_KEY, String(i));
  } catch {
    /* storage blocked */
  }
}
apeBtns.forEach((b) => b.addEventListener("click", () => pickApe(+b.dataset.ape!)));
pickApe(ape);
botsIn.addEventListener("input", () => (botsOut.textContent = botsIn.value));

const tips = [
  ["Keycards", "Warhead, the mech, guards a different district every match. Its Primal Keycard opens the Command Bunker, the Apache or a tank."],
  ["Hoists and ziplines", "Every tower has a hoist on its front. From the roof, cables run down to the lower roofs."],
  ["Total Annihilation", "Hold more control points than your rivals and they bleed tickets. A team at zero is out."],
  ["Your squad", "You lead a squad of ten. T switches their order: follow me, attack the objective, hold here. Park a truck next to them and they climb in."],
  ["Air defence", "Every enemy-held point has a flak gun. Fly low or stay out of its range."],
  ["Weapon crates", "Carved crates lashed with rope and bone hold the loot. A golden glow means nobody has opened it yet."],
  ["Headshots count", "Hits land where they land: heads take the full multiplier, arms and legs take less."],
  ["Primaltador", "The fastest car on the planet. Look for it parked in City Center."],
  ["Storm", "The purple wall shrinks every few minutes. Grab a vehicle if you're far out."],
  ["Helicopters", "They stand on the Airfield apron. One more waits at the Resort, the Base and the Command Center."],
];
let tipI = 0;
function showTip() {
  $("tipT").textContent = tips[tipI][0];
  $("tipB").textContent = tips[tipI][1];
  tipI = (tipI + 1) % tips.length;
}

async function play(mode: "royale" | "annihilation" = "royale") {
  const name = (nameIn.value || "Ape").trim().slice(0, 16);
  const p = loadProfile();
  p.name = name;
  saveProfile(p);
  lobby.hidden = true;
  stage.hidden = false;
  loading.hidden = false;
  err.hidden = true;
  showTip();
  const tipTimer = setInterval(showTip, 4500);
  try {
    const { mountRoyale } = await import("../../../src/lib/royale/game/game");
    handle = await mountRoyale({
      container: mount,
      online: false,
      name,
      ape,
      bots: mode === "annihilation" ? 249 : +botsIn.value,
      mode,
      night: ($("night") as HTMLInputElement).checked,
      onProgress: (v, l) => {
        bar.style.width = `${Math.max(3, v * 100)}%`;
        pct.textContent = `${Math.round(v * 100)}%`;
        label.textContent = l;
        if (v >= 1) loading.hidden = true;
      },
      onExit: () => leave(),
    });
  } catch (e) {
    err.hidden = false;
    err.textContent = `Could not start the game: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    clearInterval(tipTimer);
  }
}

async function explore() {
  const name = (nameIn.value || "Ape").trim().slice(0, 16);
  lobby.hidden = true;
  stage.hidden = false;
  loading.hidden = false;
  err.hidden = true;
  $("tipT").textContent = "Walk all the way round";
  $("tipB").textContent = "The planet is 10.7 km around. Gravity pulls to its centre, so keep walking and you come back where you started.";
  try {
    const { mountPlanet } = await import("../../../src/lib/royale/planet/game");
    handle = (await mountPlanet({
      container: mount,
      name,
      onProgress: (v, l) => {
        bar.style.width = `${Math.max(3, v * 100)}%`;
        pct.textContent = `${Math.round(v * 100)}%`;
        label.textContent = l;
        if (v >= 1) loading.hidden = true;
      },
      onExit: () => leave(),
    })) as unknown as RoyaleHandle;
  } catch (e) {
    err.hidden = false;
    err.textContent = `Could not load the planet: ${e instanceof Error ? e.message : String(e)}`;
  }
}

function leave() {
  handle?.dispose();
  handle = null;
  mount.innerHTML = "";
  stage.hidden = true;
  lobby.hidden = false;
  renderProfile();
}

$("play").addEventListener("click", () => void play());
$("ta").addEventListener("click", () => void play("annihilation"));
$("planet").addEventListener("click", () => void explore());
$("leave").addEventListener("click", () => leave());
