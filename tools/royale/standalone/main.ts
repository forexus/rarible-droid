// Standalone build of Rarible Royale (solo vs bots), used to play outside the Rarible Droid app.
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
  if (!nameIn.value) nameIn.value = p.name || "Droid";
}
renderProfile();
botsIn.addEventListener("input", () => (botsOut.textContent = botsIn.value));

const tips = [
  ["Keycards", "Each world boss drops a Rarible Keycard. It opens the Gorge Bunker, the Apache or a tank."],
  ["High ground", "Skyscraper roofs, the observatory on Mount Rare and the temple pillars hide legendary chests."],
  ["Pick your landing zone", "Click the map before the match. Nobody sees your pick. Open the parachute with Space below 1,500 m."],
  ["Rarible Motors LB 25", "The fastest car on the island. Look for yellow dots on the map in Rarible City."],
  ["Storm", "The purple wall shrinks every few minutes. Grab a vehicle if you're far out."],
  ["Every floor", "Every building has stairs to every floor and the roof. Roofs fade away when you step inside."],
];
let tipI = 0;
function showTip() {
  $("tipT").textContent = tips[tipI][0];
  $("tipB").textContent = tips[tipI][1];
  tipI = (tipI + 1) % tips.length;
}

async function play() {
  const name = (nameIn.value || "Droid").trim().slice(0, 16);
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
      bots: +botsIn.value,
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
  const name = (nameIn.value || "Droid").trim().slice(0, 16);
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
$("planet").addEventListener("click", () => void explore());
$("leave").addEventListener("click", () => leave());
