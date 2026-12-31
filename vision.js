// Finds people on camera and works out which player each one is.
// Everything here runs on the phone. No video is ever sent anywhere.
const Vision = (() => {
  const V = '1.5.0', CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}`;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  const FINDER = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
  const video = document.getElementById('cam');
  const mk = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const [crop, cctx] = mk(), [tiny, tctx] = mk(), [mark, mctx] = mk();
  tiny.width = tiny.height = 24;
  let pose, finder, detector, tracks = [], pace = 60, lastPass = 0, seenMarks = [], step = 0, busyUntil = 0, zoom = 1;

  async function camera() {
    if (video.srcObject && video.srcObject.getTracks().some(t => t.readyState === 'live')) return;
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    video.srcObject = s; await video.play();
  }
  let loading, safe = false, fails = 0;
  function load() {
    return loading ||= (async () => {
      const { PoseLandmarker, ObjectDetector, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const make = delegate => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numPoses: 4, outputSegmentationMasks: !safe, minPoseDetectionConfidence: .45, minPosePresenceConfidence: .5 });
      if (new URLSearchParams(location.search).has('cpu')) pose = await make('CPU');
      else { try { pose = await make('GPU'); } catch (e) { console.warn('GPU failed, using CPU', e); pose = await make('CPU'); } }
      // Second finder: slower to give detail, but it spots people from behind, side-on and farther away
      const extra = d => ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: FINDER, delegate: d }, runningMode: 'IMAGE', scoreThreshold: .5, maxResults: 6, categoryAllowlist: ['person'] });
      if (new URLSearchParams(location.search).has('cpu')) finder = await extra('CPU').catch(() => null); else finder = await extra('GPU').catch(() => extra('CPU')).catch(e => { console.warn('Second finder unavailable', e); return null; });
      detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 3 });
    })().catch(e => { loading = null; throw e; });
  }

  // The model shrinks its input to a small square, so far-off players vanish.
  // So the passes take turns: the whole picture, then the middle, then a tighter middle, which works like zooming in.
  function region(kind) {
    const w = video.videoWidth, h = video.videoHeight;
    if (kind === 'wide') return { x: 0, y: 0, w, h };
    const s = Math.min(Math.max(w, h) * (kind === 'far' ? .23 : .4) / Math.sqrt(zoom), w, h);
    return { x: (w - s) / 2, y: (h - s) / 2, w: s, h: s };
  }
  function look(kind) {
    const r = region(kind), k = 320 / Math.max(r.w, r.h), even = n => Math.max(32, Math.round(n * k / 32) * 32);
    crop.width = even(r.w); crop.height = even(r.h); // multiples of 32: the outline code in MediaPipe crashes on odd widths
    cctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, crop.width, crop.height); return { r, kx: crop.width / r.w, ky: crop.height / r.h };
  }
  function findPeople(kind) {
    const { r } = look(kind), out = pose.detect(crop);
    // The mask is the person's real outline, pixel by pixel. It only covers what the camera can see, so walls block shots.
    const found = out.landmarks.map((l, i) => ({ pt: l.map(p => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h, v: p.visibility ?? 1 })), m: out.segmentationMasks?.[i] })).filter(f => real(f.pt))
      .map(({ pt, m }) => ({ pt, box: bounds(pt), mask: m && { a: m.getAsFloat32Array().slice(), w: m.width, h: m.height, r }, ...readPose(pt) }));
    for (const m of out.segmentationMasks || []) m.close(); out.close?.(); follow(found);
  }
  function findBodies(kind) {
    if (!finder) return findPeople(kind);
    const { r, kx, ky } = look(kind), w = video.videoWidth, h = video.videoHeight;
    follow(finder.detect(crop).detections.map(d => { const b = d.boundingBox; return { x0: r.x + b.originX / kx, y0: r.y + b.originY / ky, x1: r.x + (b.originX + b.width) / kx, y1: r.y + (b.originY + b.height) / ky }; })
      // Skip people cut off by the edge of a zoomed view, because the wider view has them whole
      .filter(b => b.x1 - b.x0 > 14 && b.y1 - b.y0 > 30 && (kind === 'wide' || !(b.x0 < r.x + 4 || b.x1 > r.x + r.w - 4 || b.y0 < r.y + 4 || b.y1 > r.y + r.h - 4)))
      .map(box => ({ box, ...readBox(box, box.y1 > h - 6) })));
  }
  // Reject shapes that aren't a believable upright person, such as a coat on a chair
  function real(q) {
    const top = mid(q[11], q[12]), hip = mid(q[23], q[24]), len = Math.hypot(hip.x - top.x, hip.y - top.y), wid = Math.hypot(q[11].x - q[12].x, q[11].y - q[12].y);
    return Math.min(q[11].v, q[12].v) > .5 && hip.y > top.y && q[0].y < top.y && len > 18 && wid < len * 1.7;
  }
  // Follow each person from one pass to the next, so the box glides instead of jumping between the two views
  const life = () => Math.max(600, Math.min(2200, pace * 9));
  const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
  const overlap = (a, b) => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) }) / (Math.min(area(a), area(b)) || 1);
  const tall = b => (b.y1 - b.y0) / (b.x1 - b.x0 || 1);
  // Follow each person from one pass to the next. Both finders feed the same track, so they back each other up.
  function follow(found) {
    const now = performance.now(), taken = new Set(); tracks = tracks.filter(t => now - t.seen < life() + 300);
    for (const f of found) {
      let t = null, best = .3; const cx = (f.box.x0 + f.box.x1) / 2, w = f.box.x1 - f.box.x0;
      for (const o of tracks) { const shift = Math.abs((o.box.x0 + o.box.x1) / 2 - cx) / Math.max(w, o.box.x1 - o.box.x0), s = overlap(f.box, o.box) - shift; if (!taken.has(o) && s > best) { best = s; t = o; } }
      if (!t) { t = { box: f.box, hits: 0, sig: null, detAt: 0, ptAt: 0 }; tracks.push(t); }
      if (!f.pt) t.detAt = now;
      if (!f.pt || now - t.detAt > 700) { const k = best > .8 ? .28 : .75; t.box = Object.fromEntries(Object.keys(t.box).map(e => [e, t.box[e] + (f.box[e] - t.box[e]) * k])); }
      if (f.pt) { const old = t.pt && now - t.ptAt < 500 ? t.pt : f.pt; t.pt = f.pt.map((p, i) => ({ x: old[i].x + (p.x - old[i].x) * .6, y: old[i].y + (p.y - old[i].y) * .6, v: p.v })); t.ptAt = now; t.mask = f.mask && { ...f.mask, box: { ...t.box } }; }
      if (f.raw && (f.pt || now - t.ptAt > 500)) { t.raw = f.raw; t.patch = f.patch; t.legs = f.legs; t.sig = t.sig ? blend(t.sig, f.raw, like(f.raw, t.sig) > .5 ? .35 : .6) : f.raw; }
      t.seen = now; t.hits++; taken.add(t);
    }
  }
  // Box around the parts of the body the camera can really see
  function bounds(q) {
    const len = Math.hypot(q[11].x - q[23].x, q[11].y - q[23].y), on = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].filter(i => q[i].v > .5).map(i => q[i]), xs = on.map(p => p.x), ys = on.map(p => p.y), m = len * .16;
    return { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(q[0].y - len * .32, ...ys), y1: Math.max(...ys) + m * .6 };
  }
  function findMarks(far) {
    // Take turns: a big area for close markers, then a small one enlarged 3x for far ones.
    const w = video.videoWidth, h = video.videoHeight, s = Math.min(far ? 256 : Math.max(w, h) / 2, w, h), k = far ? 3 : Math.min(1, 640 / s), x = (w - s) / 2, y = (h - s) / 2, n = Math.round(s * k);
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
    if (!pose || !detector || video.readyState < 2 || !video.videoWidth || now < busyUntil) return;
    const t = now; if (lastPass) pace += (Math.min(700, now - lastPass) - pace) * .15; lastPass = now; step++;
    const turn = step % 7; light();
    try { turn === 6 ? findMarks(step % 14 === 6) : turn % 2 ? findPeople(['zoom', 'far', 'wide'][turn >> 1]) : findBodies(['wide', 'zoom', 'far'][turn >> 1]); fails = 0; }
    catch (e) { console.warn(e); if (++fails > 2) { // the finder crashed: restart it, this time without outlines
      safe = true; fails = 0; pose = finder = detector = loading = null; load().catch(console.error); } }
    busyUntil = performance.now() + Math.max(12, (performance.now() - t) * .35); // leave the phone some breathing room
  }

  // Clothing signature: 16 numbers for the top half, then 16 for the legs (all zero when the legs are out of view).
  // Each 16 is 12 hue buckets for color plus 4 for black-to-white.
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const fit = (x0, x1, y0, y1) => { const b = { x0: Math.max(0, x0), x1: Math.min(video.videoWidth, x1), y0: Math.max(0, y0), y1: Math.min(video.videoHeight, y1) }; return b.x1 - b.x0 < 5 || b.y1 - b.y0 < 5 || area(b) < (x1 - x0) * (y1 - y0) * .6 ? null : b; };
  function colors(boxes) {
    const hist = new Array(16).fill(0);
    for (const r of boxes) {
      tctx.drawImage(video, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, 0, 0, 24, 24);
      const d = tctx.getImageData(0, 0, 24, 24).data;
      for (let i = 0; i < d.length; i += 4) {
        const r = Math.min(1, d[i] / 255 * fix[0]), g = Math.min(1, d[i + 1] / 255 * fix[1]), b = Math.min(1, d[i + 2] / 255 * fix[2]), mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn, s = mx ? c / mx : 0;
        // Strong color counts as hue, weak color as grey, with a gradual handover between
        // them so a grey shirt that one phone sees as slightly tinted still matches.
        const col = mx > .14 ? Math.max(0, Math.min(1, (s - .22) / .25)) : 0;
        if (col) {
          let h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
          h *= 2; const a = Math.floor(h) % 12, f = h - Math.floor(h); hist[a] += col * (1 - f); hist[(a + 1) % 12] += col * f;
        }
        if (col < 1) { const v = Math.min(2.999, mx * 3), a = Math.floor(v), f = v - a; hist[12 + a] += (1 - col) * (1 - f); hist[13 + a] += (1 - col) * f; }
      }
    }
    const sum = hist.reduce((a, b) => a + b, 0); return hist.map(v => +(v / sum).toFixed(2));
  }
  // Light correction. Phones and rooms tint and dim the picture differently, so nudge every frame part-way toward
  // neutral before reading colors. Only part-way, so a big green lawn can't turn a shirt pink.
  const [lamp, lctx] = mk(); lamp.width = lamp.height = 16; let fix = [1, 1, 1], fixAt = 0;
  function light() {
    const now = performance.now(); if (now - fixAt < 250) return; const first = !fixAt; fixAt = now; lctx.drawImage(video, 0, 0, 16, 16); const d = lctx.getImageData(0, 0, 16, 16).data, m = [0, 0, 0];
    for (let i = 0; i < 1024; i += 4) for (let c = 0; c < 3; c++) m[c] += Math.min(235, d[i + c]) / 256; const g = (m[0] + m[1] + m[2]) / 3 || 1, gain = Math.max(.75, Math.min(1.7, 118 / g)) ** .7;
    fix = fix.map((f, c) => { const want = gain * Math.max(.75, Math.min(1.3, g / (m[c] || 1))) ** .7; return first ? want : f + (want - f) * .5; });
  }
  const NONE = new Array(16).fill(0);
  const read = (patch, legs) => patch ? { patch, legs, raw: [...colors([patch]), ...(legs.length ? colors(legs) : NONE)] } : { raw: null };
  function readPose(pt) {
    const top = mid(pt[11], pt[12]), hip = mid(pt[23], pt[24]), len = Math.hypot(hip.x - top.x, hip.y - top.y), wid = Math.max(Math.hypot(pt[11].x - pt[12].x, pt[11].y - pt[12].y) * .6, len * .28), cx = (top.x + hip.x) / 2;
    const legs = [[23, 25], [24, 26]].filter(([a, b]) => pt[b].v > .6).map(([a, b]) => { const m = mid(pt[a], pt[b]), h = Math.abs(pt[b].y - pt[a].y); return fit(m.x - len * .1, m.x + len * .1, m.y - h * .25, m.y + h * .3); }).filter(Boolean);
    return read(fit(cx - wid / 2, cx + wid / 2, top.y + len * .28, top.y + len * .82), legs);
  }
  function readBox(b, cut) { // typical body proportions, for when only the outline is known
    const w = b.x1 - b.x0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, full = tall(b) > 1.9 && !cut, half = Math.min(w * .2, h * .09);
    if (full) return read(fit(cx - half, cx + half, b.y0 + h * .24, b.y0 + h * .44), [fit(cx - half, cx + half, b.y0 + h * .58, b.y0 + h * .74)].filter(Boolean));
    const near = cut && tall(b) < 1.5; return read(near ? fit(cx - w * .17, cx + w * .17, b.y0 + h * .5, b.y0 + h * .82) : fit(cx - w * .16, cx + w * .16, b.y0 + h * .34, b.y0 + h * .58), []);
  }
  function swatch(s) { // the strongest color in a signature, for showing on screen
    const i = s.indexOf(Math.max(...s.slice(0, 16))); return i < 12 ? `hsl(${i * 30} 75% 48%)` : `hsl(0 0% ${[8, 36, 66, 96][i - 12]}%)`;
  }
  // 1 = same color mix, 0 = nothing in common. Big color areas count most, so logos, shadows and hair matter little.
  // Let each bucket spill a little into its neighbours, so a shirt still matches when another phone sees it slightly warmer or cooler
  const soft = s => s.map((v, i) => i < 12 ? v + .35 * (s[(i + 11) % 12] + s[(i + 1) % 12]) : v + .25 * ((i > 12 ? s[i - 1] : 0) + (s[i + 1] || 0)));
  const same = (p, q) => { const a = soft(p), b = soft(q); let d = 0, x = 0, y = 0; for (let i = 0; i < 16; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x * y) || 1); };
  const top = s => s.slice(0, 16), low = s => s.slice(16), hasLegs = s => low(s).some(v => v > 0);
  // Tops decide it. Legs can only count against a match, because many people wear the same jeans.
  const like = (a, b) => same(top(a), top(b)) * (hasLegs(a) && hasLegs(b) ? .78 + .22 * same(low(a), low(b)) : 1);
  const blend = (a, b, k) => { const legs = hasLegs(b); return a.map((v, i) => i > 15 && (!legs || !hasLegs(a)) ? (legs ? b[i] : v) : v + (b[i] - v) * k); };
  const match = (sig, sigs) => Math.max(...sigs.map(s => like(sig, s)));

  // Turn a full-body scan into up to six looks (front, sides, back), leaving out stray readings
  function summarize(all) {
    const good = all.filter(a => all.filter(b => b !== a && like(a, b) > .8).length >= 2); if (good.length < 6) return null;
    const score = a => good.reduce((s, b) => s + like(a, b), 0), picks = [good.reduce((a, b) => score(b) > score(a) ? b : a)];
    while (picks.length < 6) { const far = good.map(a => [match(a, picks), a]).sort((x, y) => x[0] - y[0])[0]; if (far[0] > .93) break; picks.push(far[1]); }
    return picks;
  }

  // Whose shirt is this? `others` is every player except me. A shirt that matches nobody is a stranger,
  // even when there's only one other player. Players who haven't been scanned can only be hit by marker.
  // Keep learning during the match: when someone is recognised beyond doubt, remember how they look in this light
  const learned = new Map();
  const looks = p => { const l = learned.get(p.id); return l && l.from === p.sigs[0]?.join() ? [...p.sigs, l.sig] : p.sigs; };
  function learn(t, others) {
    const now = performance.now(); if (!t.sig || t.hits < 8 || now - (t.learnAt || 0) < 1200) return; const p = others.find(o => o.id === t.pid); if (!p?.sigs.length) return;
    const s = match(t.sig, looks(p)), rival = Math.max(0, ...others.filter(o => o !== p && o.sigs.length).map(o => match(t.sig, o.sigs)));
    if (s < .84 || s - rival < .25 || match(t.sig, p.sigs) < .66) return; t.learnAt = now;
    const from = p.sigs[0].join(), l = learned.get(p.id); learned.set(p.id, { from, sig: l && l.from === from ? blend(l.sig, t.sig, .3) : t.sig });
  }
  const MATCH = .74, KEEP = .5, EDGE = .06;
  function identify(sig, others, myTeam, prev) {
    if (!sig) return { unclear: true };
    const r = others.filter(p => p.sigs.length).map(p => [match(sig, looks(p)), p]).sort((a, b) => b[0] - a[0]); // best match first
    // Once someone is recognised, keep the name through bad light or an odd angle unless another player clearly fits better
    const held = r.find(x => x[1].id === prev); if (held && held[0] > KEEP && r[0][0] - held[0] < .15) return { player: held[1] };
    if (!r.length || r[0][0] < MATCH) return { unclear: true };
    // Two enemies who look alike: pick the closer match. Enemy vs teammate: don't guess.
    if (r[1] && r[0][0] - r[1][0] < EDGE && (r[0][1].team === myTeam) !== (r[1][1].team === myTeam)) return { unclear: true };
    return { player: r[0][1] };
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
  // Backup when there's no outline: slim shapes around body parts the camera can actually see
  function bodyHit(p, q) {
    const w = Math.hypot(q[11].x - q[12].x, q[11].y - q[12].y), len = Math.hypot(q[11].x - q[23].x, q[11].y - q[23].y), see = (...i) => i.every(n => q[n].v > .6);
    if (see(11, 12, 23, 24) && (inside(p, [q[11], q[12], q[24], q[23]]) || near(p, mid(q[11], q[12]), mid(q[23], q[24]), Math.max(w * .4, len * .18)))) return true;
    if (see(0) && Math.hypot(p.x - q[0].x, p.y - q[0].y) < len * .22) return true;
    return [[11, 13, .1], [13, 15, .08], [12, 14, .1], [14, 16, .08], [23, 25, .13], [25, 27, .1], [24, 26, .13], [26, 28, .1]].some(([a, b, r]) => see(a, b) && near(p, q[a], q[b], len * r));
  }
  function hit(v, c) {
    const t = v.track, now = performance.now(), b = v.frame, w = b.x1 - b.x0, h = b.y1 - b.y0; if (!v.live) return false;
    const m = t.mask;
    if (m && now - t.ptAt < Math.max(420, Math.min(1800, pace * 7))) { // slide the outline along with the person since it was taken
      const x = c.x - ((b.x0 + b.x1) - (m.box.x0 + m.box.x1)) / 2, y = c.y - ((b.y0 + b.y1) - (m.box.y0 + m.box.y1)) / 2, s = h * .008;
      return [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]].some(([dx, dy]) => { const i = Math.round((x + dx - m.r.x) / m.r.w * m.w), j = Math.round((y + dy - m.r.y) / m.r.h * m.h); return i >= 0 && j >= 0 && i < m.w && j < m.h && m.a[j * m.w + i] > .5; });
    }
    if (v.pt) return bodyHit(c, v.pt);
    // Outline-only sighting, such as from behind: stay near the middle, and the clothes under the crosshair must match
    if (Math.abs(c.x - (b.x0 + b.x1) / 2) > w * .28 || c.y < b.y0 + h * .02 || c.y > b.y1 - h * .02) return false;
    if (c.y < b.y0 + h * .15) return Math.abs(c.x - (b.x0 + b.x1) / 2) < w * .14;
    const spot = fit(c.x - h * .025, c.x + h * .025, c.y - h * .025, c.y + h * .025); if (!spot || !t.sig) return false; const s = colors([spot]);
    return same(s, top(t.sig)) > .5 || (hasLegs(t.sig) && same(s, low(t.sig)) > .5);
  }
  const ms0 = now => { const out = []; for (const s of seenMarks) if (s && now - s.at < Math.max(900, pace * 16)) for (const m of s.marks) if (!out.some(o => o.slot === m.slot)) out.push(m); return out; };
  function visible(others, myTeam) {
    const now = performance.now(), ms = ms0(now), list = tracks.filter(t => (t.hits > 1 || pace > 130) && now - t.seen < life());
    const used = new Set();
    const out = list.map(p => {
      const m = ms.find(m => m.cx > p.box.x0 && m.cx < p.box.x1 && m.cy > p.box.y0 && m.cy < p.box.y1), who = m && others.find(o => o.slot === m.slot);
      if (m) used.add(m);
      const id = who ? { player: who } : identify(p.sig, others, myTeam, p.pid); p.pid = id.player?.id; if (!who) learn(p, others);
      return { track: p, live: now - p.seen < Math.max(420, Math.min(1800, pace * 5)), pt: now - p.ptAt < Math.max(400, pace * 7) ? p.pt : null, frame: p.box, raw: p.raw, sig: p.sig, patch: p.patch, legs: p.legs, ...id };
    });
    // A marker can be read even when the body isn't found, such as from behind.
    for (const m of ms) if (!used.has(m)) { const who = others.find(o => o.slot === m.slot); if (who) out.push({ box: m, player: who }); }
    return out;
  }
  const centre = () => ({ x: video.videoWidth / 2, y: video.videoHeight / 2 });
  // Focal length in pixels, assuming a typical main phone camera. Turns degrees and sizes into pixels and metres.
  const focal = () => Math.max(video.videoWidth, video.videoHeight) * .75;
  // About 0.5 m from shoulders to hips, and a printed marker about 0.17 m wide.
  const metres = v => v.box ? focal() * .17 / v.box.size : !v.pt ? focal() * (tall(v.frame) > 1.9 ? 1.7 : .9) / (v.frame.y1 - v.frame.y0) : focal() * .5 / Math.max(1, Math.hypot(v.pt[11].x + v.pt[12].x - v.pt[23].x - v.pt[24].x, v.pt[11].y + v.pt[12].y - v.pt[23].y - v.pt[24].y) / 2);
  const headshot = (v, c) => v.box ? false : !v.pt ? tall(v.frame) > 1.9 && c.y < v.frame.y0 + (v.frame.y1 - v.frame.y0) * .14 : Math.hypot(c.x - v.pt[0].x, c.y - v.pt[0].y) < Math.hypot(v.pt[11].x - v.pt[12].x, v.pt[11].y - v.pt[12].y) * .45;
  // A point off the crosshair by some degrees, for spread and recoil
  const off = (dx, dy) => { const c = centre(), f = focal() * Math.PI / 180; return { x: c.x + dx * f, y: c.y + dy * f }; };
  function aimed(list, c = centre()) {
    return list.find(v => v.track ? hit(v, c) : Math.abs(c.x - v.box.cx) < v.box.size && c.y > v.box.cy - v.box.size * 1.6 && c.y < v.box.cy + v.box.size * 2);
  }
  return { camera, load, tick, visible, aimed, match, summarize, hasLegs, swatch, metres, headshot, off, focal, video, set zoom(z) { zoom = z; }, get zoom() { return zoom; }, get ready() { return !!pose && !!detector; }, get outlines() { return !safe; } };
})();
