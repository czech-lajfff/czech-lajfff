// Národní muzeum v nízké až vysoké úrovni. Půdorys, výšky a osy jsou v nationalMuseumPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { outline, quads, skirt } from './nationalTheatre';
import {
  ATTIC, BASINS, CORNER, CORNERS, DOME, DOME_AT, EAVES, PIANO, PLAN, RAMP, ROOF, SIDES, TOWER, TOWER_BAYS, URNS, WIN, Y, box, frame, outset, rampFloor, type Side, type Win, type XZ,
} from './nationalMuseumPlan';

const stone = '#cfbe9a', trim = '#dccdab', rustic = '#c3b18e', shaft = '#c4aa86', glass = '#474a4e', dark = '#4a3d33', relief = '#b9a583', band = '#8f8570';
const slate = '#474b51', gold = '#d9ae4c', pane = '#93b8ac', court = '#6f93a8', green = '#5c8a78', granite = '#a88f7a', statue = '#b3a184', plum = '#6d4540';
const flatten = (p: XZ[]): number[] => p.flat();
const square = (h: number, [x, z]: XZ = DOME_AT): XZ[] => box(x - h, z - h, x + h, z + h);

/** okno pro střední úroveň: oblouk nahrazuje zkosený vrchol (obdélník a lichoběžník) */
const simple = (w: Win): THREE.BufferGeometry => {
  const a = w.w / 2, y = w.h - a * 0.75, b = a * 0.62, g = new THREE.BufferGeometry();
  if (!w.top) return outline(w, 0, 1);
  if (w.y < Y.floor && w.y > Y.deck) return new THREE.PlaneGeometry(w.w, w.h - 0.2).translate(0, w.h / 2 - 0.1, 0);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-a, 0, 0, a, 0, 0, a, y, 0, -a, 0, 0, a, y, 0, -a, y, 0, -a, y, 0, a, y, 0, b, w.h, 0, -a, y, 0, b, w.h, 0, -b, w.h, 0], 3)); g.computeVertexNormals();
  return g;
};

/** svislý plášť obrysu bez vodorovných ploch (ty kryje římsa nebo střecha) */
const shell = (k: TowerKit, p: XZ[], y0: number, y1: number, colour: string): THREE.Mesh => skirt(k, p, y0, p, y1, colour);
/** žebro nebo prut na plášti báně kolem svislé osy (cx, cz): střecha o dvou plochách, tenký prut jen plochý pás */
function rib(k: TowerKit, p: THREE.Vector3, q: THREE.Vector3, [cx, cz]: XZ, w: number): void {
  const mid = p.clone().add(q).multiplyScalar(0.5), dir = q.clone().sub(p).normalize(), out = new THREE.Vector3(mid.x - cx, 0, mid.z - cz).normalize();
  out.addScaledVector(dir, -out.dot(dir));
  if (out.lengthSq() < 0.05) out.set(0, 1, 0);
  out.normalize();
  const s = dir.clone().cross(out).multiplyScalar(w / 2), thin = w < 0.2, lift = out.clone().multiplyScalar(thin ? 0.09 : w / 2), P = (a: THREE.Vector3, e: number, l: number) => a.clone().addScaledVector(s, e).addScaledVector(lift, l).toArray();
  quads(k, thin ? [[...P(p, 1, 1), ...P(q, 1, 1), ...P(q, -1, 1), ...P(p, -1, 1)]] : [[...P(p, 1, 0), ...P(q, 1, 0), ...P(q, 0, 1), ...P(p, 0, 1)], [...P(p, 0, 1), ...P(q, 0, 1), ...P(q, -1, 0), ...P(p, -1, 0)]], gold);
}

