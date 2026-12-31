// The 3D weapon in your hands. Models are built from simple shapes in code, so there's nothing to download
// except three.js. To use your own Blender model instead, export it as .glb and list it here:
//   const MODELS = { rifle: { file: 'models/rifle.glb', scale: 1 } };
// Model it in centimetres with the barrel pointing along -Z and the grip at the origin. Name moving parts
// "slide", "pump", "bolt" or "mag", and put an empty called "muzzle" at the end of the barrel.
const MODELS = {};
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const canvas = document.getElementById('gun');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(52, 1, 2, 400);
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .03).texture; pm.dispose();
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-30, 60, 25); scene.add(sun);
const flashLight = new THREE.PointLight(0xffb45e, 0, 160, 1.4); scene.add(flashLight);

/* materials: small painted textures give the surfaces grain, wear and stippling */
function paint(size, fn) { const c = document.createElement('canvas'); c.width = c.height = size; fn(c.getContext('2d'), size); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
const speck = (g, s, n, lo, hi, w = 1, h = 1) => { g.fillStyle = '#808080'; g.fillRect(0, 0, s, s); for (let i = 0; i < n; i++) { const v = lo + Math.random() * (hi - lo) | 0; g.fillStyle = `rgba(${v},${v},${v},.5)`; g.fillRect(Math.random() * s, Math.random() * s, w, h); } };
const grain = paint(256, (g, s) => speck(g, s, 26000, 60, 200)), brushed = paint(256, (g, s) => speck(g, s, 5000, 90, 165, 46, 1)), stipple = paint(128, (g, s) => { g.fillStyle = '#555'; g.fillRect(0, 0, s, s); for (let y = 0; y < s; y += 8) for (let x = 0; x < s; x += 8) { const r = g.createRadialGradient(x + 4, y + 4, 0, x + 4, y + 4, 4); r.addColorStop(0, '#fff'); r.addColorStop(1, '#555'); g.fillStyle = r; g.fillRect(x, y, 8, 8); } });
const walnut = paint(512, (g, s) => { g.fillStyle = '#5b3218'; g.fillRect(0, 0, s, s); for (let i = 0; i < 260; i++) { const y = Math.random() * s, d = Math.random(); g.strokeStyle = d < .6 ? `rgba(30,12,4,${.08 + Math.random() * .25})` : `rgba(168,98,48,${.05 + Math.random() * .16})`; g.lineWidth = .5 + Math.random() * 3; g.beginPath(); for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x / s * Math.PI * 2 + i % 3) * 7); g.stroke(); } });
walnut.colorSpace = THREE.SRGBColorSpace;
for (const [t, r] of [[grain, .12], [brushed, .07], [stipple, .3], [walnut, .045]]) t.repeat.set(r, r);
const std = o => new THREE.MeshStandardMaterial(o);
const M = {
  steel: std({ color: 0x25272a, metalness: .95, roughness: .42, roughnessMap: brushed, bumpMap: brushed, bumpScale: .25 }),
  alloy: std({ color: 0x1b1d1f, metalness: .55, roughness: .62, bumpMap: grain, bumpScale: .5 }),
  worn: std({ color: 0x8b8f94, metalness: 1, roughness: .3, roughnessMap: brushed }),
  poly: std({ color: 0x141516, metalness: 0, roughness: .78, bumpMap: grain, bumpScale: .9 }),
  tan: std({ color: 0x6d5d45, metalness: 0, roughness: .8, bumpMap: grain, bumpScale: .9 }),
  grip: std({ color: 0x101112, metalness: 0, roughness: .9, bumpMap: stipple, bumpScale: 2.2 }),
  wood: std({ map: walnut, metalness: 0, roughness: .42, bumpMap: walnut, bumpScale: .4 }),
  hole: std({ color: 0x020202, metalness: 0, roughness: 1, envMapIntensity: 0 }),
  brass: std({ color: 0xc9973f, metalness: 1, roughness: .25 }), shell: std({ color: 0x9c1f16, metalness: 0, roughness: .5 }),
  glass: std({ color: 0x1a2b48, metalness: .9, roughness: .06 }), dot: new THREE.MeshBasicMaterial({ color: 0xe8ffd8 })
};

