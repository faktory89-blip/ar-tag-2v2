// All sound. Gunshots and music are synthesised, so nothing has to download.
// To use your own recordings, put files in this folder and name them here, for example:
//   const FILES = { rifle: 'sounds/rifle.wav', music: 'sounds/match.mp3' };
const FILES = {};
const Sound = (() => {
  let ac, sfx, guns, mus, bus = {}, room, noise, style = 'real', vol = .5, on = true, timer, step = 0, at = 0, heat = 0, song, songGain, playing = false; const own = {};
  function build(ctx) {
    const out = ctx.createDynamicsCompressor(); out.threshold.value = -10; out.ratio.value = 8; out.attack.value = .001; out.release.value = .12; out.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = .8; sfx.connect(out);
    guns = ctx.createGain(); guns.gain.value = 5; const clip = ctx.createWaveShaper(), curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * 1.6); // gentle saturation adds punch without harsh clipping
    clip.curve = curve; guns.connect(clip).connect(ctx.destination); mus = ctx.createGain(); mus.gain.value = on ? vol * .5 : 0; mus.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const len = ctx.sampleRate * 1.3, ir = ctx.createBuffer(2, len, ctx.sampleRate); // open-air echo
    for (let c = 0; c < 2; c++) { const b = ir.getChannelData(c); for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; b[i] = (Math.random() * 2 - 1) * Math.exp(-t * 5) * (t < .03 ? .1 : 1); } for (const t of [.09, .17, .31]) for (let i = 0; i < 400; i++) b[(t * ctx.sampleRate | 0) + i + c * 90] += (Math.random() * 2 - 1) * .9 * (1 - i / 400); }
    // music busses: a choir shaped by three "ah" formants, dark strings, and a big stone hall around both
    const hall = ctx.createConvolver(), hl = ctx.sampleRate * 2.6 | 0, hb = ctx.createBuffer(2, hl, ctx.sampleRate); for (let c = 0; c < 2; c++) { const b = hb.getChannelData(c); let lp = 0; for (let i = 0; i < hl; i++) { const x = i / hl; lp += ((Math.random() * 2 - 1) - lp) * (.6 - x * .5); b[i] = lp * Math.exp(-x * 5.5) * Math.min(1, i / 900); } }
    hall.buffer = hb; const hg = ctx.createGain(); hg.gain.value = .9; hall.connect(hg).connect(mus);
    const make = (dry, wet) => { const g = ctx.createGain(), d = ctx.createGain(), w = ctx.createGain(); d.gain.value = dry; w.gain.value = wet; g.connect(d).connect(mus); g.connect(w).connect(hall); return g; };
    const choirOut = make(1.7, 2.1), choir = ctx.createGain(); for (const [f, q, v] of [[620, 5, 1], [1080, 6, .8], [2500, 7, .35], [240, 1.2, .5]]) { const b = ctx.createBiquadFilter(), g = ctx.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = v; choir.connect(b).connect(g).connect(choirOut); }
    const strOut = make(1.7, .7), strings = ctx.createBiquadFilter(); strings.frequency.value = 2600; strings.Q.value = .8; strings.connect(strOut);
    bus = { choir, strings, drums: make(.9, .4) };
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

  /* music: an original piece in G minor, twelve steps to a bar. Choir alone, then drums and strings, then everything */
  const CHORD = [[43, 50, 55, 58], [39, 46, 51, 55], [41, 48, 53, 57], [43, 50, 55, 58], [43, 50, 55, 58], [46, 53, 58, 62], [36, 43, 48, 51], [38, 45, 50, 54]];
  const TUNE = [ // [step, note, length]
    [[0, 62, 6], [6, 55, 3], [9, 57, 3]], [[0, 58, 9], [9, 60, 3]], [[0, 57, 5], [5, 53, 1], [6, 55, 6]], [[0, 55, 10]],
    [[0, 62, 6], [6, 65, 3], [9, 63, 3]], [[0, 62, 9], [9, 58, 3]], [[0, 60, 6], [6, 63, 3], [9, 60, 3]], [[0, 57, 6], [6, 54, 6]]];
  const RIFF = [0, 1, 2, 1, 3, 1, 2, 1, 0, 1, 2, 1], DRUM = [[1, 0, 0, 0, 0, .5, .8, 0, 0, .4, 0, .5], [1, 0, .4, 0, 0, .5, .8, 0, .5, .7, .5, .8]];
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  function hold(t, n, dur, peak, dest, up, spread) { // slow swell from a few slightly detuned voices
    const g = ac.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(peak, t + up); g.gain.setValueAtTime(peak, t + Math.max(up, dur - .1)); g.gain.linearRampToValueAtTime(.0001, t + dur + .35); g.connect(dest);
    for (const c of [-spread, 0, spread * .8]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.setValueAtTime(c - 14, t); o.detune.linearRampToValueAtTime(c, t + up); o.connect(g); o.start(t); o.stop(t + dur + .4); }
  }
  function bar() {
    while (at < now() + .4) {
      const s = step % 12, b = (step / 12 | 0) % 8, part = heat ? 2 : [0, 1, 2, 2][(step / 48 | 0) % 4], six = 60 / (heat ? 96 : 78) / 3, t = at, c = CHORD[b];
      for (const [at0, n, len] of TUNE[b]) if (at0 === s) { hold(t, n, len * six, .2, bus.choir, .12, 9); hold(t, n - 12, len * six, part ? .2 : .13, bus.choir, .16, 7); if (part === 2) hold(t, n + 12, len * six, .07, bus.choir, .2, 11); }
      if (s === 0) { hold(t, c[0], 12 * six, .13, bus.strings, .3, 6); hold(t, c[1], 12 * six, .06, bus.strings, .4, 6); }
      if (part) {
        const v = DRUM[b % 2][s]; if (v) { tone(105, 44, .5, 'sine', v * .95, 0, bus.drums, t); burst(t, 'lowpass', 1500, 160, .14, v * .9, .7, bus.drums); }
        const n = c[RIFF[s]] + 12, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = hz(n); env(g, t, (s % 3 ? .12 : .2) * (part === 2 ? 1.2 : .8), six * .95); o.connect(g).connect(bus.strings); o.start(t); o.stop(t + six);
      } else if (s === 0 && b % 2 === 0) tone(80, 38, 1.1, 'sine', .6, 0, bus.drums, t);
      step++; at += six;
    }
  }
  function duck() { if (!on || !mus) return; const t = now(), v = vol * .5 * quiet; mus.gain.cancelScheduledValues(t); mus.gain.setTargetAtTime(v * .55, t, .005); mus.gain.setTargetAtTime(v, t + .12, .12); }
  function level() { if (mus) { mus.gain.cancelScheduledValues(now()); mus.gain.setTargetAtTime(on ? vol * .5 * quiet : 0, now(), .03); } }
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
  let quiet = 1;
  function talk(v) { const q = v ? .35 : 1; if (q !== quiet && mus) { quiet = q; level(); } } // music dips while a teammate speaks
  function meter(stream) { // loudness of a teammate's voice, 0 to 1
    unlock(); const a = ac.createAnalyser(); a.fftSize = 512; ac.createMediaStreamSource(stream).connect(a); const d = new Float32Array(512); return () => { a.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / 512); };
  }
  return { talk, meter, unlock, shot, reload, play, start, stop, useSong, set heat(v) { heat = v ? 1 : 0; }, set style(s) { style = s; }, music(o, v) { on = o; vol = v; level(); }, get on() { return on; }, get running() { return playing; },
    async render(id, secs = 1.6) { const keep = [ac, sfx, guns, mus, bus, room, noise]; ac = new OfflineAudioContext(1, 44100 * secs, 44100); build(ac); const o = ac; id === 'music' ? (step = 96, at = 0, on = true, Object.defineProperty(o, 'currentTime', { value: secs }), level(), bar()) : shot(id); [ac, sfx, guns, mus, bus, room, noise] = keep; return (await o.startRendering()).getChannelData(0); } };
})();