/** okna, výklenky a sloupy jedné stěny */
function openings(k: TowerKit, s: Side): void {
  const { u, v, yaw, len } = frame(s.a, s.b);
  const put = (m: THREE.Mesh, t: number, y: number, out: number) => { m.rotation.y = yaw; m.position.set(s.a[0] + t * u + out * v, y, s.a[1] + t * v - out * u); };
  if (k.lod > 1) {
    // z dálky splynou řady oken v tmavší pásy
    if (s.bays.length < 4 && s.part !== 'portico') return;
    for (const kind of ['ground', 'piano', 'upper'] as const) if (s.part !== 'portico' || kind === 'piano') put(k.add(new THREE.PlaneGeometry(len * 0.86, WIN[kind].h * 0.8), band), len / 2, WIN[kind].y + WIN[kind].h / 2, 0.1);
    return;
  }
  for (const [t, kinds] of s.bays) for (const kind of kinds) {
    const w: Win = WIN[kind], back = w.y > Y.floor ? s.recess : 0, solid = kind === 'niche' || kind === 'relief' || kind === 'medal';
    if (k.lod && (solid || kind === 'cellar')) continue;
    if (!k.lod && kind !== 'cellar' && !solid) put(k.add(outline(w, 0.24, 3), trim), t, w.y, (kind === 'door' ? 0.17 : 0.05) - back);
    put(k.add(k.lod ? simple(w) : outline(w, 0, 4), solid ? relief : kind === 'door' || kind === 'side' ? dark : glass), t, w.y, (kind === 'door' ? 0.2 : 0.09) + (k.lod ? 0.2 : 0) - back);
    if (k.lod) continue;
    if (kind === 'niche') { put(k.prism(0, 0, 0.34, 5, 0, 2.2, statue, 0.24), t, w.y, 0.25); continue; }
    if (solid) continue;
    // příčle: svislá a vodorovná v jedné rovině před sklem
    if (kind === 'upper' || kind === 'piano') { put(k.add(new THREE.PlaneGeometry(0.1, w.h), rustic), t, w.y + w.h / 2, 0.12 - back); put(k.add(new THREE.PlaneGeometry(w.w, 0.1), rustic), t, w.y + w.h * 0.64, 0.12 - back); }
    if (w.hood) put(k.add(new THREE.PlaneGeometry(w.w + 0.8, 0.35), trim), t, w.y + w.h + 0.5, 0.25);
  }
  const r = 0.44, front = s.part === 'portico' ? -0.45 : -0.5;
  for (const t of s.columns) {
    put(k.add(new THREE.CylinderGeometry(r * 0.88, r, Y.neck - Y.base, k.lod ? 3 : 8, 1, true), shaft), t, (Y.base + Y.neck) / 2, front);
    if (k.lod) continue;
    put(k.box(0, 0, 1.05, 1.05, 0, Y.base - Y.floor, trim), t, Y.floor, front);
    put(k.add(new THREE.CylinderGeometry(r * 1.5, r * 0.9, Y.order - Y.neck, 4, 1, true).rotateY(Math.PI / 4), trim), t, (Y.neck + Y.order) / 2, front);
  }
  // zábradlí pavlače mezi podstavci
  if (s.columns.length) put(k.add(new THREE.PlaneGeometry(len, 1), trim), len / 2, Y.floor + 0.5, -0.3);
  if (!k.lod) for (const t of s.pilasters) put(k.add(new THREE.PlaneGeometry(0.85, Y.order - Y.floor), trim), t, (Y.floor + Y.order) / 2, 0.06);
}

function figure(k: TowerKit, x: number, z: number, y: number, h: number): void {
  k.prism(x, z, h * 0.17, 5, y, y + h * 0.84, statue, h * 0.13);
  k.prism(x, z, h * 0.085, 4, y + h * 0.82, y + h, statue, h * 0.07);
}