/* builder: f = cm forward of the grip, y = cm up. Shapes are merged per material to keep it quick to draw. */
class Part {
  constructor() { this.group = new THREE.Group(); this.bag = new Map(); }
  put(geo, mat) { const g = geo.index ? geo.toNonIndexed() : geo; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); (this.bag.get(mat) || this.bag.set(mat, []).get(mat)).push(g); return this; }
  side(pts, w, mat, bevel = .18, x = 0, holes = []) {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))); for (const h of holes) s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(...p))));
    const b = Math.min(bevel, w * .4), g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2 });
    g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(Math.PI / 2); g.translate(x, 0, 0); return this.put(g, mat);
  }
  box(f0, f1, y0, y1, w, mat, bevel = .12, x = 0) { return this.side([[f0, y0], [f1, y0], [f1, y1], [f0, y1]], w, mat, bevel, x); }
  tube(f0, f1, y, r, mat, x = 0, r2 = r, seg = 28) { const g = new THREE.CylinderGeometry(r2, r, f1 - f0, seg); g.rotateX(-Math.PI / 2); g.translate(x, y, -(f0 + f1) / 2); return this.put(g, mat); }
  pin(f, y, r, w, mat, x = 0) { const g = new THREE.CylinderGeometry(r, r, w, 16); g.rotateZ(Math.PI / 2); g.translate(x, y, -f); return this.put(g, mat); }
  rail(f0, f1, y, mat = M.alloy, w = 2.1) { this.box(f0, f1, y, y + .35, w * .75, mat, .05); for (let f = f0; f < f1 - .4; f += 1) this.box(f, f + .52, y + .3, y + .75, w, mat, .1); return this; }
  done() { for (const [m, gs] of this.bag) this.group.add(new THREE.Mesh(mergeGeometries(gs), m)); return this.group; }
}
const bore = (p, f, y, r) => p.tube(f - .3, f + .03, y, r, M.hole);

