// All sound. Gunshots and music are synthesised, so nothing has to download.
// To use your own recordings, put files in this folder and name them here, for example:
//   const FILES = { rifle: 'sounds/rifle.wav', music: 'sounds/match.mp3' };
const FILES = {};
const Sound = (() => {
  let ac, sfx, guns, mus, room, noise, style = 'real', vol = .5, on = true, timer, step = 0, at = 0, heat = 0, song, songGain, playing = false; const own = {};
  function build(ctx) {
    const out = ctx.createDynamicsCompressor(); out.threshold.value = -10; out.ratio.value = 8; out.attack.value = .001; out.release.value = .12; out.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = .8; sfx.connect(out);
    guns = ctx.createGain(); guns.gain.value = 5; const clip = ctx.createWaveShaper(), curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * 1.6); // gentle saturation adds punch without harsh clipping
    clip.curve = curve; guns.connect(clip).connect(ctx.destination); mus = ctx.createGain(); mus.gain.value = on ? vol * .5 : 0; mus.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const len = ctx.sampleRate * 1.3, ir = ctx.createBuffer(2, len, ctx.sampleRate); // open-air echo
    for (let c = 0; c < 2; c++) { const b = ir.getChannelData(c); for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; b[i] = (Math.random() * 2 - 1) * Math.exp(-t * 5) * (t < .03 ? .1 : 1); } for (const t of [.09, .17, .31]) for (let i = 0; i < 400; i++) b[(t * ctx.sampleRate | 0) + i + c * 90] += (Math.random() * 2 - 1) * .9 * (1 - i / 400); }
    room = ctx.createConvolver(); room.buffer = ir; const wet = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.frequency.value = 2600; wet.gain.value = .3; room.connect(lp).connect(wet).connect(guns);
  }
  function unlock() {
    if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); build(ac); for (const [k, u] of Object.entries(FILES)) fetch(u).then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).then(b => { own[k] = b; }).catch(e => console.warn('Sound file missing', u, e)); }
    if (ac.state !== 'running') ac.resume();
  }
  const now = () => ac.currentTime;
  function env(g, t, peak, dur) { g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(peak, t + .001); g.gain.exponentialRampToValueAtTime(.0001, t + dur); }
  function burst(t, type, f0, f1, dur, peak, q = .7, dest = sfx, send = 0) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, peak, dur); s.connect(f).connect(g).connect(dest); if (send) g.connect(room); s.start(t, Math.random()); s.stop(t + dur + .02);
  }
  function tone(f0, f1, dur, type = 'square', peak = .2, delay = 0, dest = sfx, t = now() + delay) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, peak, dur); o.connect(g).connect(dest); o.start(t); o.stop(t + dur + .02);
  }
  const click = (t, f = 2600, p = .25) => { burst(t, 'bandpass', f, f * .7, .035, p, 3); burst(t + .012, 'bandpass', f * .45, f * .3, .05, p * .6, 4); };
  const slide = (t, f = 1500, p = .16) => burst(t, 'bandpass', f, f * 1.7, .11, p, 2);
  // crack = sharp supersonic snap, body = muzzle blast, thump = low punch
  const SHOTS = {
    pistol:  { crack: .75, hi: 2600, body: .9, bf: 2200, bd: .13, thump: .7, tf: 170, td: .1 },
    smg:     { crack: .55, hi: 3000, body: .7, bf: 2600, bd: .085, thump: .45, tf: 190, td: .06 },
    rifle:   { crack: 1, hi: 3600, body: 1, bf: 3000, bd: .17, thump: .75, tf: 140, td: .11 },
    shotgun: { crack: .5, hi: 1700, body: 1.3, bf: 1500, bd: .32, thump: 1.2, tf: 105, td: .24 },
    sniper:  { crack: 1.3, hi: 4200, body: 1.25, bf: 2400, bd: .42, thump: 1.1, tf: 95, td: .28 }
  };
  function shot(id) {
    if (!ac) return; const t = now(); duck();
    if (own[id]) { const s = ac.createBufferSource(); s.buffer = own[id]; s.connect(sfx); s.start(); return; }
    const k = SHOTS[id], v = .94 + Math.random() * .12;
    if (style !== 'real') { tone(1500 * k.tf / 140, 160, .1 + k.bd * .4, 'sawtooth', .13); return tone(220, 60, .1, 'square', .12); }
    burst(t, 'highpass', k.hi * v, k.hi * .6, .018, k.crack, .7, guns, 1); burst(t, 'lowpass', k.bf * v, 180, k.bd, k.body, .5, guns, 1); tone(k.tf * v, 38, k.td, 'sine', k.thump * .5, 0, guns);
    if (id === 'pistol') click(t + .055, 3200, .07);
    if (id === 'shotgun') { slide(t + .36, 1100, .3); click(t + .47, 1700, .3); slide(t + .58, 1500, .26); click(t + .68, 2100, .35); }
    if (id === 'sniper') { click(t + .5, 2300, .26); slide(t + .58, 1300, .2); slide(t + .82, 1800, .2); click(t + .94, 1900, .32); }
  }
  function reload(id, ms) {
    if (!ac) return; const t = now(), s = ms / 1000;
    if (id === 'shotgun') { for (let i = 0; i < 5; i++) { click(t + .15 + i * (s - .7) / 5, 1500, .22); slide(t + .19 + i * (s - .7) / 5, 900, .1); } slide(t + s - .3, 1200, .3); return click(t + s - .15, 2000, .34); }
    click(t + .05, 2200, .2); slide(t + .12, 900, .16); click(t + s * .55, 1300, .36); slide(t + s - .33, 1500, .22); click(t + s - .2, 2500, .32);
  }
  const fx = {
    dry() { click(now(), 3400, .16); }, swap() { slide(now(), 1200, .2); click(now() + .12, 2200, .22); },
    hit() { tone(900, 1300, .07, 'triangle', .35); }, head() { tone(1500, 1900, .06, 'triangle', .35); tone(2100, 2400, .07, 'triangle', .28, .06); },
    out() { [520, 660, 990].forEach((f, i) => tone(f, f, .12, 'triangle', .3, i * .09)); }, hurt() { tone(170, 55, .2, 'sawtooth', .3); }, dead() { tone(420, 60, .7, 'sawtooth', .3); },
    beep() { tone(700, 700, .09, 'square', .15); }, go() { tone(1100, 1100, .35, 'square', .2); }
  };
  const play = n => { if (ac) fx[n](); };

  /* music: an original 16-step loop in E minor that builds in the last minute */
  const BASS = [[40, 0, 40, 0, 0, 40, 0, 43], [40, 0, 40, 0, 0, 40, 0, 38], [36, 0, 36, 0, 0, 36, 0, 40], [38, 0, 38, 0, 0, 38, 42, 38]], ARP = [[64, 67, 71, 76], [64, 67, 71, 74], [60, 64, 67, 72], [62, 66, 69, 74]];
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  function bar() {
    while (at < now() + .25) {
      const s = step % 16, b = (step >> 4) % 4, sect = (step >> 6) % 4, six = 60 / (heat ? 138 : 126) / 4, t = at;
      if (s % 4 === 0 || (heat && s === 14)) tone(140, 42, .2, 'sine', .9, 0, mus, t);
      if (s === 4 || s === 12) { burst(t, 'bandpass', 1900, 1200, .15, .5, .6, mus); tone(210, 130, .09, 'triangle', .3, 0, mus, t); }
      if (s % 2 || heat) burst(t, 'highpass', 8000, 7000, s % 4 === 2 ? .09 : .035, .13, .7, mus);
      if (s % 2 === 0 && BASS[b][s / 2]) { const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = hz(BASS[b][s / 2]); f.frequency.setValueAtTime(900 + heat * 700, t); f.frequency.exponentialRampToValueAtTime(160, t + six * 1.8); f.Q.value = 6; env(g, t, .42, six * 1.9); o.connect(f).connect(g).connect(mus); o.start(t); o.stop(t + six * 2); }
      if (sect || heat) { const n = ARP[b][(s * 3) % 4] + (s % 8 > 5 ? 12 : 0); if (s % 4 !== 3) tone(hz(n), hz(n), six * .9, 'square', .06 + heat * .03, 0, mus, t); }
      step++; at += six;
    }
  }
  function duck() { if (!on || !mus) return; const t = now(), v = vol * .5; mus.gain.cancelScheduledValues(t); mus.gain.setTargetAtTime(v * .55, t, .005); mus.gain.setTargetAtTime(v, t + .12, .12); }
  function level() { if (mus) { mus.gain.cancelScheduledValues(now()); mus.gain.setTargetAtTime(on ? vol * .5 : 0, now(), .03); } }
  function start() {
    if (!ac || playing) return; playing = true; heat = 0;
    if (own.music && !song) { const s = ac.createBufferSource(); s.buffer = own.music; s.loop = true; s.connect(mus); s.start(); return void (timer = { stop: () => s.stop() }); }
    if (song) { song.currentTime = 0; return void song.play().catch(e => console.warn(e)); }
    step = 0; at = now() + .08; const id = setInterval(bar, 60); timer = { stop: () => clearInterval(id) };
  }
  function stop() { playing = false; timer?.stop(); timer = null; song?.pause(); }
  function useSong(file) {
    unlock(); stop(); if (song) URL.revokeObjectURL(song.src); song = null; songGain?.disconnect(); if (!file) return;
    song = new Audio(URL.createObjectURL(file)); song.loop = true; songGain = ac.createMediaElementSource(song); songGain.connect(mus);
  }
  return { unlock, shot, reload, play, start, stop, useSong, set heat(v) { heat = v ? 1 : 0; }, set style(s) { style = s; }, music(o, v) { on = o; vol = v; level(); }, get on() { return on; }, get running() { return playing; },
    async render(id, secs = 1.6) { const keep = [ac, sfx, guns, mus, room, noise]; ac = new OfflineAudioContext(1, 44100 * secs, 44100); build(ac); const o = ac; id === 'music' ? (step = 64, at = 0, on = true, Object.defineProperty(o, 'currentTime', { value: secs }), level(), bar()) : shot(id); [ac, sfx, guns, mus, room, noise] = keep; return (await o.startRendering()).getChannelData(0); } };
})();
