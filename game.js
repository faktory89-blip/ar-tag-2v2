const $ = id => document.getElementById(id), css = { red: '#ff5a4d', blue: '#4da3ff' }, sign = { red: '▲', blue: '●' };
const hud = $('hud'), g = hud.getContext('2d');
let S = null, screen = 'home', reloading = 0, lastShot = 0, holding = false, flash = 0, hitMark = 0, seen = [], scanFor = null, scanning = false, lastPhase = '', leftAt = 0, wake;
const me = () => S?.players.find(p => p.id === Net.me), others = () => S.players.filter(p => p.id !== Net.me), byId = id => S.players.find(p => p.id === id);

function show(s) {
  screen = s;
  for (const id of ['home', 'lobby', 'scan', 'game', 'results', 'markers']) $(id).classList.toggle('on', id === s);
  document.body.classList.toggle('live', s === 'scan' || s === 'game'); if (s !== 'game') { holding = false; $('cam').style.transform = ''; Vision.zoom = 1; } scrollTo(0, 0);
}

/* sound lives in audio.js */
const unlock = Sound.unlock, sfx = Object.fromEntries(['dry', 'swap', 'hit', 'head', 'out', 'hurt', 'dead', 'beep', 'go'].map(n => [n, () => Sound.play(n)]));
const buzz = p => navigator.vibrate?.(p); // iPhones ignore this

/* home */
try { $('name').value = localStorage.artagName || ''; } catch {}
const room = new URLSearchParams(location.search).get('room'); if (room) $('code').value = room.slice(0, 4).toUpperCase();
function why(e) {
  if (e?.name === 'NotAllowedError') return 'Camera access is off. Allow the camera for this site in your browser settings, then try again.';
  if (e?.name === 'NotFoundError') return 'No camera found on this device.';
  if (!navigator.mediaDevices) return 'Open this page in Safari or Chrome over https. The camera is blocked here.';
  return e?.message || 'Something went wrong. Try again.';
}
async function enter(fn) {
  const name = $('name').value.trim(); if (!name) { $('homeMsg').textContent = 'Type your name first.'; return $('name').focus(); }
  try { localStorage.artagName = name; } catch {}
  unlock(); $('create').disabled = $('join').disabled = true; $('homeMsg').textContent = 'Starting the camera…';
  try {
    await Vision.camera();
    Vision.load().catch(e => { console.error(e); $('lobbyMsg').textContent = "The player finder didn't load. Check your internet and reload the page."; });
    $('homeMsg').textContent = 'Connecting…'; await fn(name); $('homeMsg').textContent = ''; keepAwake(); drawQR(); show('lobby'); if (S) render();
  } catch (e) { console.warn(e); Net.stop(); $('homeMsg').textContent = why(e); }
  $('create').disabled = $('join').disabled = false;
}
$('create').onclick = () => enter(n => Net.create(n));
$('join').onclick = () => { const c = $('code').value.trim(); if (!/^[a-z]{4}$/i.test(c)) return $('homeMsg').textContent = 'Codes are 4 letters.'; enter(n => Net.join(c, n)); };
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) { keepAwake(); unlock(); Vision.video.play().catch(() => {}); Vision.camera().catch(() => {}); } });
addEventListener('beforeunload', e => { if (Net.host && S) e.preventDefault(); });
document.addEventListener('contextmenu', e => e.preventDefault());