/** osmiboká nárožní báň na tamburu s festony, zlacená žebra a špice s makovicí */
function corner(k: TowerKit, x: number, z: number): void {
  const c = Math.cos(Math.PI / 8), rings: [number, number][] = k.lod > 1 ? [CORNER[0], CORNER[2], CORNER[4]] : k.lod ? [CORNER[0], CORNER[2], CORNER[3], CORNER[4]] : CORNER, at = (r: number, y: number, i: number) => new THREE.Vector3(x + r / c * Math.cos((i + 0.5) * Math.PI / 4), y, z + r / c * Math.sin((i + 0.5) * Math.PI / 4));
  k.lathe([[4.45 / c, Y.cornice], [4.45 / c, Y.drum - 0.4]], 8, stone, 0, x, z);
  if (k.lod) k.lathe([[4.45 / c, Y.drum - 0.4], [CORNER[0][0] / c + 0.1, Y.drum]], 8, green, 0, x, z); else k.prism(x, z, CORNER[0][0] / c + 0.1, 8, Y.drum - 0.4, Y.drum, green);
  k.lathe(rings.map(([r, y]) => [r / c, y]), 8, slate, 0.3, x, z);
  if (!k.lod) {
    k.prism(x, z, 4.7 / c, 8, Y.cornice, Y.drumBand, trim);
    for (let i = 0; i < 8; i++) for (let j = 1; j < rings.length; j++) rib(k, at(rings[j - 1][0], rings[j - 1][1], i), at(rings[j][0], rings[j][1], i), [x, z], 0.4);
    for (let i = 0; i < 8; i++) { const m = k.add(new THREE.PlaneGeometry(2.5, 0.75), relief); m.rotation.y = i * Math.PI / 4; m.position.set(x + Math.sin(i * Math.PI / 4) * 4.5, 32.7, z + Math.cos(i * Math.PI / 4) * 4.5); }
    k.prism(x, z, 0.95, 8, 39.6, 41, gold, 0.3);
    k.prism(x, z, 0.62, 6, 42.3, 43.4, gold, 0.25); k.spire(x, z, 0.62, 6, 41.7, 42.35, gold);
  }
  k.spire(x, z, k.lod > 1 ? 0.7 : 0.3, 4, k.lod ? 39.6 : 41, Y.spike, gold);
}