const BUILD = {
  pistol() {
    const b = new Part(), s = new Part(), m = new Part();
    b.side([[-1.4, 1.2], [13, 1.2], [13, -.5], [5.2, -.6], [4.6, -1.2], [2.4, -1.4], [-.6, -11], [-5.4, -10.4], [-3, -1], [-4.2, .5]], 2.7, M.poly, .4);
    b.side([[1.6, -2.4], [-.8, -10], [-4.6, -9.6], [-2.6, -2]], 2.95, M.grip, .35);
    b.side([[2.2, -.8], [7.6, -.8], [7.2, -4.3], [5.6, -5], [1.4, -4.4]], 1.1, M.poly, .25, 0, [[[2.6, -1.5], [6.7, -1.5], [6.4, -3.9], [5.4, -4.3], [2, -3.8]]]);
    b.side([[3.8, -1.2], [4.6, -1.2], [4.3, -3.6], [3.7, -3.4]], .6, M.steel, .1); b.box(8, 12.6, -.9, -.4, 2, M.poly, .1); b.pin(1.4, .4, .28, 2.9, M.steel); b.box(-.6, 1.8, .45, .95, 2.95, M.steel, .1);
    s.side([[-3.8, 1.3], [13.3, 1.3], [13.3, 3.6], [12.6, 4.3], [-3.6, 4.3], [-4, 3.6]], 2.55, M.steel, .38);
    for (let i = 0; i < 7; i++) s.side([[-3.2 + i * .55, 1.6], [-2.95 + i * .55, 1.6], [-2.6 + i * .55, 4], [-2.85 + i * .55, 4]], 2.66, M.hole, .02);
    s.box(4, 7.6, 3, 4.36, 1.5, M.worn, .1, .56); s.box(-3.3, -2.3, 4.2, 5.05, 2, M.alloy, .1); s.box(-3.34, -2.2, 4.62, 5.1, .42, M.hole, .02); s.box(11.8, 12.6, 4.2, 5, .36, M.alloy, .06);
    for (const x of [-.6, .6]) s.pin(-3.34, 4.78, .13, .2, M.dot, x); s.pin(11.79, 4.78, .12, .2, M.dot);
    s.tube(12.9, 13.7, 2.9, .72, M.worn); bore(s, 13.7, 2.9, .5);
    m.side([[-.7, -10.6], [-5.6, -10], [-5.9, -11.2], [-.9, -11.9]], 2.8, M.poly, .25);
    return { parts: { base: b, slide: s, mag: m }, muzzle: [14, 2.9], eject: [5, 4], pos: [0, 0, 0] };
  },
  smg() {
    const b = new Part(), s = new Part(), m = new Part();
    b.side([[-7, .4], [15, .4], [15, 5.6], [13.6, 6.6], [-6, 6.6], [-7, 5.4]], 3.5, M.alloy, .45);
    b.side([[1.8, .6], [-.8, -9.6], [-5, -9], [-2.8, .6]], 3, M.grip, .45); b.side([[1.4, .6], [8, .6], [7.8, -3.4], [2.4, -3.2]], 1.2, M.poly, .2, 0, [[[2.4, -.1], [7, -.1], [6.9, -2.7], [2.9, -2.5]]]); b.side([[4, 0], [4.8, 0], [4.4, -2.4], [3.8, -2.2]], .6, M.steel, .1);
    b.side([[8.6, .8], [13.4, .8], [13.4, -2.6], [8.9, -2.6]], 3, M.alloy, .25); b.side([[14.6, 1], [27, 1.5], [27, 5.4], [26, 6.3], [14.6, 6.3]], 3.4, M.poly, .5);
    for (let i = 0; i < 4; i++) b.side([[16 + i * 2.6, 2.6], [17.6 + i * 2.6, 2.6], [18.2 + i * 2.6, 4.6], [16.6 + i * 2.6, 4.6]], 3.5, M.hole, .02);
    b.tube(27, 30.6, 3.9, .95, M.steel); b.tube(30.2, 34, 3.9, 1.35, M.steel); bore(b, 34, 3.9, .6); for (let i = 0; i < 3; i++) b.box(31 + i, 31.5 + i, 3.3, 4.5, 2.8, M.hole, .02);
    b.rail(-5, 25, 6.4); redDot(b, 1.5, 7.1); b.box(24, 25, 7, 8.9, .5, M.alloy, .1); b.box(3, 7.6, 3, 5.3, .3, M.hole, .02, 1.66); for (const f of [-4.5, 11.5]) b.pin(f, 1.8, .35, 3.7, M.worn);
    b.box(-9, -7, 1.6, 5.6, 3.2, M.steel, .3); for (const x of [-1.5, 1.5]) b.tube(-24, -8, 4.8, .45, M.steel, x);
    s.box(3.1, 7.4, 3.3, 5, .3, M.worn, .06, 1.7); s.tube(8, 9.6, 5.2, .5, M.steel, -2.1);
    m.side([[9.2, -1], [12.9, -1], [13.6, -8], [15, -15], [11.2, -15.6], [9.8, -8.4]], 2.2, M.steel, .25);
    return { parts: { base: b, slide: s, mag: m }, muzzle: [34.5, 3.9], eject: [5, 4.3], pos: [.4, -3.8, 0] };
  },
  rifle() {
    const b = new Part(), s = new Part(), m = new Part();
    b.side([[-6.5, 3.2], [-6.5, .8], [-3.4, -.4], [6, -.4], [7, -2.6], [14, -2.6], [14.6, 3.2]], 2.7, M.alloy, .35); b.side([[-7, 3], [15, 3], [15, 6.9], [-6, 7], [-7, 6.2]], 3, M.alloy, .5);
    b.side([[1.2, 0], [-1.6, -10], [-5.6, -9.2], [-3.2, 0]], 2.9, M.grip, .55); b.side([[1, 0], [7, 0], [6.8, -3.5], [2, -3.4]], 1.1, M.alloy, .2, 0, [[[1.9, -.6], [6.2, -.6], [6.1, -2.9], [2.5, -2.8]]]); b.side([[3.4, -.3], [4.1, -.3], [3.9, -2.6], [3.3, -2.5]], .6, M.steel, .1);
    b.side([[15, 2.9], [41, 3.2], [41, 6.7], [15, 6.9]], 3.9, M.tan, .75); for (let i = 0; i < 6; i++) for (const x of [-1.9, 1.9]) b.side([[17 + i * 3.8, 4.4], [19.4 + i * 3.8, 4.4], [19.9 + i * 3.8, 5.4], [17.5 + i * 3.8, 5.4]], .2, M.hole, .02, x);
    b.rail(-5.5, 40.5, 6.9); b.tube(41, 52, 5, .95, M.steel); b.box(43.5, 46.5, 4, 6.4, 1.9, M.steel, .25); b.tube(51.5, 57, 5, 1.2, M.steel); for (let i = 0; i < 3; i++) b.box(53 + i * 1.2, 53.6 + i * 1.2, 4.4, 5.6, 2.5, M.hole, .02); bore(b, 57, 5, .55);
    redDot(b, 2, 7.6); b.box(37.6, 38.8, 7.5, 9.6, .4, M.alloy, .08); for (const x of [-.9, .9]) b.box(37.4, 39, 7.5, 9.9, .28, M.alloy, .08, x);
    b.tube(-25, -6.5, 5, 1.5, M.alloy); b.side([[-27, 6.4], [-11, 6.6], [-11, 3.4], [-18, 2.4], [-27, -4]], 3.2, M.tan, .5); b.box(-8, -6.4, 6.2, 7, 3.6, M.steel, .2); b.box(-8.4, -7.2, 6.1, 6.8, 5.4, M.steel, .25);
    b.box(1.5, 8, 3.8, 5.8, .2, M.hole, .02, 1.46); for (const f of [-4.5, 12]) b.pin(f, 2, .4, 3, M.worn); b.pin(-1.4, 1.4, .5, 3.1, M.steel); b.box(-1.6, .4, 1.2, 1.6, 3.5, M.steel, .1);
    s.box(1.7, 7.8, 4, 5.6, .25, M.worn, .06, 1.5);
    m.side([[8, -1.6], [13.2, -1.6], [13.8, -8], [15.8, -17], [10.2, -18.4], [8.4, -9]], 2.2, M.poly, .3); for (let i = 0; i < 4; i++) m.side([[9.1 + i * .35, -6 - i * 2.8], [13.6 + i * .5, -5.4 - i * 2.8], [13.7 + i * .5, -5.9 - i * 2.8], [9.2 + i * .35, -6.5 - i * 2.8]], 2.4, M.poly, .05);
    return { parts: { base: b, slide: s, mag: m }, muzzle: [57.5, 5], eject: [5, 5], pos: [.4, -4.2, 0] };
  },
  shotgun() {
    const b = new Part(), p = new Part();
    b.side([[-5, 1.4], [-2, -.6], [14, -.6], [16, .4], [16, 5.8], [-1, 6], [-5, 4.4]], 3.4, M.steel, .6);
    b.side([[-3.6, 4.6], [-4, 1], [-9, -4.6], [-13, -4.8], [-30, -8.5], [-30, 2.8], [-13, 2], [-8, 3.6]], 3.5, M.wood, .9); b.side([[-.6, 0], [6, 0], [5.6, -3.5], [.6, -3.6]], 1.2, M.steel, .25, 0, [[[.4, -.7], [5.1, -.7], [4.8, -2.9], [1.1, -3]]]); b.side([[2.2, -.3], [3, -.3], [2.8, -2.7], [2.1, -2.6]], .7, M.worn, .12);
    b.tube(16, 58, 4.4, 1.15, M.steel); b.tube(16, 50, 1.6, 1.3, M.steel); b.tube(50, 51.6, 1.6, 1.5, M.steel, 0, 1.2); b.box(48, 49.4, .4, 5.6, 1.4, M.steel, .2); bore(b, 58, 4.4, .92);
    b.box(12, 57, 5.5, 5.95, .8, M.steel, .08); for (let f = 14; f < 56; f += 3) b.box(f, f + 1.6, 5.4, 5.62, .84, M.hole, .01); b.pin(56.4, 6.3, .28, .5, M.brass); b.box(4, 11, 2.6, 5.2, .3, M.hole, .02, 1.62); b.box(4.2, 10.8, 2.9, 4.9, .25, M.worn, .06, 1.64);
    for (const f of [0, 9]) b.pin(f, .5, .35, 3.6, M.worn); for (let i = 0; i < 4; i++) { b.tube(3 + i * 2.6, 5.2 + i * 2.6, 1.6 - 0, .01, M.hole); }
    p.tube(24, 40, 1.6, 2.15, M.wood, 0, 2.05); for (let i = 0; i < 9; i++) p.tube(25.4 + i * 1.5, 25.9 + i * 1.5, 1.6, 2.2, M.hole); p.tube(23.4, 24, 1.6, 1.9, M.steel); p.tube(40, 40.6, 1.6, 1.8, M.steel);
    return { parts: { base: b, pump: p }, muzzle: [58.5, 4.4], eject: [8, 4], pos: [.4, -2, 0] };
  },
  sniper() {
    const b = new Part(), t = new Part(), m = new Part();
    b.side([[-30, 3.4], [-30, -7.5], [-14, -4], [-8, -9], [-3.6, -9], [-1, -1.4], [30, -.6], [34, 1], [34, 3.4], [-4, 3.4], [-10, 1.8], [-15, 3.8]], 4, M.tan, .9); b.side([[-1.6, -2], [-4.4, -8.4], [-7.6, -8.4], [-5, -2]], 4.1, M.grip, .5);
    b.side([[-.6, -1.2], [6, -1], [5.6, -4.3], [.4, -4.4]], 1.2, M.steel, .25, 0, [[[.4, -1.9], [5.1, -1.7], [4.8, -3.7], [1, -3.8]]]); b.side([[2.2, -1.4], [3, -1.4], [2.8, -3.6], [2.1, -3.5]], .7, M.worn, .1);
    b.tube(-3, 20, 4.2, 1.75, M.steel); b.tube(20, 26, 4.2, 1.6, M.steel, 0, 1.25); b.tube(26, 68, 4.2, 1.2, M.steel, 0, .95); b.box(67, 73, 3, 5.4, 2.6, M.steel, .5); for (let i = 0; i < 3; i++) b.box(68.2 + i * 1.5, 69 + i * 1.5, 3.4, 5, 2.75, M.hole, .02); bore(b, 73, 4.2, .6);
    b.rail(-2.5, 19, 5.7); for (const f of [1.5, 13.5]) { b.box(f, f + 2, 6.2, 9.2, 2.4, M.alloy, .2); b.tube(f, f + 2, 10.2, 1.95, M.alloy); }
    b.tube(-3, 20, 10.2, 1.5, M.alloy); b.tube(-8, -3, 10.2, 2.15, M.alloy, 0, 1.9); b.tube(-8.2, -7.6, 10.2, 2.25, M.poly); b.tube(-8.3, -8.1, 10.2, 1.75, M.glass); b.tube(18, 23, 10.2, 1.5, M.alloy, 0, 2.7); b.tube(23, 30, 10.2, 2.75, M.alloy); b.tube(30, 30.1, 10.2, 2.4, M.glass);
    const k = new THREE.CylinderGeometry(1.1, 1.1, 2, 24); k.translate(0, 12.4, -8.6); b.put(k, M.poly); b.pin(8.6, 10.2, 1.05, 2.2, M.poly, 2.2);
    t.tube(-5.6, 2, 4.2, 1.1, M.worn); t.tube(-6.6, -5.4, 4.2, 1.35, M.steel); const h = new THREE.CylinderGeometry(.42, .42, 5, 14); h.rotateZ(1.15); h.translate(3, 3, 2.2); t.put(h, M.worn); const n = new THREE.SphereGeometry(1, 20, 14); n.translate(5.4, 1.9, 2.2); t.put(n, M.steel);
    m.side([[8, -1], [15.6, -.9], [15.6, -5.4], [8, -5.8]], 2.5, M.steel, .25);
    return { parts: { base: b, bolt: t, mag: m }, muzzle: [73.5, 4.2], eject: [5, 4.5], pos: [1.2, -8.2, -5] };
  }
};
function redDot(b, f, y) { // small open reflex sight
  b.box(f, f + 5, y - .1, y + .9, 2.5, M.alloy, .2); for (const x of [-1.35, 1.35]) b.side([[f + 2.4, y + .7], [f + 4.8, y + .7], [f + 4.4, y + 4], [f + 3.2, y + 4]], .32, M.alloy, .1, x); b.box(f + 3.1, f + 4.4, y + 3.8, y + 4.2, 3, M.alloy, .12); b.pin(f + 1.2, y + 1, .45, 2.7, M.steel); b.pin(f + 3.9, y + 2.4, .1, .12, new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
}

/* muzzle flash, smoke and spent cases */
const glow = (stops, spikes) => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128); stops.forEach(([a, s]) => r.addColorStop(a, s)); g.fillStyle = r; if (spikes) for (let k = 0; k < 9; k++) { g.globalAlpha = .28; g.beginPath(); for (let i = 0; i < 22; i++) { const a = (i + Math.random() * .9) / 22 * Math.PI * 2, q = i % 2 ? 26 + Math.random() * 20 : 40 + Math.random() ** 2 * 88; g.lineTo(128 + Math.cos(a) * q, 128 + Math.sin(a) * q); } g.fill(); } else g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); };
const sprite = (map, blend) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: blend, toneMapped: false })); s.visible = false; scene.add(s); return s; };
const hot = [[0, 'rgba(255,255,240,1)'], [.25, 'rgba(255,214,120,.95)'], [.6, 'rgba(255,130,30,.5)'], [1, 'rgba(255,80,0,0)']];
const star = sprite(glow(hot, true), THREE.AdditiveBlending), core = sprite(glow(hot), THREE.AdditiveBlending);
const puffTex = glow([[0, 'rgba(205,205,205,.5)'], [.5, 'rgba(190,190,190,.2)'], [1, 'rgba(180,180,180,0)']]), puffs = Array.from({ length: 7 }, () => ({ s: sprite(puffTex, THREE.NormalBlending), t: 9 }));
const cases = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.45, .45, 2.2, 12), M.brass); m.visible = false; scene.add(m); return { m, v: new THREE.Vector3(), t: 9 }; });
let pi = 0, ci = 0;

