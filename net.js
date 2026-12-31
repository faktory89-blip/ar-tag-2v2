// The host's phone is the referee. It keeps health, score and time, and every
// other phone sends it requests ("I hit player 3") and draws what it sends back.
const Net = (() => {
  const q = new URLSearchParams(location.search), PRE = 'artag2v2-', MAX = 8;
  const DOWN = 6000, SHIELD = 2000, BONUS = 50;
  const broker = q.get('broker'); // optional ?broker=host:port to use your own PeerJS server
  const opts = broker ? { host: broker.split(':')[0], port: +(broker.split(':')[1] || 443), path: '/', secure: !/^(localhost|127\.)/.test(broker) } : {};
  let peer, conn, host = false, code = '', myId = null, S = null, hostT, lastHeard = 0, joinInfo, closing = false;
  const conns = new Map(), tokens = new Map();
  const cb = { state() {}, event() {}, status() {}, call(c) { c.close(); } };
  let token; try { token = sessionStorage.artagToken ||= crypto.randomUUID(); } catch { token = Math.random().toString(36).slice(2); }
  const clean = n => String(n || 'Player').replace(/\s+/g, ' ').trim().slice(0, 12) || 'Player';

  /* ---------- host ---------- */
  function blank() { return { phase: 'lobby', players: [], score: { red: 0, blue: 0 }, left: 0, mins: 5, area: null }; }
  function add(name) {
    const used = S.players.map(p => p.slot); let slot = 0; while (used.includes(slot)) slot++;
    const n = t => S.players.filter(p => p.team === t).length;
    const p = { id: slot + 1, slot, name: clean(name), team: n('red') <= n('blue') ? 'red' : 'blue', sigs: [], on: true, hp: 100, kills: 0, deaths: 0, down: 0, shield: 0, pts: 0, gun: 'rifle' };
    p._shot = 0; S.players.push(p); return p;
  }
  const send = (c, m) => { try { c.open && c.send(m); } catch (e) { console.warn(e); } };
  const view = () => ({ t: 'state', s: { ...S, players: S.players.map(({ _shot, _gone, ...p }) => p) } });
  // `light` leaves out the clothing scans, which only change in the lobby, so mid-fight updates stay small
  function push(light) { const v = view(), out = light === true ? { t: 'state', s: { ...v.s, players: v.s.players.map(({ sigs, ...p }) => p) } } : v; for (const c of conns.values()) send(c, out); cb.state(v.s); }
  function event(e) { const m = { t: 'event', e }; for (const c of conns.values()) send(c, m); cb.event(e); }
  function act(id, m) {
    const p = S.players.find(p => p.id === id); if (!p || !m) return;
    if (m.t === 'voice') { p.voice = m.on === true; return push(); }
    if (m.t === 'gun') { if (Object.hasOwn(WEAPONS, m.id) && (S.phase !== 'play' || p.down > 0)) { p.gun = m.id; push(); } return; }
    if (S.phase === 'lobby') {
      if (m.t === 'team' && (m.team === 'red' || m.team === 'blue') && S.players.filter(o => o.team === m.team && o !== p).length < 4) p.team = m.team;
      if (m.t === 'sig') {
        const o = S.players.find(o => o.id === m.id);
        if (o && Array.isArray(m.sigs) && m.sigs.length && m.sigs.length <= 6 && m.sigs.every(s => Array.isArray(s) && s.length === 32 && s.every(v => v >= 0 && v <= 1))) o.sigs = m.sigs;
      }
      return push();
    }
    if (m.t !== 'shot' || S.phase !== 'play' || p.down > 0) return;
    if (m.w !== 'pistol' && m.w !== p.gun) return;
    const w = WEAPONS[m.w], now = Date.now(); if (now - p._shot < w.gap * .5) return; p._shot = now;
    const o = S.players.find(o => o.id === m.id);
    if (!o || o.team === p.team || o.down > 0 || o.shield > 0) return;
    const n = Math.max(1, Math.min(w.pellets, m.n | 0)), dealt = Math.min(o.hp, weaponDamage(w, n, m.head === true, m.d >= 0 ? m.d : 0));
    o.hp -= dealt; p.pts += dealt;
    if (o.hp) event({ k: 'hit', by: p.id, on: o.id, n: dealt, head: m.head === true });
    else { p.kills++; o.deaths++; p.pts += BONUS; o.down = DOWN; event({ k: 'out', by: p.id, on: o.id, n: dealt + BONUS }); }
    S.score[p.team] = S.players.reduce((a, x) => a + (x.team === p.team ? x.pts : 0), 0); dirtyHit = true; // sent on the next tick, so fast weapons don't flood the link
  }
  let last = 0, sent = 0, dirtyHit = false;
  function clock() {
    const now = Date.now(), dt = now - last; last = now; const hit = dirtyHit; let dirty = now - sent > 900; dirtyHit = false;
    if (S.phase === 'ready' || S.phase === 'play') {
      const open = S.phase === 'play' && !S.mins; S.left += open ? dt : -dt; // an unlimited match counts up
      if (!open && S.left <= 0) { if (S.phase === 'ready') { S.phase = 'play'; S.left = S.mins * 60000; } else { S.phase = 'over'; S.left = 0; } dirty = true; }
      for (const p of S.players) {
        if (p.down > 0 && (p.down -= dt) <= 0) { p.down = 0; p.hp = 100; p.shield = SHIELD; dirty = true; }
        else if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
      }
    }
    if (S.phase === 'lobby') {
      const n = S.players.length; S.players = S.players.filter(p => p.on || now - p._gone < 10000);
      if (S.players.length !== n) { for (const [t, id] of tokens) if (!S.players.some(p => p.id === id)) tokens.delete(t); dirty = true; }
    }
    if (dirty) { sent = now; push(); } else if (hit) push(true);
  }
  function accept(c) {
    c.on('data', m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        let p = S.players.find(p => p.id === tokens.get(m.token));
        if (!p) {
          if (S.phase !== 'lobby') return send(c, { t: 'no', why: 'That match already started. Join when it ends.' });
          if (S.players.length >= MAX) return send(c, { t: 'no', why: 'That game is full.' });
          p = add(m.name); tokens.set(String(m.token), p.id);
        }
        const old = conns.get(p.id); conns.set(p.id, c); c._id = p.id; if (old && old !== c) old.close();
        p.pid = c.peer; p.voice = false; p.on = true; send(c, { t: 'you', id: p.id }); return push();
      }
      if (c._id && conns.get(c._id) === c) act(c._id, m);
    });
    const gone = () => { if (c._id && conns.get(c._id) === c) { conns.delete(c._id); const p = S.players.find(p => p.id === c._id); if (p) { p.on = false; p._gone = Date.now(); push(); } } };
    c.on('close', gone); c.on('error', gone);
    c.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') gone(); });
  }
  function create(name) {
    host = true;
    return new Promise((ok, no) => {
      let tries = 0, opened = false;
      const go = () => {
        code = Array.from({ length: 4 }, () => 'BCDFGHJKMNPQRSTVWXZ'[Math.floor(Math.random() * 19)]).join('');
        peer = new Peer(PRE + code, opts);
        peer.on('open', () => { if (opened) return; opened = true; S = blank(); { const p = add(name); myId = p.id; p.pid = PRE + code; } last = Date.now(); hostT = setInterval(clock, 100); ok(code); push(); });
        peer.on('connection', accept); peer.on('call', c => cb.call(c));
        peer.on('disconnected', () => opened && setTimeout(() => { try { peer.disconnected && !peer.destroyed && peer.reconnect(); } catch {} }, 1500));
        peer.on('error', e => { if (e.type === 'unavailable-id' && !opened && tries++ < 5) { peer.destroy(); go(); } else if (!opened) no(e); else console.warn(e); });
      };
      go();
    });
  }

  /* ---------- everyone else ---------- */
  function dial() {
    const c = peer.connect(PRE + code, { reliable: true }); conn = c;
    c.on('open', () => { lastHeard = Date.now(); c.send({ t: 'hello', token, name: joinInfo.name }); });
    c.on('data', m => {
      if (c !== conn || !m) return; lastHeard = Date.now();
      if (m.t === 'you') { myId = m.id; cb.status(''); joinInfo.ok?.(code); joinInfo.ok = joinInfo.no = null; }
      if (m.t === 'no') { closing = true; joinInfo.no?.(new Error(m.why)); }
      if (m.t === 'state' && myId) { for (const p of m.s.players) p.sigs ??= S?.players.find(o => o.id === p.id)?.sigs || []; S = m.s; cb.state(S); }
      if (m.t === 'event' && S) cb.event(m.e);
    });
  }
  function join(c, name) {
    host = false; closing = false; myId = null; code = c.toUpperCase();
    return new Promise((ok, no) => {
      const fail = e => { closing = true; clearInterval(hostT); no(e); };
      joinInfo = { name, ok, no: fail }; lastHeard = Date.now();
      setTimeout(() => joinInfo.no?.(new Error("Couldn't connect to the host. Put every phone on the same Wi-Fi, or outside, on one phone's hotspot. Then try again.")), 20000);
      peer = new Peer(opts); peer.on('call', c => cb.call(c));
      peer.on('open', () => { if (!conn || !conn.open) dial(); });
      peer.on('error', e => { if (joinInfo.no) joinInfo.no(e.type === 'peer-unavailable' ? new Error('No game with that code. Check it with the host.') : e); });
      peer.on('disconnected', () => setTimeout(() => { try { !closing && peer.disconnected && !peer.destroyed && peer.reconnect(); } catch {} }, 1500));
      hostT = setInterval(() => { // host sends something every second, so silence means the link dropped
        if (closing || !myId || Date.now() - lastHeard < 4000) return;
        cb.status('Reconnecting to the host…'); lastHeard = Date.now() - 1000;
        try { conn?.close(); } catch {} if (peer.disconnected) { try { peer.reconnect(); } catch {} } else dial();
      }, 500);
    });
  }
  const request = m => host ? act(myId, m) : conn && send(conn, m);
  const control = {
    start(mins, area) { if (!host) return; S.area = area || null; S.mins = mins >= 0 && mins <= 180 ? Math.round(mins) : 5; /* 0 = unlimited */ S.score = { red: 0, blue: 0 }; for (const p of S.players) Object.assign(p, { hp: 100, pts: 0, kills: 0, deaths: 0, down: 0, shield: 0 }); S.phase = 'ready'; S.left = 10000; push(); },
    end() { if (host && S.phase === 'play') { S.phase = 'over'; S.left = 0; push(); } },
    lobby() { if (host) { S.phase = 'lobby'; push(); } }
  };
  function stop() { closing = true; clearInterval(hostT); try { peer?.destroy(); } catch {} conn = null; }
  return { create, join, request, control, cb, stop, get peer() { return peer; }, get me() { return myId; }, get host() { return host; }, get state() { return S; }, get code() { return code; } };
})();