/* lobby */
function drawQR() {
  const u = new URL(location.href); u.searchParams.set('room', Net.code); u.hash = '';
  const q = qrcode(0, 'M'); q.addData(u.href); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $('lobbyCode').textContent = Net.code;
}
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
let lobbyKey = '';
function lobby() {
  const key = JSON.stringify(S.players.map(p => [p.id, p.name, p.team, p.sigs, p.on])); if (key === lobbyKey) return; lobbyKey = key;
  for (const t of ['red', 'blue']) {
    $(t + 'List').replaceChildren(...S.players.filter(p => p.team === t).map(p => {
      const d = el('div', null, 'pl' + (p.on ? '' : ' off')); d.append(el('span', p.name + (p.id === Net.me ? ' (you)' : '')), el('small', `No. ${p.slot + 1} · ` + (!p.on ? 'offline' : p.sigs.length ? 'scanned' : 'not scanned')));
      if (p.sigs.length) { const w = el('i', null, 'sw'); w.style.background = Vision.swatch(p.sigs[0]); w.title = 'Color the camera saw'; d.children[1].prepend(w); }
      if (p.id !== Net.me) { const b = el('button', p.sigs.length ? 'Scan again' : 'Scan player'); b.onclick = () => openScan(p.id); d.append(b); }
      return d;
    }));
    $(t === 'red' ? 'pickRed' : 'pickBlue').disabled = me()?.team === t || S.players.filter(p => p.team === t).length >= 4;
  }
  const todo = S.players.filter(p => !p.sigs.length), n = t => S.players.filter(p => p.team === t).length; let clash;
  for (const a of S.players) for (const b of S.players) if (a.id < b.id && a.team !== b.team && a.sigs.length && b.sigs.length && Math.max(...a.sigs.map(s => Vision.match(s, b.sigs))) > .7) clash = [a, b];
  $('lobbyHint').textContent = clash ? `${clash[0].name} and ${clash[1].name} are wearing similar colors, so the camera could mix them up. One of them should change shirts, then get scanned again.`
    : S.players.length < 2 ? 'Everyone else scans the code with their camera app, or types it in.'
    : !n('red') || !n('blue') ? 'Each team needs at least one player.'
    : todo.length ? `Any colors work, as long as everyone looks different. Still to scan: ${todo.map(p => p.name).join(', ')}. Players who aren't scanned can't be hit unless they wear a marker. One scan counts for every phone.` : 'Ready to play.';
  $('hostBox').hidden = !Net.host; $('waitHost').hidden = Net.host; $('start').disabled = !n('red') || !n('blue');
}
$('pickRed').onclick = () => Net.request({ t: 'team', team: 'red' }); $('pickBlue').onclick = () => Net.request({ t: 'team', team: 'blue' });
$('start').onclick = async () => {
  unlock(); const r = +$('area').value; if (!r) return Net.control.start(minutes());
  $('start').disabled = true; $('lobbyMsg').textContent = 'Finding your location…';
  try {
    const p = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 12000 }));
    $('lobbyMsg').textContent = ''; Net.control.start(minutes(), { lat: p.coords.latitude, lng: p.coords.longitude, r });
  } catch { $('lobbyMsg').textContent = "Couldn't get your location. Allow it for this site, or pick Inside, no limit."; }
  $('start').disabled = false;
};
$('again').onclick = () => { if (Net.host) Net.control.lobby(); };

/* shirt scan */
const READY = "Stand about 10 feet back so the box fits them from head to feet, with nobody else in view. They should be wearing what they'll play in.";
const TURNS = ['Face the phone', 'Turn sideways, slowly', 'Now their back to the phone', 'Turn to the other side'], SCAN = 12000;
function openScan(id) { scanFor = id; $('scanWho').textContent = byId(id).name; $('scanMsg').textContent = READY; $('scanGo').textContent = byId(id).sigs.length ? 'Scan again' : 'Start body scan'; $('scanGo').disabled = false; $('scanBar').firstChild.style.width = '0'; show('scan'); }
$('scanBack').onclick = () => { scanning = false; show('lobby'); lobbyKey = ''; lobby(); };
$('scanGo').onclick = async () => {
  if (!Vision.ready) return $('scanMsg').textContent = 'Still loading the player finder. Give it a few seconds.';
  unlock(); scanning = true; $('scanGo').disabled = true; const id = scanFor, got = [], t0 = performance.now(); let prev, turn = -1;
  while (scanning && performance.now() - t0 < SCAN) {
    await new Promise(r => setTimeout(r, 90)); const el = performance.now() - t0, q = Math.min(3, Math.floor(el / SCAN * 4)), v = Vision.aimed(seen);
    if (q !== turn) { turn = q; $('scanMsg').textContent = TURNS[q]; if (q) { sfx.beep(); buzz(30); } }
    $('scanBar').firstChild.style.width = el / SCAN * 100 + '%';
    if (v?.raw && v.raw !== prev) { got.push(v.raw); prev = v.raw; }
  }
  if (!scanning) return; scanning = false; $('scanGo').disabled = false; $('scanGo').textContent = 'Scan again';
  const looks = Vision.summarize(got);
  if (!looks) return $('scanMsg').textContent = "Couldn't get a clear look. Try brighter light, keep the crosshair on them the whole time, and step back until their feet show.";
  Net.request({ t: 'sig', id, sigs: looks }); sfx.out(); buzz(60);
  $('scanMsg').textContent = looks.some(Vision.hasLegs) ? 'Full body saved. Check that the inner boxes match their clothes, then go back.' : "Saved, but their legs weren't in view. It'll work better if you step back and scan again.";
};

