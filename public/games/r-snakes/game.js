/* R-Snakes: the run (thirty sectors, three lives), the interface and the input.
   The rules live in engine.js and the 3D picture in renderer.js. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id), { Game, STAGES, WORLDS, FACES, WORD } = RSnake;
  const abort = new AbortController(), on = (el, event, fn) => el.addEventListener(event, fn, { signal: abort.signal });
  const audio = new RSnakeAudio(), canvas = $('scene'), radar = $('radar').getContext('2d');
  const embedded = window.parent !== window, touch = matchMedia('(pointer: coarse)').matches;
  const LIVES = 3, MAX_LIVES = 5, LAST = STAGES.length - 1;
  const REASONS = {
    'REACTOR TIMEOUT': 'Time ran out. The core has detonated.', 'EDGE COLLISION': 'You went over a bare edge.', 'TAIL COLLISION': 'You crossed your own trail.',
    'BARRIER COLLISION': 'You hit a barrier.', 'VENT BLAST': 'A vent fired under you.', 'DRONE COLLISION': 'A patrol drone caught you.', LEFT: 'You ended the run.',
  };
  let settingsFromPause = false;   // the settings panel was opened from the pause panel
  let renderer, game = new Game({ seed: 2026 }), state = 'loading', run = null, last = 0, raf = 0, time = 0, hudClock = 0, impact = 0, bolt = 0, shake = 0, contextLost = false, arming = false, siteControls = false, timers = [];
  const held = new Set();
  const prefs = { sound: true, music: true, fx: !matchMedia('(prefers-reduced-motion: reduce)').matches, camera: 'chase' }, stats = { best: 0, sector: 0, runs: 0 };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('rarible-droid-r-snakes-prefs') || '{}')); Object.assign(stats, JSON.parse(localStorage.getItem('rarible-droid-r-snakes-stats') || '{}')); stats.best = Math.max(stats.best, Number(localStorage.getItem('rarible-droid-r-snakes-best')) || 0); } catch { /* private mode */ }
  const save = () => { try { localStorage.setItem('rarible-droid-r-snakes-prefs', JSON.stringify(prefs)); localStorage.setItem('rarible-droid-r-snakes-stats', JSON.stringify(stats)); } catch { /* private mode */ } };
  const show = (id, visible = true) => { $(id).hidden = !visible; };
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
  const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

  try { renderer = new RSnakeRenderer(canvas); renderer.fx = prefs.fx; renderer.load(game); renderer.camera = 'orbit'; }
  catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; state = 'error'; return; }

  /* ---------- talking to the Rarible Droid page around the game ---------- */
  function host(event, detail = {}) {
    window.dispatchEvent(new CustomEvent('rsnakes:' + event, { detail }));
    if (embedded) window.parent.postMessage({ source: 'rarible-droid-r-snakes', version: 2, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
  }
  const inRun = () => ['card', 'count', 'playing', 'clear', 'dead'].includes(state);
  function status() {
    host('status', { mode: inRun() ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? run.score : 0, level: run ? run.level + 1 : 0, lives: run ? run.lives : 0 });
    const bar = touch && !siteControls && inRun();   // on its own (not inside the site) the game draws the same control bar itself
    show('rsTouch', bar); $('app').classList.toggle('touchbar', bar);
  }
  on(window, 'message', (event) => {
    if (location.origin !== 'null' && event.origin !== location.origin) return;
    const data = event.data; if (!data || data.source !== 'rarible-droid-host') return;
    switch (data.command) {
      case 'start': arming = false; beginRun(); break;
      case 'deny': arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; break;
      case 'site-controls': if (!siteControls) { siteControls = true; status(); } break;
      case 'turn': turn(data.delta === 1 ? 1 : -1); break;
      case 'drive': if (data.id === 'turbo' || data.id === 'brake') setHeld(data.id, data.on === true); break;
      case 'release': clearInput(); break;
      case 'camera': toggleCamera(); break;
      case 'pause': pause(); break;
    }
  });

  /* ---------- small pieces of interface ---------- */
  function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
  function banner(text, sub, kind = '') { $('banner').innerHTML = ''; const b = document.createElement('div'); b.className = 'b ' + kind; b.textContent = text; if (sub) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = sub; b.appendChild(s); } $('banner').appendChild(b); show('banner'); }
  const WORLD_COLORS = ['#fbf000', '#bd6bff', '#ff6b0f', '#73e6ff', '#40ff73'];   // the interface picks up the colour of the world
  function worldColour(world) { $('app').style.setProperty('--world', WORLD_COLORS[world] || WORLD_COLORS[0]); }
  function setCamera(name) { prefs.camera = name === 'overhead' ? 'overhead' : 'chase'; if (state !== 'menu' && state !== 'over') { renderer.camera = prefs.camera; renderer.resetCamera = true; } $('oChase').classList.toggle('on', prefs.camera === 'chase'); $('oOver').classList.toggle('on', prefs.camera === 'overhead'); save(); }
  function toggleCamera() { setCamera(prefs.camera === 'chase' ? 'overhead' : 'chase'); toast(prefs.camera === 'chase' ? 'CHASE CAMERA' : 'OVERHEAD CAMERA'); }
  function applyPrefs() { audio.enabled = prefs.sound; audio.music = prefs.music; renderer.fx = prefs.fx; $('oSound').classList.toggle('on', prefs.sound); $('oMusic').classList.toggle('on', prefs.music); $('oFx').classList.toggle('on', prefs.fx); if (!prefs.fx) { renderer.particles = []; impact = bolt = shake = 0; } }
  function menuStats() { $('sBest').textContent = fmt(stats.best); $('sSector').textContent = stats.sector ? stats.sector + '/30' : '–'; $('sRuns').textContent = fmt(stats.runs); }

  /* ---------- input ---------- */
  function setHeld(key, value) { if (value) held.add(key); else held.delete(key); updateDrive(); }
  function updateDrive() {
    game.boost = state === 'playing' && (held.has('turbo') || held.has('Shift') || held.has('w') || held.has('ArrowUp'));
    game.brake = state === 'playing' && !game.boost && (held.has('brake') || held.has(' ') || held.has('s') || held.has('ArrowDown'));
    $('tTurbo').classList.toggle('on', game.boost); $('tBrake').classList.toggle('on', game.brake);
  }
  function clearInput() { held.clear(); game.boost = false; game.brake = false; game.turns = []; $('tTurbo').classList.remove('on'); $('tBrake').classList.remove('on'); }
  function turn(delta) { if (state === 'playing' && game.turn(delta)) audio.play('turn'); }

  /* ---------- the run ---------- */
  function toMenu() {
    cancelTimers(); clearInput(); state = 'menu'; run = null; arming = false;
    game = new Game({ level: 0, seed: 2026 }); renderer.load(game); renderer.camera = 'orbit'; worldColour(0);
    for (const id of ['hud', 'card', 'count', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
    $('bPlay').disabled = false; menuStats(); show('menu'); audio.pause(); status();
  }
  function start() {   // Play: inside the site, the page takes the stake first and answers "start"
    if (arming || inRun()) return; audio.start().catch(() => {}); audio.play('ui');
    if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
    beginRun();
  }
  function beginRun() {
    run = { level: 0, score: 0, lives: LIVES, letters: 0, energy: 0 }; stats.runs++; save();
    for (const id of ['menu', 'results', 'how', 'settings']) show(id, false);
    $('bPlay').disabled = false; $('bAgain').disabled = false;
    host('start', { level: 1 }); loadLevel(true);
  }
  /* Load the run's current sector, show its card, count down, go. */
  function loadLevel(fresh) {
    cancelTimers(); clearInput(); impact = shake = bolt = 0;
    game = new Game({ level: run.level, score: run.score, letters: run.letters }); renderer.load(game); renderer.camera = prefs.camera; renderer.resetCamera = true;
    const cfg = game.config, world = WORLDS[cfg.world]; worldColour(cfg.world);
    $('cKind').textContent = `WORLD ${cfg.world + 1} · ${world.name}`; $('cTitle').textContent = cfg.name; $('cRound').textContent = `SECTOR ${run.level + 1} / ${STAGES.length}`;
    $('cDesc').textContent = fresh ? cfg.description : 'Try again. ' + (run.lives === 1 ? 'Last life.' : run.lives + ' lives left.');
    show('banner', false); show('pause', false); show('hud'); show('card'); state = 'card'; updateHud(); drawRadar(); status();
    audio.start().catch(() => {});
    later(fresh && cfg.slot === 0 ? 2.6 : 1.7, () => { show('card', false); countdown(3); });
  }
  function countdown(n) {
    state = 'count'; const box = $('count'); box.innerHTML = ''; const s = document.createElement('span'); s.textContent = n > 0 ? String(n) : 'GO'; if (n === 0) s.className = 'go'; box.appendChild(s); show('count');
    audio.play(n > 0 ? 'count' : 'go');
    if (n === 0) { game.start(); state = 'playing'; status(); canvas.focus({ preventScroll: true }); later(0.6, () => show('count', false)); return; }
    later(0.55, () => countdown(n - 1));
  }
  function pause() {
    if (state !== 'playing') return; game.pause(); state = 'paused'; clearInput(); audio.pause();
    $('pCopy').textContent = `Sector ${run.level + 1} of ${STAGES.length} · ${fmt(game.score)} points · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'}`; show('pause'); status();
  }
  function resume() { if (state !== 'paused' || contextLost) return; settingsFromPause = false; show('pause', false); show('settings', false); game.start(); state = 'playing'; clearInput(); audio.start().catch(() => {}); canvas.focus({ preventScroll: true }); status(); }
  function cleared(bonus) {
    state = 'clear'; clearInput(); run.score = game.score; run.letters = game.letters >= 7 ? 0 : game.letters; run.energy += game.collected;
    audio.play('win'); bolt = prefs.fx ? .8 : 0;
    if (run.level >= LAST) { banner('ALL CLEAR', `Time bonus +${fmt(bonus)}`, 'w'); status(); later(2.6, () => finish(true)); return; }
    const worldDone = game.config.slot === 5;
    if (worldDone && run.lives < MAX_LIVES) run.lives++;
    banner(worldDone ? 'WORLD CLEAR' : 'SECTOR CLEAR', `Time bonus +${fmt(bonus)}` + (worldDone ? ' · +1 life' : ''), worldDone ? 'w' : 'q'); updateHud(); status();
    later(worldDone ? 2.8 : 2.0, () => { run.level++; loadLevel(true); });
  }
  function died(reason) {
    state = 'dead'; clearInput(); run.score = game.score; run.letters = game.letters >= 7 ? 0 : game.letters; run.energy += game.collected; run.lives--;
    audio.play('explosion'); impact = prefs.fx ? 1 : 0; shake = prefs.fx ? 15 : 0; renderer.burst(game.head, [1, .65, .05], 130);
    updateHud(); status();
    if (run.lives <= 0) { banner('SIGNAL LOST', REASONS[reason] || '', 'e'); later(2.4, () => finish(false, reason)); return; }
    banner(reason === 'REACTOR TIMEOUT' ? 'MELTDOWN' : 'CRASH', (REASONS[reason] || '') + ` ${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left.`, 'e');
    later(2.2, () => loadLevel(false));
  }
  /* The run is over: out of lives, ended from the pause menu, or all thirty sectors cleared. */
  function finish(won, reason) {
    cancelTimers(); clearInput(); state = 'over';
    const sector = run.level + 1, cfg = STAGES[run.level];
    stats.best = Math.max(stats.best, run.score); stats.sector = Math.max(stats.sector, won ? STAGES.length : sector); save();
    for (const id of ['hud', 'card', 'count', 'banner', 'pause', 'settings']) show(id, false);
    $('rTitle').textContent = won ? 'Reactor conquered' : 'Run over'; $('rSub').textContent = won ? 'ALL 30 SECTORS' : `SECTOR ${sector} / ${STAGES.length}`;
    $('rCopy').textContent = won ? 'Every world is yours. The final core is stable.' : (REASONS[reason] || 'The run has ended.') + ' Every run starts again at sector 1.';
    $('rGrid').innerHTML = `<div><b>${fmt(run.score)}</b>SCORE</div><div><b>${sector}/${STAGES.length}</b>SECTOR</div><div><b>${cfg.world + 1}/5</b>WORLD</div><div><b>${fmt(run.energy)}</b>ENERGY</div><div><b>${fmt(stats.best)}</b>BEST</div>`;
    $('bAgain').disabled = false; show('results'); renderer.camera = 'orbit'; audio.pause();
    host('gameover', { score: run.score, level: sector, won, reason: reason || null }); status();
  }
  function process() {
    for (const e of game.events.splice(0)) {
      switch (e.type) {
        case 'pellet': audio.play('pellet', 1 + (game.collected % 5) * .035); renderer.burst(e.cell); if (game.config.quota - game.collected === 3) toast('3 TO GO'); break;
        case 'letter': audio.play('letter', 1 + game.letters * .04); renderer.burst(e.cell, [1, 1, .35], 35); toast(`LETTER ${e.letter} · +25`); bolt = prefs.fx ? .22 : 0; break;
        case 'word': audio.play('life'); if (run.lives < MAX_LIVES) run.lives++; toast('RARIBLE · +250 · +1 LIFE'); bolt = prefs.fx ? .8 : 0; break;
        case 'shield': audio.play('shield'); toast('SHIELD · 12 SECONDS'); renderer.burst(e.cell, [.6, .85, 1]); break;
        case 'booster': audio.play('booster'); toast('BOOSTER · +8 SECONDS'); renderer.burst(e.cell, [1, .6, .1], 35); bolt = prefs.fx ? .5 : 0; break;
        case 'edge': audio.play('edge'); toast(FACES[e.face].name); break;
        case 'portal': audio.play('portal'); renderer.burst(e.from, [.72, .5, 1], 26); renderer.burst(e.cell, [.72, .5, 1], 26); break;
        case 'shield-hit': audio.play('impact'); impact = prefs.fx ? .4 : 0; shake = prefs.fx ? 5 : 0; toast('COLLISION ABSORBED');
          if (e.rebuilt) { const eye = renderer.eye.slice(), target = renderer.target.slice(), up = renderer.up.slice(); renderer.load(game); renderer.eye = eye; renderer.target = target; renderer.up = up; renderer.resetCamera = false; }   // a broken barrier has to leave the picture
          break;
        case 'turbo': audio.play('booster', .7); break;
        case 'won': cleared(e.bonus); break;
        case 'lost': died(e.reason); break;
      }
      if (e.value) host('score', { score: game.score, value: e.value, kind: e.type, level: game.level + 1 });
    }
  }

  /* ---------- heads-up display ---------- */
  let powerSig = '';
  function updateHud() {
    if (!run) return; const cfg = game.config;
    $('hWorld').textContent = `WORLD ${cfg.world + 1} · ${WORLDS[cfg.world].name}`; $('hName').textContent = `${String(game.level + 1).padStart(2, '0')} · ${cfg.name}`;
    const t = Math.max(0, game.time); $('hTimer').textContent = Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); $('hTimer').classList.toggle('hot', t < 15 && state === 'playing');
    $('hCount').textContent = `${Math.min(game.collected, cfg.quota)}/${cfg.quota}`; $('hScore').textContent = fmt(game.score);
    $('hLives').firstElementChild.textContent = '♥'.repeat(Math.max(0, run.lives)) || '–';
    [...$('hLetters').children].forEach((el, i) => el.classList.toggle('on', i < game.letters));
    const powers = [game.shield > 0 ? ['◇', 'SHIELD', game.shield / 12, 'cy'] : null, game.phase > 0 ? ['ϟ', 'PHASE', game.phase / 7, ''] : null].filter(Boolean), sig = powers.map((p) => p[1]).join();
    if (sig !== powerSig) { powerSig = sig; $('hPowers').innerHTML = powers.map((p) => `<div class="pw ${p[3]}"><i>${p[0]}</i>${p[1]}<div class="fill"></div></div>`).join(''); }
    powers.forEach((p, i) => { $('hPowers').children[i].lastElementChild.style.width = Math.round(p[2] * 100) + '%'; });
    $('hMeterF').style.width = game.energy + '%'; $('hMeterT').textContent = game.boost ? 'TURBO' : game.brake ? 'BRAKE' : game.driveLocked ? 'RECHARGING' : 'DRIVE';
    $('hMeter').classList.toggle('low', game.driveLocked || game.energy < 15); $('hMeter').classList.toggle('hot', game.boost);
    $('speed').style.opacity = game.boost && state === 'playing' && prefs.fx ? .55 : 0;
  }
  function drawRadar() {
    const w = 216, n = game.n, size = (w - 16) / n, o = 8, fi = game.head.f;
    radar.clearRect(0, 0, w, w); radar.strokeStyle = 'rgba(56,232,255,.16)'; radar.lineWidth = 1;
    for (let i = 0; i <= n; i++) { radar.beginPath(); radar.moveTo(o + i * size, o); radar.lineTo(o + i * size, o + n * size); radar.stroke(); radar.beginPath(); radar.moveTo(o, o + i * size); radar.lineTo(o + n * size, o + i * size); radar.stroke(); }
    const draw = (c, color, inset = 1) => { radar.fillStyle = color; radar.fillRect(o + c.x * size + inset, o + (n - 1 - c.y) * size + inset, size - inset * 2, size - inset * 2); };
    for (const k of game.obstacles) { const [f, x, y] = k.split(':').map(Number); if (f === fi) draw({ x, y }, '#5b6a8e'); }
    for (const pair of game.portals) for (const c of pair) if (c.f === fi) draw(c, '#b388ff', size * .12);
    for (const v of game.vents) if (v.f === fi) draw(v, game.ventState(v) === 2 ? '#ff5a1f' : game.ventState(v) === 1 ? '#b8501c' : '#5a2a14', size * .12);
    for (const d of game.drones) { const c = d.cells[d.i]; if (c.f === fi) draw(c, '#ff4d6d', size * .1); }
    for (const item of game.items.values()) if (item.f === fi) draw(item, item.type === 'shield' ? '#a9dfff' : item.type === 'booster' ? '#ffac40' : item.type === 'letter' ? '#ffffff' : '#fbf000', size * .25);
    for (let i = game.body.length - 1; i >= 0; i--) if (game.body[i].f === fi) draw(game.body[i], i === 0 ? '#ffffff' : '#9aa32a', 1.2);
    radar.strokeStyle = '#38e8ff'; radar.lineWidth = 2; radar.strokeRect(o, o, n * size, n * size);
  }
  const labelNodes = new Map();
  function labels() {
    const items = inRun() || state === 'paused' ? renderer.projectedItems || [] : [], w = canvas.clientWidth, h = canvas.clientHeight, live = new Set(), layer = $('item-labels');
    for (const item of items) {
      if (item.type === 'pellet') continue; live.add(item.key);
      let el = labelNodes.get(item.key); if (!el) { el = document.createElement('span'); layer.appendChild(el); labelNodes.set(item.key, el); }
      const cls = 'item-label' + (item.type === 'letter' ? '' : ' special'), text = item.type === 'letter' ? item.letter : item.type === 'shield' ? '◇' : 'ϟ';
      if (el.className !== cls) el.className = cls; if (el.textContent !== text) el.textContent = text;
      el.hidden = !(item.visible && item.x > 12 && item.x < w - 12 && item.y > 70 && item.y < h - 40 && item.f === game.head.f);
      if (!el.hidden) { el.style.left = item.x.toFixed(1) + 'px'; el.style.top = (item.y - 12).toFixed(1) + 'px'; }
    }
    for (const [k, el] of labelNodes) if (!live.has(k)) { el.remove(); labelNodes.delete(k); }
  }

  /* ---------- the loop ---------- */
  function frame(now) {
    if (state === 'destroyed') return;
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; time += dt;
    if (state === 'playing') { updateDrive(); game.update(dt); process(); }
    if (!contextLost) { renderer.render(dt, state === 'playing' ? 'playing' : state === 'dead' ? 'lost' : state === 'clear' ? 'won' : state === 'menu' || state === 'over' ? 'menu' : 'ready'); labels(); audio.update(game.speed(), game.boost, game.brake, state === 'playing'); }
    hudClock += dt; if (hudClock > .08) { hudClock = 0; if (state !== 'menu' && state !== 'over') { updateHud(); drawRadar(); } }
    impact = Math.max(0, impact - dt * 1.5); bolt = Math.max(0, bolt - dt * 2); shake = Math.max(0, shake - dt * 15);
    $('flash').style.opacity = impact * .5; $('lightning-fx').style.opacity = bolt * (.6 + .4 * Math.sin(time * 70));
    canvas.style.transform = shake && prefs.fx ? `translate(${(Math.random() - .5) * shake}px,${(Math.random() - .5) * shake}px)` : '';
    raf = requestAnimationFrame(frame);
  }

  /* ---------- wiring ---------- */
  on(document, 'keydown', (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', 'Shift', ' ', 'p', 'c', 'Escape', 'Enter'].includes(k)) return;
    e.preventDefault();
    if (!e.repeat) {
      if (k === 'ArrowLeft' || k === 'a') turn(-1); if (k === 'ArrowRight' || k === 'd') turn(1); if (k === 'c' && inRun()) toggleCamera();
      if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); }
      if (k === 'Enter') { if (state === 'menu' && $('how').hidden && $('settings').hidden) start(); else if (state === 'over') start(); else if (state === 'paused') resume(); }
    }
    setHeld(k, true);
  });
  on(document, 'keyup', (e) => setHeld(e.key.length === 1 ? e.key.toLowerCase() : e.key, false));
  on(window, 'blur', () => { clearInput(); pause(); });
  on(document, 'visibilitychange', () => { if (document.hidden) { clearInput(); pause(); } });
  on(canvas, 'pointerdown', () => canvas.focus({ preventScroll: true }));
  for (const [id, delta] of [['tLeft', -1], ['tRight', 1]]) { on($(id), 'pointerdown', (e) => { e.preventDefault(); $(id).classList.add('on'); turn(delta); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on($(id), ev, () => $(id).classList.remove('on')); }
  for (const [id, name] of [['tTurbo', 'turbo'], ['tBrake', 'brake']]) { on($(id), 'pointerdown', (e) => { e.preventDefault(); try { $(id).setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } setHeld(name, true); }); for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) on($(id), ev, () => setHeld(name, false)); }
  on($('tCam'), 'pointerdown', (e) => { e.preventDefault(); toggleCamera(); });
  $('bPlay').onclick = start; $('bAgain').onclick = start; $('bMenu').onclick = () => { audio.play('ui'); toMenu(); };
  $('bHow').onclick = () => { audio.start().catch(() => {}); audio.play('ui'); show('how'); }; $('bSettings').onclick = () => { audio.start().catch(() => {}); audio.play('ui'); show('settings'); }; $('bPSettings').onclick = () => { audio.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); };   // settings takes the place of the pause panel
  document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { audio.play('ui'); b.closest('.ui').hidden = true; if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } }; });   // Done brings the pause panel back
  $('bPause').onclick = () => (state === 'paused' ? resume() : pause()); $('bResume').onclick = resume; $('bCam').onclick = toggleCamera;
  $('bQuit').onclick = () => { if (state !== 'paused') return; run.score = game.score; run.energy += game.collected; finish(false, 'LEFT'); };
  $('oSound').onclick = () => { prefs.sound = !prefs.sound; applyPrefs(); save(); }; $('oMusic').onclick = () => { prefs.music = !prefs.music; applyPrefs(); save(); }; $('oFx').onclick = () => { prefs.fx = !prefs.fx; applyPrefs(); save(); };
  $('oChase').onclick = () => setCamera('chase'); $('oOver').onclick = () => setCamera('overhead');
  on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); contextLost = true; pause(); $('pCopy').textContent = 'The 3D picture was lost. Reload the page to carry on.'; });

  window.RSnakes = {
    version: '2.0.0', pause, resume, nudge(delta) { turn(delta); }, drive(id, held_) { setHeld(id, !!held_); },
    getState: () => ({ status: inRun() ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? (inRun() || state === 'paused' ? game.score : run.score) : 0, level: run ? run.level + 1 : 0, lives: run ? run.lives : 0, time: game.time, collected: game.collected, letters: WORD.slice(0, game.letters), surface: FACES[game.head.f].name }),
    setVolume: (v) => { if (audio.master) audio.master.gain.value = Math.max(0, Math.min(1, +v || 0)); },
    destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); abort.abort(); audio.destroy(); renderer.destroy(); },
    // test hooks
    _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, skip() { if (state === 'playing') { game.collected = game.config.quota; game.status = 'won'; game.events.push({ type: 'won', bonus: 0 }); } }, kill(reason = 'BARRIER COLLISION') { if (state === 'playing') game.lose(reason); }, jump(level) { if (run) { run.level = level; loadLevel(true); } } },
  };
  applyPrefs(); setCamera(prefs.camera); toMenu(); raf = requestAnimationFrame(frame); host('ready');
})();