/* weapons in use */
const cache = {}, holder = new THREE.Group(); scene.add(holder);
const tick = () => performance.now();
let cur = null, curId = '', want = '', swapAt = -9e3, shotAt = -9e3, ejectAt = 0, loadAt = -9e3, loadMs = 1, back = 0, vback = 0, rise = 0, vrise = 0, roll = 0;
function get(id) {
  if (cache[id]) return cache[id]; const d = BUILD[id](), root = new THREE.Group(), parts = {};
  for (const [k, p] of Object.entries(d.parts)) { parts[k] = p.done(); root.add(parts[k]); }
  root.position.set(...d.pos); const muzzle = new THREE.Object3D(); muzzle.position.set(0, d.muzzle[1], -d.muzzle[0]); const eject = new THREE.Object3D(); eject.position.set(1.8, d.eject[1], -d.eject[0]); root.add(muzzle, eject);
  cache[id] = { root, parts, muzzle, eject };
  if (MODELS[id]) import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(MODELS[id].file)).then(g => { // swap in a custom model when it arrives
    for (const p of Object.values(parts)) root.remove(p); g.scene.scale.setScalar(MODELS[id].scale || 1); root.add(g.scene); for (const k of ['slide', 'pump', 'bolt', 'mag']) { const o = g.scene.getObjectByName(k); parts[k] = o || new THREE.Group(); if (o) o.userData.home = o.position.clone(); } const e = g.scene.getObjectByName('muzzle'); if (e) cache[id].muzzle = e;
  }).catch(e => console.warn('Custom model failed, keeping the built-in one', e));
  return cache[id];
}
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), hump = (t, a, b, c, d) => ease((t - a) / (b - a)) - ease((t - c) / (d - c));
const move = (p, x, y, z) => { if (!p) return; const h = p.userData.home; p.position.set((h?.x || 0) + x, (h?.y || 0) + y, (h?.z || 0) + z); };
const KICK = { pistol: [16, 1.7], smg: [9, .5], rifle: [13, .6], shotgun: [38, 2.7], sniper: [42, 2.4] }, CASE = { pistol: 40, smg: 15, rifle: 20, shotgun: 440, sniper: 700 };
const v1 = new THREE.Vector3();