/* markers */
$('showMarkers').onclick = () => {
  if (!$('mkPages').children.length) { const d = new AR.Dictionary('ARUCO_MIP_36h12'); for (let s = 0; s < 4; s++) for (const side of ['chest', 'back']) { const m = el('div', null, 'mk'); m.innerHTML = d.generateSVG(s); m.append(el('div', `Player ${s + 1}, ${side}`)); $('mkPages').append(m); } }
  show('markers');
};
$('mkBack').onclick = () => show('lobby'); $('mkPrint').onclick = () => print();

/* match */
Net.cb.state = s => { S = s; leftAt = performance.now(); if (screen !== 'home') render(); };
Net.cb.status = t => { $('lobbyMsg').textContent = t; if (screen === 'game') say(t, 3000); };
Net.cb.event = e => {
  const a = byId(e.by), b = byId(e.on); if (!a || !b) return;
  if (e.by === Net.me) { hitMark = performance.now(); e.k === 'out' ? (sfx.out(), say(`Tagged out ${b.name}  +${e.n}`, 1400), buzz([30, 40, 60])) : (e.head ? sfx.head() : sfx.hit(), say(`${e.head ? 'Headshot' : 'Hit'}  +${e.n}`)); }
  if (e.on === Net.me) { document.body.classList.add('hurt'); setTimeout(() => document.body.classList.remove('hurt'), 260); e.k === 'out' ? (sfx.dead(), buzz(500)) : (sfx.hurt(), buzz(120)); }
  if (e.k === 'out') { const d = el('div', `${sign[a.team]} ${a.name} tagged ${b.name}`); $('feed').prepend(d); while ($('feed').children.length > 3) $('feed').lastChild.remove(); setTimeout(() => d.remove(), 4000); }
};
let noteT; function say(t, ms = 700) { $('note').textContent = t; clearTimeout(noteT); noteT = setTimeout(() => $('note').textContent = '', ms); }
const put = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
function render() {
  if (!me()) return; const ph = S.phase;
  if (ph !== lastPhase) {
    if (ph === 'ready') { fresh(); hearing(false); Sound.start(); $('table').classList.remove('on'); $('feed').replaceChildren(); show('game'); }
    if (ph === 'play') { if (screen !== 'game') show('game'); sfx.go(); say('Go!', 1200); }
    if (ph === 'play' && !Sound.running) Sound.start();
    if (ph === 'over') { Sound.stop(); results(); show('results'); sfx.go(); }
    if (ph === 'lobby' && lastPhase) { lobbyKey = ''; show('lobby'); }
    lastPhase = ph;
  }
  if (ph === 'lobby') lobby();
  markGun(); track(); board(); Voice.sync(); if (Voice.on) drawVoice();
}
function results() {
  const { red, blue } = S.score; $('winText').textContent = red === blue ? 'Draw' : red > blue ? 'Red wins' : 'Blue wins'; $('finalScore').textContent = `Red ${red}, Blue ${blue}`;
  $('resRows').replaceChildren(...[...S.players].sort((a, b) => b.pts - a.pts || a.deaths - b.deaths).map(p => { const r = el('tr'); r.append(el('td', `${sign[p.team]} ${p.name}`, p.team), el('td', p.pts), el('td', p.kills), el('td', p.deaths)); return r; }));
  $('again').disabled = !Net.host; $('again').textContent = Net.host ? 'Back to lobby' : 'Waiting for the host';
}
/* weapons in the hand */
let side = false, mags = {}, heat = 0, climb = 0, scoped = false, outside = false;
const gunId = () => side ? 'pistol' : me()?.gun || 'rifle', gun = () => WEAPONS[gunId()], left = () => mags[gunId()] ??= gun().mag;
function aimDown(v) { scoped = v && !!gun().zoom; Vision.zoom = scoped ? gun().zoom : 1; Vision.video.style.transform = scoped ? `scale(${gun().zoom})` : ''; }
function fresh() { window.Weapon3D?.cancel(); mags = {}; reloading = 0; side = false; heat = climb = 0; aimDown(false); }
function reload() { if (reloading || left() === gun().mag || S?.phase !== 'play') return; reloading = performance.now() + gun().load; aimDown(false); Sound.reload(gunId(), gun().load); window.Weapon3D?.reload(gun().load); }
function shoot() {
  const now = performance.now(), p = me(), id = gunId(), w = WEAPONS[id];
  if (S?.phase !== 'play' || !p || p.down > 0 || reloading || now - lastShot < w.gap) return;
  if (outside) return say('Go back to the play area');
  if (!left()) { sfx.dry(); holding = false; return reload(); }
  lastShot = flash = now; mags[id]--; Sound.shot(id); window.Weapon3D?.shot(id); buzz(w.auto ? 12 : 30);
  const wide = (scoped ? w.scoped : w.spread) + heat, up = climb; heat = Math.min(2.5, heat + w.kick * .3); climb = Math.min(3, climb + w.kick * .5);
  if (!Vision.ready) return say('Player finder still loading');
  const list = Vision.visible(others(), p.team), got = new Map(); let miss = '';
  for (let i = 0; i < w.pellets; i++) {
    const a = Math.random() * 7, r = Math.sqrt(Math.random()) * wide, c = Vision.off(Math.cos(a) * r, Math.sin(a) * r - up), v = Vision.aimed(list, c); if (!v) continue;
    if (v.unclear) miss = 'Not a scanned player'; else if (v.player.team === p.team) miss = 'Teammate'; else if (v.player.down > 0) miss = 'Already out';
    else { const h = got.get(v.player.id) || { v, n: 0, head: 0 }; h.n++; if (Vision.headshot(v, c)) h.head++; got.set(v.player.id, h); }
  }
  const best = [...got].sort((a, b) => b[1].n - a[1].n)[0];
  if (!best) return miss && say(miss);
  Net.request({ t: 'shot', id: best[0], w: id, n: best[1].n, head: best[1].head > best[1].n / 2, d: +Vision.metres(best[1].v).toFixed(1) });
}
function gunCards(box) {
  box.replaceChildren(...Object.entries(WEAPONS).map(([id, w]) => { const b = el('button'); b.dataset.gun = id; b.append(el('b', w.name), el('small', w.note)); b.onclick = () => { unlock(); Sound.shot(id); Net.request({ t: 'gun', id }); }; return b; }));
}
gunCards($('guns')); gunCards($('guns2'));
const markGun = () => { for (const b of document.querySelectorAll('[data-gun]')) b.setAttribute('aria-pressed', String(b.dataset.gun === me()?.gun)); };
$('swap').onclick = () => { if (me()?.gun === 'pistol') return; side = !side; reloading = 0; window.Weapon3D?.cancel(); aimDown(false); sfx.swap(); };
$('scope').onclick = () => { if (!reloading) aimDown(!scoped); };