/** hranolový tambur s trojicemi oken, klášterní báň se zlatými žebry, lucerna */
function tower(k: TowerKit): void {
  const [cx, cz] = DOME_AT;
  k.poly(flatten(ATTIC), Y.cornice, Y.attic, stone);
  k.poly(flatten(outset(ATTIC, 0.5)), Y.attic - 0.5, Y.attic, trim);
  k.poly(flatten(TOWER), Y.attic, Y.towerCornice, stone);
  k.poly(flatten(outset(TOWER, 0.7)), Y.towerCornice - 0.9, Y.towerCornice, trim);
  if (k.lod < 2) k.poly(flatten(outset(TOWER, 0.2)), Y.towerSill - 0.5, Y.towerSill, trim);
  for (let i = 0; i < 4; i++) {
    const a = TOWER[i], b = TOWER[(i + 1) % 4], { u, v, yaw, len } = frame(a, b), c = len / 2;
    const put = (m: THREE.Mesh, t: number, y: number, out: number) => { m.rotation.y = yaw; m.position.set(a[0] + t * u + out * v, y, a[1] + t * v - out * u); };
    if (k.lod > 1) { put(k.add(new THREE.PlaneGeometry(11.5, 3.6), band), c, 40.6, 0.08); continue; }
    for (const x of TOWER_BAYS) {
      if (!k.lod) put(k.add(outline(WIN.tower, 0.26, 4), trim), c + x, WIN.tower.y, 0.05);
      put(k.add(outline(WIN.tower, 0, k.lod ? 2 : 5), glass), c + x, WIN.tower.y, k.lod ? 0.29 : 0.09);
    }
    if (k.lod) continue;
    for (const x of [-2.12, 2.12]) put(k.add(new THREE.CylinderGeometry(0.34, 0.38, Y.towerOrder - Y.towerSill, 6, 1, true), trim), c + x, (Y.towerOrder + Y.towerSill) / 2, 0.25);
    put(k.add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-2.9, 0), new THREE.Vector2(2.9, 0), new THREE.Vector2(0, 1.5)]), { depth: 0.6, bevelEnabled: false }), trim), c, Y.towerCornice, 0.3);
  }
  const rail = outset(TOWER, 0.25);
  k.parapet(flatten(rail), Y.towerCornice, Y.towerRail, 0.4, trim);
  for (const [x, z] of rail) {
    if (!k.lod) k.box(x, z, 1.1, 1.1, Y.towerCornice, Y.towerRail + 0.3, trim);
    if (!k.lod) k.prism(x, z, 0.5, 4, 47.7, 48.7, gold, 0.38);
    k.spire(x, z, 0.4, 4, k.lod ? Y.towerCornice : 48.7, 52.5, k.lod ? gold : trim);
  }
  const rings = k.lod > 1 ? [DOME[0], DOME[2], DOME[3], DOME[5]] : DOME, p = (h: number, y: number, i: number) => { const q = square(h)[i % 4]; return new THREE.Vector3(q[0], y, q[1]); };
  for (let j = 1; j < rings.length; j++) {
    const [h0, y0] = rings[j - 1], [h1, y1] = rings[j];
    skirt(k, square(h0), y0, square(h1), y1, pane);
    if (k.lod < 2) for (let i = 0; i < 4; i++) rib(k, p(h0, y0, i), p(h1, y1, i), DOME_AT, k.lod ? 0.8 : 0.6);
    if (k.lod) continue;
    // zlacené pruty mezi skly: čtyři svislé a jeden vodorovný pás na každé stěně
    for (let i = 0; i < 4; i++) {
      for (const t of [0.17, 0.39, 0.61, 0.83]) rib(k, p(h0, y0, i).lerp(p(h0, y0, i + 1), t), p(h1, y1, i).lerp(p(h1, y1, i + 1), t), DOME_AT, 0.16);
      if (j === 1 || j === 3) rib(k, p(h1, y1, i), p(h1, y1, i + 1), DOME_AT, j === 1 ? 0.4 : 0.6);
    }
  }
  if (k.lod < 2) k.poly(flatten(square(2.75)), Y.lanternFoot - 0.2, Y.lanternFoot + 0.7, green);
  k.poly(flatten(square(k.lod ? 2.1 : 1.9)), Y.lanternFoot, Y.lantern, green);
  k.poly(flatten(square(k.lod ? 1.7 : 1.35)), Y.lantern, Y.lanternTop, k.lod > 1 ? gold : green);
  if (k.lod < 2) k.poly(flatten(square(2)), Y.lanternTop - 0.6, Y.lanternTop, gold);
  if (!k.lod) for (const [x, z] of square(1.55)) k.prism(x, z, 0.28, 6, Y.lantern, Y.lanternTop - 0.6, gold);
  if (!k.lod) for (let i = 0; i < 4; i++) { const m = k.add(outline({ w: 1.3, y: 0, h: 3, top: 'round' }, 0, 4), glass), a = i * Math.PI / 2; m.rotation.y = a; m.position.set(cx + Math.sin(a) * 1.4, Y.lantern + 0.4, cz + Math.cos(a) * 1.4); }
  k.lathe([[1.75, Y.lanternTop], [1.45, 63.9], [0.75, 64.7], [0.2, 65]], k.lod ? 4 : 8, green, 0.3, cx, cz);
  if (!k.lod) k.prism(cx, cz, 0.42, 6, 65, 65.9, gold);
  k.spire(cx, cz, 0.28, 4, 64.8, Y.top, gold);
}

