// Weapon handling. Change numbers here to rebalance the game.
// dmg per hit (health is 100), gap = ms between shots, auto = hold to fire, spread/kick in degrees,
// near/far = metres where damage starts dropping and where it reaches `min`.
const WEAPONS = {
  pistol:  { name: 'Pistol',        note: 'Quick reload, tap to fire',        dmg: 20, head: 1.5, pellets: 1, gap: 170,  auto: false, mag: 15, load: 1500, spread: .5, kick: .7, near: 8,  far: 22, min: .5,  art: [9, 26] },
  smg:     { name: 'SMG',           note: 'Fastest, best up close',           dmg: 10, head: 1.4, pellets: 1, gap: 75,   auto: true,  mag: 30, load: 2000, spread: 1,  kick: .35, near: 7,  far: 20, min: .4,  art: [9, 32] },
  rifle:   { name: 'Assault rifle', note: 'Full auto, steady at any range',   dmg: 14, head: 1.5, pellets: 1, gap: 95,   auto: true,  mag: 30, load: 2400, spread: .5, kick: .4, near: 20, far: 45, min: .7,  art: [8, 36] },
  shotgun: { name: 'Pump shotgun',  note: 'Huge up close, weak far away',     dmg: 10, head: 1.2, pellets: 9, gap: 900,  auto: false, mag: 6,  load: 2900, spread: 3.2, kick: 2, near: 4,  far: 13, min: .2,  art: [13, 36] },
  sniper:  { name: 'Bolt sniper',   note: '3x scope, slow, hits hardest',     dmg: 75, head: 2,   pellets: 1, gap: 1500, auto: false, mag: 5,  load: 3200, spread: 2.6, scoped: .06, kick: 2.5, zoom: 3, near: 99, far: 100, min: 1, art: [7, 40] }
};
function weaponDamage(w, hits, head, metres) {
  const f = metres <= w.near ? 1 : metres >= w.far ? w.min : 1 - (1 - w.min) * (metres - w.near) / (w.far - w.near);
  return Math.max(1, Math.round(w.dmg * hits * (head ? w.head : 1) * f));
}