/* team voice */
async function voice() {
  if (Voice.on) return Voice.stop();
  try { unlock(); await Voice.start(); } catch (e) { const t = e.name === 'NotAllowedError' ? 'Microphone access is off. Allow it for this site, then try again.' : "Couldn't start the microphone."; $('voiceMsg').textContent = t; if (screen === 'game') say(t, 3000); }
}
function drawVoice() {
  const names = Voice.linked.map(id => byId(id)?.name).filter(Boolean); $('voice').textContent = Voice.on ? 'Turn off team voice' : 'Turn on team voice';
  if (Voice.on) $('voiceMsg').textContent = names.length ? `Connected to ${names.join(', ')}.` : 'Your mic is on. Waiting for a teammate to turn theirs on.';
  $('mic').textContent = !Voice.on ? 'Voice' : Voice.muted ? 'Muted' : 'Mic on'; $('mic').className = !Voice.on ? '' : Voice.muted ? 'muted' : 'live';
  const who = S?.players.filter(p => Voice.talking(p.id)).map(p => p.name) || []; $('talk').textContent = who.length ? `${who.join(', ')} talking` : '';
}
Voice.onchange(drawVoice); $('voice').onclick = voice; $('mic').onclick = () => Voice.on ? Voice.mute() : voice();

/* sound settings, kept on this phone */
const saved = (k, d) => { try { return localStorage['artag_' + k] ?? d; } catch { return d; } }, keep = (k, v) => { try { localStorage['artag_' + k] = v; } catch {} };
let musicOn = saved('music', '1') === '1'; $('musicVol').value = saved('vol', 50); $('gunSound').value = saved('style', 'real'); Sound.style = $('gunSound').value;
function setMusic() { Sound.music(musicOn, $('musicVol').value / 100); $('mute').classList.toggle('off', !musicOn); $('mute').setAttribute('aria-pressed', String(musicOn)); } setMusic();
$('gunSound').onchange = e => { Sound.style = e.target.value; keep('style', e.target.value); unlock(); Sound.shot(me().gun); };
$('musicVol').oninput = e => { musicOn = +e.target.value > 0; keep('vol', e.target.value); keep('music', musicOn ? '1' : '0'); setMusic(); };
$('mute').onclick = () => { musicOn = !musicOn; if (musicOn && !+$('musicVol').value) $('musicVol').value = 50; keep('music', musicOn ? '1' : '0'); setMusic(); };
const hearing = v => { v ? Sound.start() : Sound.stop(); $('hear').textContent = v ? 'Stop music' : 'Play music'; };
$('hear').onclick = () => { unlock(); hearing(!Sound.running); };
$('pick').onclick = () => $('song').click();
$('song').onchange = e => { const f = e.target.files[0]; if (!f) return; hearing(false); Sound.useSong(f); $('songMsg').textContent = `${f.name} plays during matches on this phone only.`; hearing(true); };

