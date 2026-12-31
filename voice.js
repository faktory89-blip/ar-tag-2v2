// Team voice chat. Teammates' phones talk straight to each other, and an opponent's call is refused.
const Voice = (() => {
  const calls = new Map(); let mic = null, on = false, muted = false, team = '', timer = null;
  const say = [], change = () => say.forEach(f => f());
  const mate = p => p && p.id !== Net.me && p.on && p.voice && p.team === self()?.team;
  const self = () => Net.state?.players.find(p => p.id === Net.me);
  function drop(id) { const c = calls.get(id); if (!c) return; calls.delete(id); c.audio?.pause(); if (c.audio) c.audio.srcObject = null; try { c.call.close(); } catch {} change(); }
  function wire(id, call) {
    drop(id); const c = { call, at: Date.now(), live: false, talking: false }; calls.set(id, c);
    call.on('stream', s => {
      if (c.live) return; c.live = true; c.audio = new Audio(); c.audio.autoplay = true; c.audio.playsInline = true; c.audio.srcObject = s; c.audio.play().catch(e => console.warn('voice playback', e));
      c.meter = Sound.meter(s); change();
    });
    const gone = () => { if (calls.get(id) === c) drop(id); }; call.on('close', gone); call.on('error', gone); call.on('iceStateChanged', s => { if (s === 'failed') gone(); });
  }
  // Compare who we're connected to with who we should be, and fix any difference
  function sync() {
    const me = self(); if (!me) return; if (team !== me.team) { for (const id of [...calls.keys()]) drop(id); team = me.team; }
    for (const [id, c] of [...calls]) if (!on || !mate(Net.state.players.find(p => p.id === id)) || (!c.live && Date.now() - c.at > 9000)) drop(id);
    if (!on) return; if (!me.voice) Net.request({ t: 'voice', on: true });
    for (const p of Net.state.players) if (mate(p) && p.pid && me.id < p.id && !calls.has(p.id)) { const call = Net.peer?.call(p.pid, mic); if (call) wire(p.id, call); }
  }
  Net.cb.call = call => { const p = Net.state?.players.find(p => p.pid === call.peer); if (!on || !mate(p)) return call.close(); call.answer(mic); wire(p.id, call); };
  async function start() {
    mic = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    on = true; muted = false; Net.request({ t: 'voice', on: true }); sync(); clearInterval(timer);
    timer = setInterval(() => { let any = false; for (const c of calls.values()) { const t = !!c.meter && c.meter() > .02; if (t !== c.talking) { c.talking = t; change(); } any ||= t; } Sound.talk(any); }, 150); change();
  }
  function stop() { on = false; clearInterval(timer); Sound.talk(false); Net.request({ t: 'voice', on: false }); mic?.getTracks().forEach(t => t.stop()); mic = null; sync(); change(); }
  function mute() { muted = !muted; mic?.getAudioTracks().forEach(t => t.enabled = !muted); change(); }
  return { start, stop, mute, sync, onchange: f => say.push(f), get on() { return on; }, get muted() { return muted; }, get linked() { return [...calls].filter(([, c]) => c.live).map(([id]) => id); }, talking: id => !!calls.get(id)?.talking };
})();