/** průčelí portiku: nápis, tympanon, znak; po stranách reliéfy a sousoší géniů nad atikou */
function front(k: TowerKit): void {
  const z = 41.35, w = 8.7;
  const gable = new THREE.Shape([new THREE.Vector2(-w, 0), new THREE.Vector2(w, 0), new THREE.Vector2(0, Y.apex - Y.cornice)]);
  k.add(new THREE.ExtrudeGeometry(gable, { depth: 6, bevelEnabled: false }).translate(0, Y.cornice, z + EDGE - 6), trim);
  if (k.lod > 1) { for (const e of [-1, 1]) k.spire(e * 9.9, 37.6, 1.9, 4, Y.attic, 41, statue); return; }
  k.add(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-w + 1.9, 0.35), new THREE.Vector2(w - 1.9, 0.35), new THREE.Vector2(0, 2.55)])).translate(0, Y.cornice, z + EDGE + 0.02), relief);
  if (!k.lod) {
    k.add(new THREE.PlaneGeometry(12.4, 0.75).translate(0, (Y.order + Y.frieze) / 2, z + 0.04), gold).scale.set(1, 0.18, 1);
    k.box(0, 41.3, 1.1, 1, Y.apex - 0.3, 32.6, trim); k.prism(0, 41.3, 0.75, 6, 32.6, 34.6, gold, 0.5); k.box(0, 41.3, 2.6, 0.2, 33.6, 34.9, gold);
  }
  for (const e of [-1, 1]) {
    if (!k.lod) k.add(new THREE.PlaneGeometry(4, 2).translate(e * 9.2, 30.6, 39.76), relief);
    k.box(e * 9.9, 37.6, 3.7, 3.9, Y.attic, 33.3, trim);
    if (k.lod) { k.spire(e * 9.9, 37.6, 1.9, 4, 33.3, 41, statue); continue; }
    figure(k, e * 9.9, 37.4, 34.2, 5.6);
    for (const d of [-1, 1]) { figure(k, e * 9.9 + d * 1.25, 38.3, 33.3, 3); quads(k, [[e * 9.9, 37.4, 37.2, e * 9.9 + d * 0.9, 38, 36.9, e * 9.9 + d * 1.7, 41, 36.6, e * 9.9 + d * 0.3, 39, 37.1].map((q) => q), [e * 9.9, 37.4, 37.2, e * 9.9 + d * 0.3, 39, 37.1, e * 9.9 + d * 1.7, 41, 36.6, e * 9.9 + d * 0.9, 38, 36.9]], statue); }
  }
}
const EDGE = 0.85;