/* play area: each phone checks its own GPS, and only the circle itself is shared */
let watch = null, spot = null;
const feet = (a, b) => { const r = Math.PI / 180, y = (b.lat - a.lat) * r, x = (b.lng - a.lng) * r * Math.cos(a.lat * r); return Math.hypot(x, y) * 20902231; };
function track() {
  if (S.area && watch === null && navigator.geolocation) watch = navigator.geolocation.watchPosition(p => { spot = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy * 3.28 }; }, e => { if (e.code !== 1) return; spot = null; say('Location is off, so this phone has no area warning', 4000); }, { enableHighAccuracy: true, maximumAge: 2000 });
  if (!S.area && watch !== null) { navigator.geolocation.clearWatch(watch); watch = spot = null; }
}
const minutes = () => $('mins').value === 'custom' ? Math.max(1, Math.min(180, Math.round(+$('customMins').value) || 5)) : +$('mins').value;
$('mins').onchange = e => { $('customRow').hidden = e.target.value !== 'custom'; $('openHint').hidden = e.target.value !== '0'; };
$('customMins').onchange = e => { e.target.value = minutes(); };
let ending = 0; $('end').onclick = () => { if (performance.now() - ending < 6000) { ending = 0; $('end').textContent = 'End match'; return Net.control.end(); } ending = performance.now(); $('end').textContent = 'Tap again to end it'; setTimeout(() => $('end').textContent = 'End match', 6000); };
$('area').onchange = e => { $('areaHint').hidden = e.target.value === '0'; };
function board() { $('end').hidden = !Net.host || S.phase !== 'play'; $('tableRows').replaceChildren(...['red', 'blue'].map(t => { const d = el('div', null, t); d.append(el('b', `${sign[t]} ${t === 'red' ? 'Red' : 'Blue'} ${S.score[t]}`), ...S.players.filter(p => p.team === t).sort((a, b) => b.pts - a.pts).map(p => el('span', `${p.name}  ${p.pts}`))); return d; })); }
$('board').onclick = () => $('table').classList.toggle('on');