function shot(id) {
  if (!cur || id !== curId) return; const [b, r] = KICK[id]; vback += b * 5; vrise += r * (.85 + Math.random() * .3); roll = (Math.random() - .5) * r * .035; shotAt = tick(); ejectAt = shotAt + CASE[id];
  star.material.rotation = core.material.rotation = Math.random() * 7; const p = puffs[pi++ % puffs.length]; cur.muzzle.getWorldPosition(p.s.position); p.t = 0;
}
function reload(ms) { loadAt = tick(); loadMs = ms; }
function cancel() { loadAt = -9e3; }

// Average colour of the camera picture, so the weapon gets dark in a dark room and warm at sunset
const lc = document.createElement('canvas'); lc.width = lc.height = 4; const lg = lc.getContext('2d', { willReadFrequently: true }), light = new THREE.Color(.5, .5, .5), aim = new THREE.Color(); let lightAt = 0;
function matchLight(video, now) {
  if (now - lightAt > 400 && video.videoWidth) { lightAt = now; lg.drawImage(video, 0, 0, 4, 4); const d = lg.getImageData(0, 0, 4, 4).data; let r = 0, g = 0, b = 0; for (let i = 0; i < 64; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } aim.setRGB(r / 4080, g / 4080, b / 4080); }
  light.lerp(aim, .06); const l = Math.max(.02, (light.r + light.g + light.b) / 3); sun.color.setRGB(light.r / l, light.g / l, light.b / l).lerp(new THREE.Color(1, 1, 1), .5); sun.intensity = .35 + l * 5; scene.environmentIntensity = .25 + l * 1.5;
}