/** rampa: plošina před portikem, nájezdy podél křídel, dvojramenné schodiště a kašna */
function ramp(k: TowerKit): void {
  // terén u pat nájezdů se čte jednou: pochozí plocha pak sama vstupuje do výšky země
  const r = RAMP, feet = [-1, 1].map((e) => Math.min(1.5, Math.max(-0.6, k.ground(e * r.end, 42))) + 0.05), foot = (e: number) => feet[e > 0 ? 1 : 0], low = -k.under;
  k.floorAt = (x, z) => rampFloor(x, z, foot(x));
  const plate: XZ[] = [[-r.x, 34.4], [r.x, 34.4], [r.x, r.z], [r.notch, r.z], [r.notch, r.notchZ], [-r.notch, r.notchZ], [-r.notch, r.z], [-r.x, r.z]];
  k.poly(flatten(plate), low, Y.deck, granite);
  const wall = (a: XZ, b: XZ, ya: number, yb: number, h = 1.05) => {
    // zábradlí jako svislý pás s horní plochou, výška sleduje sklon
    const f = frame(a, b), t = 0.18, P = (q: XZ, o: number, y: number) => [q[0] + f.v * o, y, q[1] - f.u * o];
    if (k.lod < 2) quads(k, [[...P(b, t, yb), ...P(a, t, ya), ...P(a, t, ya + h), ...P(b, t, yb + h)], [...P(a, -t, ya), ...P(b, -t, yb), ...P(b, -t, yb + h), ...P(a, -t, ya + h)], [...P(b, t, yb + h), ...P(a, t, ya + h), ...P(a, -t, ya + h), ...P(b, -t, yb + h)]], trim);
    k.wall(flatten([a, b]), Math.max(ya, yb) + h);
  };
  for (const e of [-1, 1]) {
    const y0 = foot(e), X = r.x * e, E = r.end * e, S = r.stairX * e, L = r.landX * e, N = r.notch * e, flip = (q: number[]): number[] => (e > 0 ? q : [...q.slice(9, 12), ...q.slice(6, 9), ...q.slice(3, 6), ...q.slice(0, 3)]);
    // nájezd: šikmá deska a opěrná zeď k náměstí
    quads(k, [flip([X, Y.deck, 34.4, X, Y.deck, r.wall, E, y0, r.wall, E, y0, 34.4]), flip([X, low, r.wall, E, low, r.wall, E, y0, r.wall, X, Y.deck, r.wall])], granite);
    const rail = (a: XZ, b: XZ, ya: number, yb: number) => (e > 0 ? wall(a, b, ya, yb) : wall(b, a, yb, ya));
    rail([E, r.wall - 0.2], [X, r.wall - 0.2], y0, Y.deck);
    rail([X - 0.2 * e, r.wall], [X - 0.2 * e, r.z], Y.deck, Y.deck);
    rail([X, r.z - 0.2], [N, r.z - 0.2], Y.deck, Y.deck);
    // schodiště: podesta kolem sochy a rameno podél plošiny
    if (k.lod === 1) quads(k, [flip([L, Y.landing, r.z, L, Y.landing, r.stairZ, S, 0, r.stairZ, S, 0, r.z]), flip([L, low, r.stairZ, S, low, r.stairZ, S, 0, r.stairZ, L, Y.landing, r.stairZ])], granite);
    const steps = k.lod ? 0 : 18, run = (r.stairX - r.landX) / steps;
    for (let i = 0; i < steps; i++) { const x = e * (r.landX + (i + 0.5) * run), y = Y.landing * (1 - (i + 0.5) / steps); k.box(x, (r.z + r.stairZ) / 2, run, r.stairZ - r.z, low, y, granite); }
    rail([S, r.stairZ - 0.15], [L, r.stairZ - 0.15], 0, Y.landing);
    k.wall(flatten(box(L - 0.85, r.landZ - 1.55, L + 0.85, r.landZ + 0.35)), Y.landing + 1.3); // sokl sochy uzavírá roh podesty
    if (!k.lod) { k.box(L, r.landZ - 0.6, 1.7, 1.9, low, Y.landing + 1.3, trim); figure(k, L, r.landZ - 0.6, Y.landing + 1.3, 2.3); }
  }
  wall([r.landX, r.landZ - 0.2], [-r.landX, r.landZ - 0.2], Y.landing, Y.landing);
  if (k.lod > 1) {
    k.poly(flatten(box(-r.landX, r.z, r.landX, r.landZ)), low, Y.landing, granite);
    k.add(new THREE.CylinderGeometry(r.basin, r.basin, 1 - low, 4, 1, false, -Math.PI / 2, Math.PI).translate(0, (1 + low) / 2, r.landZ), trim); // kašna
    return;
  }
  k.poly(flatten(box(-r.landX, r.z, r.landX, r.landZ)), low, Y.landing, granite);
  const n = k.lod ? 1 : 9, d = (r.z - r.notchZ) / n;
  for (let i = 0; i < n; i++) k.box(0, r.notchZ + (i + 0.5) * d, 2 * r.notch, d, Y.landing - 0.1, Y.deck - (Y.deck - Y.landing) * (i + 0.5) / n, granite);
  // kašna: dvě nádrže s žulovým pásem pod sochou Čechie
  for (const { R, band, rim, top } of BASINS) {
    const ring = (q: number, y0: number, y1: number, color: string): void => { k.add(new THREE.CylinderGeometry(q, q, y1 - y0, k.lod ? 6 : 16, 1, true, -Math.PI / 2, Math.PI).translate(0, (y0 + y1) / 2, r.landZ), color); };
    if (R > 9 || !k.lod) ring(R + 0.15, R > 9 ? low : 0.9, band, trim);
    ring(R, k.lod && R < 9 ? 0.9 : band, rim, plum); ring(R + 0.2, rim, top, trim);
    k.add(new THREE.CircleGeometry(R + 0.2, k.lod ? 6 : 16, 0, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, top, r.landZ), trim);
  }
  if (!k.lod) { k.box(0, r.landZ - 0.2, 2.6, 2.4, Y.landing, 5.2, trim); k.prism(0, r.landZ - 0.3, 1.15, 6, 5.2, 7.4, statue, 0.7); k.prism(0, r.landZ - 0.3, 0.55, 6, 7.4, 9, statue, 0.3); for (const e of [-1, 1]) k.box(e * 3, r.landZ - 0.2, 3.4, 0.9, Y.landing + 1, Y.landing + 1.9, statue); }
}

