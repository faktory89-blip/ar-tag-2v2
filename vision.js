// Finds people on camera and works out which player each one is.
// Everything here runs on the phone. No video is ever sent anywhere.
const Vision = (() => {
  const V = '1.5.0', CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}`;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  const video = document.getElementById('cam');
  const mk = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const [crop, cctx] = mk(), [tiny, tctx] = mk(), [mark, mctx] = mk();
  tiny.width = tiny.height = 24;
  let pose, detector, people = { wide: [], zoom: [] }, stamp = { wide: 0, zoom: 0 }, seenMarks = [], step = 0, busyUntil = 0, zoom = 1;

  async function camera() {
    if (video.srcObject && video.srcObject.getTracks().some(t => t.readyState === 'live')) return;
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    video.srcObject = s; await video.play();
  }
  let loading;
  function load() {
    return loading ||= (async () => {
      const { PoseLandmarker, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const make = delegate => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numPoses: 4, minPoseDetectionConfidence: .45, minPosePresenceConfidence: .45 });
      if (new URLSearchParams(location.search).has('cpu')) pose = await make('CPU');
      else { try { pose = await make('GPU'); } catch (e) { console.warn('GPU failed, using CPU', e); pose = await make('CPU'); } }
      detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 3 });
    })().catch(e => { loading = null; throw e; });
  }

  // The model shrinks its input to a small square, so far-off players vanish.
  // Every other pass looks only at the middle of the picture, which works like a zoom.
  function region(kind) {
    const w = video.videoWidth, h = video.videoHeight;
    if (kind === 'wide') return { x: 0, y: 0, w, h };
    const s = Math.min(Math.max(w, h) * .38 / Math.sqrt(zoom), w, h);
    return { x: (w - s) / 2, y: (h - s) / 2, w: s, h: s };
  }
  function findPeople(kind) {
    const r = region(kind), k = Math.min(1, 512 / Math.max(r.w, r.h));
    crop.width = Math.round(r.w * k); crop.height = Math.round(r.h * k);
    cctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, crop.width, crop.height);
    const out = pose.detect(crop);
    people[kind] = out.landmarks.map(l => {
      const pt = l.map(p => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h }));
      const person = { pt }; person.sig = shirt(pt); return person;
    });
    out.close?.();
    stamp[kind] = performance.now();
  }
  function findMarks() {
    // Take turns: a big area for close markers, then a small one enlarged 3x for far ones.
    const far = step % 8 === 3, w = video.videoWidth, h = video.videoHeight, s = Math.min(far ? 256 : Math.max(w, h) / 2, w, h), k = far ? 3 : Math.min(1, 640 / s), x = (w - s) / 2, y = (h - s) / 2, n = Math.round(s * k);
    mark.width = mark.height = n; mctx.imageSmoothingEnabled = true; mctx.drawImage(video, x, y, s, s, 0, 0, n, n);
    const marks = detector.detect(mctx.getImageData(0, 0, n, n)).filter(m => m.id < 8).map(m => {
      const c = m.corners.map(p => ({ x: p.x / k + x, y: p.y / k + y }));
      const cx = c.reduce((a, p) => a + p.x, 0) / 4, cy = c.reduce((a, p) => a + p.y, 0) / 4;
      return { slot: m.id, cx, cy, size: Math.hypot(c[0].x - c[1].x, c[0].y - c[1].y) };
    });
    seenMarks[far ? 1 : 0] = { at: performance.now(), marks };
  }
  function tick() {
    const now = performance.now();
    if (!pose || video.readyState < 2 || !video.videoWidth || now < busyUntil) return;
    const t = now; step++;
    try { step % 4 === 3 ? findMarks() : findPeople(step % 2 ? 'zoom' : 'wide'); } catch (e) { console.warn(e); }
    busyUntil = performance.now() + Math.max(12, (performance.now() - t) * .35); // leave the phone some breathing room
  }

  // Shirt signature: 12 hue buckets for colour plus 4 for black-to-white.
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  function shirt(pt) {
    const top = mid(pt[11], pt[12]), hip = mid(pt[23], pt[24]);
    const len = Math.hypot(hip.x - top.x, hip.y - top.y), wid = Math.max(Math.hypot(pt[11].x - pt[12].x, pt[11].y - pt[12].y) * .6, len * .28);
    const x0 = Math.max(0, top.x - wid / 2), x1 = Math.min(video.videoWidth, top.x + wid / 2);
    const y0 = Math.max(0, top.y + len * .15), y1 = Math.min(video.videoHeight, top.y + len * .75);
    if (x1 - x0 < 6 || y1 - y0 < 6) return null;
    tctx.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, 24, 24);
    const d = tctx.getImageData(0, 0, 24, 24).data, hist = new Array(16).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn, s = mx ? c / mx : 0;
      // Strong colour counts as hue, weak colour as grey, with a gradual handover between
      // them so a grey shirt that one phone sees as slightly tinted still matches.
      const col = mx > .14 ? Math.max(0, Math.min(1, (s - .22) / .25)) : 0;
      if (col) {
        let h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
        h *= 2; const a = Math.floor(h) % 12, f = h - Math.floor(h); hist[a] += col * (1 - f); hist[(a + 1) % 12] += col * f;
      }
      if (col < 1) { const v = Math.min(2.999, mx * 3), a = Math.floor(v), f = v - a; hist[12 + a] += (1 - col) * (1 - f); hist[13 + a] += (1 - col) * f; }
    }
    const sum = hist.reduce((a, b) => a + b, 0); return hist.map(v => +(v / sum).toFixed(3));
  }
  const like = (a, b) => a.reduce((s, v, i) => s + Math.sqrt(v * b[i]), 0);
  const match = (sig, sigs) => Math.max(...sigs.map(s => like(sig, s)));

  // others: every player except me. Returns { player } or { unclear: true }.
  function identify(sig, others, myTeam) {
    if (others.length === 1) return { player: others[0] };
    const known = others.filter(p => p.sigs.length), blank = others.filter(p => !p.sigs.length);
    if (sig && known.length) {
      const r = known.map(p => [match(sig, p.sigs), p]).sort((a, b) => b[0] - a[0]);
      if (r[0][0] >= .6) {
        // Two enemies who look alike: pick the closer match. Enemy vs teammate: don't guess.
        if (r[1] && r[0][0] - r[1][0] < .05 && (r[0][1].team === myTeam) !== (r[1][1].team === myTeam)) return { unclear: true };
        return { player: r[0][1] };
      }
    }
    return blank.length === 1 ? { player: blank[0] } : { unclear: true };
  }
  function inside(p, poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  }
  const near = (p, a, b, r) => {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < r;
  };
  function bodyHit(p, q) {
    const w = Math.max(Math.hypot(q[11].x - q[12].x, q[11].y - q[12].y), Math.hypot(q[23].x - q[11].x, q[23].y - q[11].y) * .5);
    if (inside(p, [q[11], q[12], q[24], q[23]]) || near(p, mid(q[11], q[12]), mid(q[23], q[24]), w * .5)) return true;
    if (Math.hypot(p.x - q[0].x, p.y - q[0].y) < w * .45) return true;
    return [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]].some(([a, b]) => near(p, q[a], q[b], w * .2));
  }
  const ms0 = now => { const out = []; for (const s of seenMarks) if (s && now - s.at < 700) for (const m of s.marks) if (!out.some(o => o.slot === m.slot)) out.push(m); return out; };
  function visible(others, myTeam) {
    const now = performance.now(), fresh = k => now - stamp[k] < 450 ? people[k] : [];
    const ms = ms0(now), list = [...fresh('zoom')];
    for (const p of fresh('wide')) { const c = mid(p.pt[11], p.pt[24]); if (!list.some(o => bodyHit(c, o.pt))) list.push(p); }
    const used = new Set();
    const out = list.map(p => {
      const m = ms.find(m => bodyHit({ x: m.cx, y: m.cy }, p.pt)), who = m && others.find(o => o.slot === m.slot);
      if (m) used.add(m);
      return { ...p, ...(who ? { player: who } : identify(p.sig, others, myTeam)) };
    });
    // A marker can be read even when the body isn't found, such as from behind.
    for (const m of ms) if (!used.has(m)) { const who = others.find(o => o.slot === m.slot); if (who) out.push({ box: m, player: who }); }
    return out;
  }
  const centre = () => ({ x: video.videoWidth / 2, y: video.videoHeight / 2 });
  // Focal length in pixels, assuming a typical main phone camera. Turns degrees and sizes into pixels and metres.
  const focal = () => Math.max(video.videoWidth, video.videoHeight) * .75;
  // About 0.5 m from shoulders to hips, and a printed marker about 0.17 m wide.
  const metres = v => v.box ? focal() * .17 / v.box.size : focal() * .5 / Math.max(1, Math.hypot(v.pt[11].x + v.pt[12].x - v.pt[23].x - v.pt[24].x, v.pt[11].y + v.pt[12].y - v.pt[23].y - v.pt[24].y) / 2);
  const headshot = (v, c) => !!v.pt && Math.hypot(c.x - v.pt[0].x, c.y - v.pt[0].y) < Math.hypot(v.pt[11].x - v.pt[12].x, v.pt[11].y - v.pt[12].y) * .45;
  // A point off the crosshair by some degrees, for spread and recoil
  const off = (dx, dy) => { const c = centre(), f = focal() * Math.PI / 180; return { x: c.x + dx * f, y: c.y + dy * f }; };
  function aimed(list, c = centre()) {
    return list.find(v => v.pt ? bodyHit(c, v.pt) : Math.abs(c.x - v.box.cx) < v.box.size * 1.4 && c.y > v.box.cy - v.box.size * 2.2 && c.y < v.box.cy + v.box.size * 3.5);
  }
  return { camera, load, tick, visible, aimed, match, metres, headshot, off, focal, video, set zoom(z) { zoom = z; }, get zoom() { return zoom; }, get ready() { return !!pose; } };
})();