let last = 0, W = 0, H = 0, slow = 0, ratio = Math.min(devicePixelRatio || 1, 2);
function frame({ id, show, video }) {
  const now = tick(), raw = now - last, dt = Math.min(.05, raw / 1000); last = now;
  canvas.style.visibility = show ? 'visible' : 'hidden'; if (!show) return;
  if (raw < 400) { slow = slow * .97 + raw * .03; if (slow > 42 && ratio > 1) { ratio = 1; W = 0; slow = 0; } } // struggling phone: draw the weapon at lower resolution
  if (innerWidth !== W || innerHeight !== H) { W = innerWidth; H = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); }
  if (id !== want) { want = id; swapAt = cur ? now : now - 170; }
  if (curId !== want && now - swapAt >= 170) { if (cur) holder.remove(cur.root); cur = get(want); curId = want; holder.add(cur.root); back = vback = rise = vrise = 0; }
  if (!cur) return;
  matchLight(video, now);
  // recoil is a pair of damped springs: one pushes back, one tips the barrel up
  for (let i = 0; i < 4; i++) { const h = dt / 4; vback += (-back * 420 - vback * 30) * h; back += vback * h; vrise += (-rise * 210 - vrise * 21) * h; rise += vrise * h; } roll *= Math.exp(-dt * 9);
  const t = now - shotAt, q = cur.parts, wide = W > H, long = curId === 'rifle' || curId === 'sniper' || curId === 'shotgun';
  const L = (now - loadAt) / loadMs, loading = L < 1, dip = loading ? hump(L, 0, .16, .84, 1) : 0, sw = 1 - ease((now - swapAt - 170) / 230), lower = now - swapAt < 170 ? ease((now - swapAt) / 170) : sw;
  const s = now / 1000, z = -(curId === 'pistol' ? 40 : 34), half = Math.tan(camera.fov * Math.PI / 360) * -z;
  holder.position.set(half * camera.aspect * (wide ? .3 : .5) + Math.sin(s * 1.1) * .16, -half * (wide ? .62 : curId === 'pistol' ? .5 : .56) + Math.sin(s * 2.2) * .1 - lower * 26 - dip * 3.5, z + Math.min(9, Math.max(-1, back)));
  const far = 260; holder.rotation.set(Math.atan2(-holder.position.y - 4, far) + .045 + rise * .16 - lower * .6 + dip * (long ? .22 : .32), Math.atan2(holder.position.x, far) + (wide ? .05 : .035) + dip * .28, roll + dip * -.42, 'YXZ');
  if (curId === 'pistol') move(q.slide, 0, 0, 4.2 * Math.max(0, 1 - Math.abs(t - 35) / 45)); else if (q.slide) move(q.slide, 0, 0, 4 * Math.max(0, 1 - Math.abs(t - 25) / 30));
  if (q.pump) move(q.pump, 0, 0, 8.5 * (loading ? hump(L, .88, .92, .94, .99) : hump(t, 350, 470, 580, 700)));
  if (q.bolt) { const up = loading ? hump(L, .72, .77, .92, .97) : hump(t, 470, 560, 880, 960), pull = loading ? hump(L, .77, .82, .86, .92) : hump(t, 560, 680, 770, 880), a = up * .95; q.bolt.rotation.z = a; move(q.bolt, Math.sin(a) * 4.2, 4.2 - Math.cos(a) * 4.2, pull * 8.5); }
  if (q.mag) { const out = loading ? hump(L, .12, .34, .42, .6) : 0; move(q.mag, 0, -out * 30, 0); q.mag.visible = out < .97; }
  if (curId === 'sniper' && !loading && t < 1100) holder.rotation.z -= hump(t, 440, 560, 860, 1000) * .16;
  scene.updateMatrixWorld();
  const life = curId === 'shotgun' || curId === 'sniper' ? 75 : 48, on = t < life; star.visible = core.visible = on;
  if (on) { cur.muzzle.getWorldPosition(v1); star.position.copy(v1); core.position.copy(v1); const k = (curId === 'shotgun' ? 25 : curId === 'sniper' ? 27 : curId === 'rifle' ? 17 : 12) * (.75 + .5 * Math.sin(t / life * Math.PI)); star.scale.setScalar(k); core.scale.setScalar(k * .8); flashLight.position.copy(v1).add(new THREE.Vector3(0, 4, 6)); }
  flashLight.intensity = on ? 900 : 0;
  if (ejectAt && now >= ejectAt) { ejectAt = 0; const c = cases[ci++ % cases.length], big = curId === 'shotgun' ? 1.7 : curId === 'sniper' ? 1.5 : curId === 'rifle' ? 1.15 : .8; c.m.material = curId === 'shotgun' ? M.shell : M.brass; c.m.scale.set(big, big * 1.2, big); cur.eject.getWorldPosition(c.m.position); c.v.set(55 + Math.random() * 25, 48 + Math.random() * 25, 12 + Math.random() * 10); c.t = 0; c.m.rotation.set(1.5, 0, Math.random()); }
  for (const c of cases) { c.t += dt; c.m.visible = c.t < .8; if (c.m.visible) { c.v.y -= 240 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += 14 * dt; c.m.rotation.z += 19 * dt; } }
  for (const p of puffs) { p.t += dt; const a = p.t / .7; p.s.visible = a < 1; if (a < 1) { p.s.position.y += dt * 7; p.s.scale.setScalar(7 + a * 17); p.s.material.opacity = (1 - a) * .4; } }
  renderer.render(scene, camera);
}
function muzzle() { if (!cur) return null; cur.muzzle.getWorldPosition(v1).project(camera); return { x: (v1.x + 1) / 2 * W, y: (1 - v1.y) / 2 * H }; }
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); window.Weapon3D = null; canvas.style.visibility = 'hidden'; }); // game falls back to the flat drawing
for (const id of Object.keys(BUILD)) get(id);
window.Weapon3D = { frame, shot, reload, cancel, muzzle };