function roofs(k: TowerKit): void {
  const { out, ridge, inn, y0, y1, y2 } = ROOF, S = ROOF.spine;
  skirt(k, out, y0, ridge, y1, slate); skirt(k, ridge, y1, inn, y2, slate);
  for (const c of ROOF.courts) k.hipRoof(c.x, (c.z0 + c.z1) / 2, 2 * c.hw, c.z1 - c.z0, 2 * c.ridge, c.y0, c.y1, court, true);
  k.poly(flatten(S), y0 - 1, ROOF.spineTop, slate);
  const h = ROOF.hall, R = ROOF.rear;
  k.hipRoof(0, (h.z0 + h.z1) / 2, h.w, h.z1 - h.z0, h.ridge, ROOF.spineTop, h.y1, slate, true);
  skirt(k, R.p, R.y0, R.top, R.y1, slate); k.poly(flatten(R.top), R.y1 - 0.1, R.y1, slate);
}

export function nationalMuseum(k: TowerKit): void {
  const plan = flatten(PLAN), low = -k.under;
  k.wall(plan, Y.cornice);
  if (k.lod > 1) k.poly(plan, low, Y.cornice - 1.2, stone);
  else {
    // podlaha pavlače je horní plocha kordonové římsy, podhled kolonád spodní plocha vlysu
    shell(k, PLAN, low, k.lod ? Y.string : Y.floor, rustic);
    shell(k, PIANO, Y.floor, Y.order, stone);
    k.poly(flatten(k.lod ? PLAN : outset(PLAN, 0.3)), Y.string, Y.floor, trim);
    if (k.lod) shell(k, PLAN, Y.order, Y.cornice - 0.9, trim); else k.poly(plan, Y.order, Y.cornice - 0.9, trim);
    if (!k.lod) {
      k.poly(flatten(outset(PLAN, 0.14)), Y.band - 0.4, Y.band, trim);
      k.poly(flatten(outset(PLAN, 0.22)), low, Y.plinth, granite); // žulový sokl
      k.poly(flatten(outset(PLAN, 0.4)), Y.frieze - 0.15, Y.cornice - 0.9, trim); // podokapní stupeň římsy
    }
  }
  k.poly(flatten(EAVES), Y.cornice - 0.9, Y.cornice, trim);
  // atika: kuželky křídel, plná zeď pavilonů
  if (k.lod < 2) for (const s of SIDES) {
    if (s.part === 'return' || s.part === 'flank' || s.part === 'portico') continue;
    const { u, v, yaw, len } = frame(s.a, s.b), solid = s.part === 'pavilion', top = solid ? Y.rail : Y.rail - 0.15, P = (t: number, o: number, y: number): number[] => [s.a[0] + t * u + o * v, y, s.a[1] + t * v - o * u];
    quads(k, [[...P(0, 0, Y.cornice), ...P(len, 0, Y.cornice), ...P(len, 0, top), ...P(0, 0, top)], [...P(0, 0, top), ...P(len, 0, top), ...P(len, -0.45, top), ...P(0, -0.45, top)], [...P(len, -0.45, Y.cornice), ...P(0, -0.45, Y.cornice), ...P(0, -0.45, top), ...P(len, -0.45, top)]], solid ? stone : trim);
    if (!k.lod && !solid) { const n = Math.round(len / 3.9); for (let i = 0; i < n; i++) { const p = k.add(new THREE.PlaneGeometry(2.6, 1.2), relief), t = (i + 0.5) / n * len; p.rotation.y = yaw; p.position.set(s.a[0] + t * u + 0.02 * v, Y.cornice + 1.1, s.a[1] + t * v - 0.02 * u); } }
    if (!k.lod && s.part === 'sidePortico') for (const t of s.columns) figure(k, s.a[0] + t * u - 0.3 * v, s.a[1] + t * v + 0.3 * u, Y.rail, 2.7);
  }
  for (const s of SIDES) openings(k, s);
  roofs(k);
  for (const [x, z] of CORNERS) corner(k, x, z);
  if (!k.lod) for (const [x, z] of URNS) { k.prism(x, z, 0.38, 6, Y.rail, 32.8, trim, 0.26); k.prism(x, z, 0.3, 6, 32.8, 33.4, trim, 0.75); }
  tower(k);
  front(k);
  ramp(k);
}