const F = $('fire');
F.addEventListener('pointerdown', e => { e.preventDefault(); unlock(); holding = gun().auto; shoot(); });
for (const n of ['pointerup', 'pointercancel', 'pointerleave']) F.addEventListener(n, () => holding = false);
$('reload').onclick = reload;
document.addEventListener('gesturestart', e => e.preventDefault());

let beepAt = -1, lastFrame = 0, wasDown = false;
function frame() {
  requestAnimationFrame(frame); if (!S || (screen !== 'game' && screen !== 'scan')) return;
  const now = performance.now(), p = me(); if (!p) return;
  Vision.tick(); seen = Vision.visible(others(), p.team);
  if (screen === 'game') {
    if (reloading && now > reloading) { reloading = 0; mags[gunId()] = gun().mag; }
    const dt = Math.min(100, now - lastFrame); lastFrame = now; heat *= Math.exp(-dt / 180); climb *= Math.exp(-dt / 160);
    if (p.down > 0 && !wasDown) { holding = false; aimDown(false); } if (!p.down && wasDown) fresh(); wasDown = p.down > 0;
    outside = !!(S.area && spot && spot.acc < 150 && feet(S.area, spot) - spot.acc * .5 > S.area.r); $('oob').classList.toggle('on', outside);
    if (holding) shoot();
    const run = S.phase === 'ready' || S.phase === 'play' ? now - leftAt : 0, free = S.phase === 'play' && !S.mins, sec = free ? Math.floor((S.left + run) / 1000) : Math.max(0, Math.ceil((S.left - run) / 1000));
    put('clock', S.phase === 'ready' ? '–:––' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    put('sRed', `▲ ${S.score.red}`); put('sBlue', `● ${S.score.blue}`); put('hpNum', String(p.hp)); $('hpBar').style.width = p.hp + '%'; put('ammo', reloading ? '…' : String(left())); put('gunName', gun().name.split(' ').pop().replace(/^./, c => c.toUpperCase())); put('myPts', `You ${p.pts}`); $('swap').disabled = p.gun === 'pistol'; $('scope').hidden = !gun().zoom; Sound.heat = S.phase === 'play' && !free && sec <= 60;
    const down = p.down > 0, n = down ? Math.max(0, Math.ceil((p.down - run) / 1000)) : sec; $('down').classList.toggle('on', S.phase === 'ready' || down);
    if (S.phase === 'ready' || down) {
      put('downTitle', down ? "You're out" : `You're ${p.team}`); put('downText', down ? 'Lower your phone and walk away from the fight. Back in:' : 'Spread out and look around you. Starting in:'); put('downNum', String(n));
      if (n !== beepAt && n <= 3 && n > 0) sfx.beep(); beepAt = n;
    }
  }
  window.Weapon3D?.frame({ id: gunId(), show: screen === 'game' && !scoped && !(p.down > 0) && S.phase === 'play', video: Vision.video });
  draw(now, p);
}
function draw(now, p) {
  const D = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight, v = Vision.video;
  if (hud.width !== Math.round(W * D) || hud.height !== Math.round(H * D)) { hud.width = Math.round(W * D); hud.height = Math.round(H * D); }
  g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); if (!v.videoWidth) return;
  const k = Math.max(W / v.videoWidth, H / v.videoHeight) * (scoped ? gun().zoom : 1), X = x => (x - v.videoWidth / 2) * k + W / 2, Y = y => (y - v.videoHeight / 2) * k + H / 2;
  const target = Vision.aimed(seen); g.lineCap = g.lineJoin = 'round'; g.textAlign = 'center';
  for (const s of seen) {
    const o = screen === 'game' ? s.player : null, col = o ? css[o.team] : '#f4f6f2'; let tx, ty;
    if (s.frame) {
      const b = s.frame, x0 = X(b.x0), x1 = X(b.x1), y0 = Y(b.y0), y1 = Y(b.y1), c = Math.min(26, (x1 - x0) * .28, (y1 - y0) * .2);
      const corners = () => { g.beginPath(); for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x1, y1, -1, -1], [x0, y1, 1, -1]]) { g.moveTo(x + dx * c, y); g.lineTo(x, y); g.lineTo(x, y + dy * c); } g.stroke(); };
      g.globalAlpha = o?.down > 0 || (screen === 'game' && !o) || !s.live ? .35 : 1; g.strokeStyle = '#14171a'; g.lineWidth = s === target && o ? 7 : 5; corners(); g.strokeStyle = col; g.lineWidth = s === target && o ? 4 : 2.5; corners(); g.globalAlpha = 1;
      if (screen === 'scan' && s.raw) [[[s.patch], s.raw.slice(0, 16)], [s.legs, s.raw.slice(16)]].forEach(([rs, sig]) => { for (const r of rs) { g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(X(r.x0), Y(r.y0), (r.x1 - r.x0) * k, (r.y1 - r.y0) * k); g.strokeStyle = Vision.swatch(sig); g.lineWidth = 3.5; g.strokeRect(X(r.x0), Y(r.y0), (r.x1 - r.x0) * k, (r.y1 - r.y0) * k); } });
      tx = (x0 + x1) / 2; ty = y0 - 14;
    } else { tx = X(s.box.cx); ty = Y(s.box.cy) - s.box.size * k * 2.2; }
    if (o) {
      ty = Math.max(170, ty); const t = `${sign[o.team]} ${o.name}`; g.font = '700 16px system-ui,sans-serif'; const w = g.measureText(t).width + 18;
      g.fillStyle = '#14171ad9'; g.fillRect(tx - w / 2, ty - 20, w, 32); g.fillStyle = col; g.fillText(t, tx, ty - 3); g.fillRect(tx - w / 2 + 4, ty + 4, (w - 8) * o.hp / 100, 4);
    }
  }
  const cx = W / 2, cy = H / 2, foe = target && (screen === 'scan' || (target.player && target.player.team !== p.team && !target.player.down)), pop = Math.max(0, 1 - (now - flash) / 120);
  for (const [c, w] of [['#14171a', 6], [foe ? '#d8f23a' : '#fff', 3]]) { g.strokeStyle = c; g.lineWidth = w; const a = 9 + Math.min(70, screen === 'game' ? ((scoped ? gun().scoped : gun().spread) + heat) * Vision.focal() * Math.PI / 180 * k : 0); g.beginPath(); for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + x * a, cy + y * a); g.lineTo(cx + x * (a + 13), cy + y * (a + 13)); } g.stroke(); }
  if (screen !== 'game') return;
  const m = 1 - (now - hitMark) / 260; if (hitMark && m > 0) { g.strokeStyle = '#d8f23a'; g.globalAlpha = m; g.lineWidth = 5; g.beginPath(); for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.moveTo(cx + x * 16, cy + y * 16); g.lineTo(cx + x * 32, cy + y * 32); } g.stroke(); g.globalAlpha = 1; }
  if (scoped) { // dark surround with a round sight picture
    const R = Math.min(W, H) * .44; g.fillStyle = '#000'; g.beginPath(); g.rect(0, 0, W, H); g.moveTo(cx + R, cy); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill('evenodd'); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx - 30, cy); g.moveTo(cx + 30, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy + 30); g.lineTo(cx, cy + R); g.stroke(); return;
  }
  if (window.Weapon3D) return;
  // simple flat blaster, used only if the 3D one can't load. Seen from behind, plus the bolt
  const bx = W * .5 + 40, by = H - 165 + pop * 14, mx = cx + 16, my = H * .5 + (H * .5 - 165) * .45;
  if (pop > 0) { g.strokeStyle = css[p.team]; g.lineWidth = 3 + pop * 7; g.globalAlpha = pop; g.beginPath(); g.moveTo(mx, my + pop * 14); g.lineTo(cx, cy); g.stroke(); g.globalAlpha = 1; }
  const poly = (c, ...pts) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill(); };
  const o = pop * 14, [bw, gw] = gun().art; poly('#e9ece6', [mx - bw, my + o], [mx + bw, my + o], [bx + gw, by + 20], [bx - gw + 8, by + 20]); poly('#ff8a1f', [mx - bw - 2, my + o], [mx + bw + 2, my + o], [mx + bw + 4, my + 16 + o], [mx - bw - 2, my + 16 + o]); poly(css[p.team], [mx - 2, my + 22 + o], [mx + 4, my + 22 + o], [bx + 12, by + 16], [bx - 4, by + 16]);
}
frame();
