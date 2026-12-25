// Střed vánočního trhu na Staroměstském náměstí, jen v Ultra: pódium, kruhové občerstvení a betlém. Všechny tři zakresluje
// plánek organizátora z roku 2023 (docs/ULTRA.md), přesná místa a podoba jsou odhad. Kolem Mariánského sloupu zůstává volno.
import * as THREE from 'three';
import type { CameraBox } from '../../player/cameraObstruction';
import { at, SprigBuilder, UltraBuilder, type Surface } from './ultraBuilder';
import type { Bulb, LocalLights } from './ultraMaterials';
import type { Clump } from './ultraSnow';
import type { MarketPerson, MarketStall } from './marketPeople';
import { STATE } from '../../people/rig';
import { hash01 } from '../../core/util';
import { SQUARE, SQUARE_KINDS, type SquareKind } from './marketLayout';

export { SQUARE, SQUARE_KINDS, type SquareKind };
const RADIUS = SQUARE.obcerstveni.w, SIDES = 12;

export interface SquarePlace { kind: SquareKind; x: number; y: number; z: number; heading: number }
export function squarePlaces(tree: { x: number; z: number }, ground: (x: number, z: number) => number): SquarePlace[] {
  return SQUARE_KINDS.map((kind) => { const s = SQUARE[kind], x = tree.x + s.at[0], z = tree.z + s.at[1]; return { kind, x, z, y: ground(x, z), heading: s.heading }; });
}
/** překážky ve tvaru stánků trhu (šířka o 0,4 m a hloubka o 0,3 m větší než stěny); kruh složí čtyři otočené obdélníky */
export function squareBoxes(places: readonly SquarePlace[]): CameraBox[] {
  return places.flatMap(({ kind, x, y, z, heading }) => {
    const { w, d, h } = SQUARE[kind], box = (heading: number, w: number, d: number): CameraBox => ({ x, y, z, heading, width: w + 0.4, length: d + 0.3, bottom: y, top: y + h });
    return kind === 'obcerstveni' ? [0, 1, 2, 3].map((i) => box(i * Math.PI / 4, 2 * RADIUS * Math.tan(Math.PI / 8), 2 * RADIUS)) : [box(heading, w, d)];
  });
}

/** pulty občerstvení jako stánky: na každé druhé straně prodavač uvnitř a zákazníci venku (marketPeople.ts) */
export function barCounters(places: readonly SquarePlace[]): MarketStall[] {
  return places.filter((p) => p.kind === 'obcerstveni').flatMap(({ x, y, z }) => Array.from({ length: 6 }, (_, i) => {
    const heading = i * Math.PI / 3 + Math.PI / 6, r = RADIUS - 1.46;
    return { x: x + Math.sin(heading) * r, y, z: z + Math.cos(heading) * r, heading, width: 2, length: 2.5, bottom: y, top: y + 3, round: true };
  }));
}
/** výška podlahy pódia (m) */
const STAGE_FLOOR = 1;
/** navečer zpívá na pódiu sbor, před ním stojí posluchači; `busy` jako u stánků */
export function stagePeople(places: readonly SquarePlace[], period: number, hours: number, busy: number): MarketPerson[] {
  const p = places.find((q) => q.kind === 'podium');
  if (!p || hours < 16 || hours >= 20) return [];
  const sn = Math.sin(p.heading), cs = Math.cos(p.heading), out: MarketPerson[] = [];
  const put = (key: number, x: number, z: number, turn: number, y: number, singer: boolean) => out.push({ key, x: p.x + cs * x + sn * z, z: p.z - sn * x + cs * z, y, heading: p.heading + turn, seller: singer, state: STATE.STAND, kind: hash01(key) > 0.82 ? 'senior' : 'adult' });
  for (let row = 0; row < 2; row++) for (let i = 0; i < 5 + row; i++) { const a = (i - (4 + row) / 2) * 0.27, r = 2.6 + row * 0.75; put(80000 + row * 10 + i, Math.sin(a) * r, 1.6 - Math.cos(a) * r, -a, STAGE_FLOOR, true); }
  for (let i = 0; i < 34; i++) {
    const row = Math.floor(i / 7), h = hash01(i * 71 + period * 13), x = (i % 7 - 3 + (row % 2) * 0.5) * 1.05 + (h - 0.5) * 0.45, z = SQUARE.podium.d / 2 + 2.1 + row * 1.05 + (hash01(i * 37 + period) - 0.5) * 0.4;
    if (hash01(i * 131 + period * 17) < busy * 0.85) put(81000 + i + (period % 5000) * 100000, x, z, Math.PI + Math.atan2(x, z), 0, false);
  }
  return out;
}

/** světla na dlažbě kolem: [x, z, výška, síla] */
export function squareLights({ kind, x, z, heading }: SquarePlace): [number, number, number, number][] {
  if (kind === 'obcerstveni') return Array.from({ length: 6 }, (_, i) => [x + Math.sin(i * Math.PI / 3) * (RADIUS + 0.7), z + Math.cos(i * Math.PI / 3) * (RADIUS + 0.7), 2.2, 0.8]);
  const { w, d } = SQUARE[kind], sn = Math.sin(heading), cs = Math.cos(heading), front = d / 2 + 0.8;
  const out: [number, number, number, number][] = (kind === 'podium' ? [-w * 0.3, 0, w * 0.3] : [0]).map((u) => [x + cs * u + sn * front, z - sn * u + cs * front, kind === 'podium' ? 3.4 : 1.8, 1]);
  // světla nad pódiem svítí i na zpěváky
  if (kind === 'podium') for (const u of [-2, 2]) out.push([x + cs * u + sn * 0.6, z - sn * u + cs * 0.6, 3.6, 1]);
  return out;
}

export interface SquareModel { solid: THREE.BufferGeometry; garland: THREE.BufferGeometry; bulbs: Bulb[]; lights: LocalLights; clumps: Clump[] }
const DARK = '#3a271b', WALL = '#6b4a31', PALE = '#8a6440', V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const IRON: Surface = { color: '#1c1c1d', metal: 0.4, rough: 0.5 }, COPPER: Surface = { color: '#cf7f55', metal: 1, rough: 0.24 }, RED: Surface = { color: '#8c1218', rough: 0.6 };
const WARM = new THREE.Color(1, 0.56, 0.21).multiplyScalar(4);

/** mašle: dvě smyčky z široké stuhy, uzel a dva konce; `m` hledí osou z ven */
function bow(b: UltraBuilder, m: THREE.Matrix4, k = 1): void {
  for (const s of [-1, 1]) {
    b.add(new THREE.TorusGeometry(0.055 * k, 0.012 * k, 6, 16), m.clone().multiply(at(s * 0.075 * k, 0.012 * k, 0.01, 0, s * 0.5, s * 0.3)).multiply(new THREE.Matrix4().makeScale(1.25, 0.62, 3.2)), RED);
    for (let i = 0; i < 3; i++) b.box(m.clone().multiply(at(s * (0.03 + i * 0.017) * k, (-0.05 - i * 0.055) * k, 0.012, i * 0.12, 0, s * 0.28)), 0.044 * k, 0.062 * k, 0.005, RED);
  }
  b.add(new THREE.SphereGeometry(0.026 * k, 10, 8), m.clone().multiply(at(0, 0.005, 0.03 * k)), RED);
}
/** girlanda s žárovkami od bodu k bodu; `facing` je směr ven */
function garland(b: UltraBuilder, g: SprigBuilder & { clumps: Clump[] }, bulbs: Bulb[], a: THREE.Vector3, c: THREE.Vector3, facing: THREE.Vector3, sag = 0, bows = true): void {
  const r = b.rnd, len = a.distanceTo(c), along = c.clone().sub(a).normalize(), n = Math.ceil(len / 0.075), p = V(0, 0, 0), d = V(0, 0, 0), out = V(0, 0, 0), up = V(0, 0, 0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    p.lerpVectors(a, c, t); p.y -= sag * Math.sin(t * Math.PI);
    for (let k = 0; k < 5; k++) {
      d.copy(along).multiplyScalar(k % 2 ? -0.7 : 0.7).add(up.set((r() - 0.5) * 0.9, (r() - 0.6) * 1.1, (r() - 0.5) * 0.9)).addScaledVector(facing, 0.35).normalize();
      out.copy(facing).addScaledVector(d, 0.4).normalize();
      g.card(p, d, up.set(r() - 0.5, r() - 0.5, r() - 0.5).add(facing).normalize(), out, 0.19 + r() * 0.08, 0.75 + r() * 0.3, 0.7, 0.1);
    }
    if (i % 2 === 0) bulbs.push({ x: p.x + facing.x * 0.09, y: p.y - 0.05, z: p.z + facing.z * 0.09, r: 0.016, color: WARM, twinkle: r() < 0.08 ? r() + 0.01 : 0 });
    if (i % 7 === 3) b.ball(p.x + facing.x * 0.1, p.y - 0.07, p.z + facing.z * 0.1, 0.04, i % 14 === 3 ? { color: '#9c1119', rough: 0.12, metal: 0.55 } : { color: '#c9943a', rough: 0.2, metal: 0.9 }, 12);
  }
  // sníh jen tam, kde girlanda nevisí svisle
  if (Math.abs(along.y) < 0.6) for (let i = 1; i < n; i += 2) { const t = i / n, h = hash01(i * 17 + Math.round(a.x * 40)); if (h > 0.12) g.clumps.push({ p: V(0, 0, 0).lerpVectors(a, c, t).add(V(0, 0.055 - sag * Math.sin(t * Math.PI), 0)), d: along.clone(), len: 0.09 + h * 0.07, w: 0.075 + h * 0.03, h: 0.035 + h * 0.03 }); }
  if (bows) for (const q of [a, c]) bow(b, new THREE.Matrix4().lookAt(facing, V(0, 0, 0), V(0, 1, 0)).setPosition(q.x + facing.x * 0.15, q.y, q.z + facing.z * 0.15), 1.25);
}
/** šindele na šikmé ploše: matice má osu y vzhůru po sklonu a +z ven */
function shingles(b: UltraBuilder, face: THREE.Matrix4, w: number, len: number, color: string, wAt: (t: number) => number = () => w): void {
  const rows = Math.round(len / 0.17), step = len / rows;
  for (let k = 0; k < rows; k++) {
    const t = (k + 0.5) / rows, half = wAt(t) / 2;
    for (let x = -half; x < half - 0.02;) {
      const sw = Math.min(0.16 + b.rnd() * 0.12, half - x);
      b.board(face.clone().multiply(at(x + sw / 2, (t - 0.5) * len, 0.02 + b.rnd() * 0.008, -0.08)).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), step * 1.45, sw - 0.006, 0.014, { color, rough: 0.9 }, 0.3);
      x += sw;
    }
  }
}

function stage(b: UltraBuilder, g: SprigBuilder & { clumps: Clump[] }, bulbs: Bulb[]): LocalLights {
  const { w, d } = SQUARE.podium, hw = w / 2, hd = d / 2, floor = STAGE_FLOOR, eave = 4.2, ridge = 5.9;
  for (let z = -hd + 0.1; z < hd; z += 0.2) b.board(at(0, floor - 0.02, z, Math.PI / 2), w, 0.196, 0.04, { color: '#5a4632', rough: 0.7 });
  // sukně pódia ze svislých prken
  for (let x = -hw + 0.1; x < hw; x += 0.2) b.board(at(x, 0.48, hd - 0.03, 0, 0, Math.PI / 2), 0.94, 0.194, 0.03, { color: WALL });
  for (const s of [-1, 1]) for (let y = 0.1; y < floor; y += 0.2) b.board(at(s * (hw - 0.03), y, 0, 0, Math.PI / 2), d, 0.194, 0.03, { color: WALL });
  b.board(at(0, floor - 0.03, hd), w + 0.06, 0.1, 0.04, { color: DARK });
  // stěny: bočnice a zadní stěna s tmavým závěsem
  for (let y = floor + 0.1; y < eave; y += 0.2) {
    for (const s of [-1, 1]) b.board(at(s * (hw - 0.05), y, -0.3, 0, Math.PI / 2), d - 0.6, 0.2, 0.035, { color: WALL });
    b.board(at(0, y, -hd + 0.05), w - 0.1, 0.2, 0.035, { color: WALL });
  }
  const cloth = new THREE.PlaneGeometry(w - 0.7, 3.4, 180, 1), q = cloth.getAttribute('position');
  for (let i = 0; i < q.count; i++) q.setZ(i, 0.05 * Math.sin(q.getX(i) * 19));
  cloth.computeVertexNormals();
  b.add(cloth, at(0, floor + 1.75, -hd + 0.2), { color: '#4c0d14', rough: 0.95 }, (p) => 0.7 + 6 * p.z);
  // sloupky, vaznice, krokve
  for (const s of [-1, 1]) for (const z of [-hd + 0.1, hd - 0.1]) b.board(at(s * (hw - 0.08), eave / 2, z, 0, 0, Math.PI / 2), eave, 0.2, 0.2, { color: DARK });
  for (const z of [hd - 0.1, 0, -hd + 0.1]) {
    b.board(at(0, eave, z), w, 0.2, 0.16, { color: DARK });
    b.board(at(0, (eave + ridge) / 2 - 0.1, z, 0, 0, Math.PI / 2), ridge - eave - 0.1, 0.14, 0.14, { color: DARK });
    for (const s of [-1, 1]) b.board(at(s * hw * 0.42, eave + 0.48, z, 0, 0, s * 0.66), 1.5, 0.11, 0.11, { color: DARK });
  }
  const half = hw + 0.35, slope = Math.atan2(ridge - eave, half), len = Math.hypot(ridge - eave, half), dep = d + 0.7;
  for (const s of [-1, 1]) {
    // hřeben jde kolmo k čelu, štít tedy hledí do náměstí
    const face = at(s * half / 2, (eave + ridge) / 2 + 0.12, 0, 0, s * Math.PI / 2).multiply(at(0, 0, 0, slope - Math.PI / 2));
    b.board(face.clone().multiply(at(0, 0, -0.03)), dep, len, 0.03, { color: '#4a3324' });
    shingles(b, face, dep, len, '#5c3a2c');
    b.board(at(s * half / 2, (eave + ridge) / 2 + 0.1, dep / 2, 0, 0, -s * slope), len + 0.1, 0.24, 0.05, { color: '#7c5636' });
    garland(b, g, bulbs, V(s * half, eave - 0.02, dep / 2 + 0.06), V(0, ridge + 0.05, dep / 2 + 0.06), V(0, 0, 1));
    garland(b, g, bulbs, V(s * (hw - 0.08), 1.1, hd + 0.06), V(s * (hw - 0.08), eave - 0.2, hd + 0.06), V(0, 0, 1), 0, false);
  }
  for (let i = 0; i < 6; i++) { const y = eave + 0.18 + i * 0.24, hx = half * (1 - (y + 0.1 - eave) / (ridge - eave)) - 0.1; if (hx > 0.1) b.board(at(0, y, -hd + 0.06), hx * 2, 0.24, 0.03, { color: WALL }); }
  garland(b, g, bulbs, V(-hw + 0.1, eave - 0.05, hd + 0.05), V(0, eave - 0.05, hd + 0.05), V(0, 0, 1), 0.28); garland(b, g, bulbs, V(0, eave - 0.05, hd + 0.05), V(hw - 0.1, eave - 0.05, hd + 0.05), V(0, 0, 1), 0.28);
  // světelný závěs vzadu
  for (let x = -hw + 0.7; x < hw - 0.6; x += 0.32) for (let y = 1.5 + b.rnd() * 0.3; y < 3.9; y += 0.27) bulbs.push({ x, y, z: -hd + 0.32, r: 0.011, color: WARM, twinkle: b.rnd() < 0.15 ? b.rnd() + 0.01 : 0 });
  // reproduktory, odposlechy, mikrofony a dva stromky
  for (const s of [-1, 1]) {
    for (const y of [1.45, 2.3]) { b.box(at(s * (hw - 0.75), y, hd - 0.5), 0.6, 0.82, 0.5, { color: '#151516', rough: 0.65 }); b.lathe(at(s * (hw - 0.75), y - 0.1, hd - 0.25, Math.PI / 2), [[0, -0.03], [0.09, -0.02], [0.23, 0.02], [0.25, 0]], { color: '#2b2b2d', rough: 0.4 }, 24); }
    b.box(at(s * 1.5, 1.12, hd - 0.5, -0.5), 0.5, 0.3, 0.32, { color: '#19191a', rough: 0.6 });
    b.tube([V(s * 0.7, 1.02, hd - 1.2), V(s * 0.7, 2.45, hd - 1.2)], 0.011, IRON, 8, 2); b.lathe(at(s * 0.7, 1, hd - 1.2), [[0, 0], [0.14, 0], [0.14, 0.02], [0.02, 0.03]], IRON, 18);
    b.tube([V(s * 0.7, 2.44, hd - 1.2), V(s * 0.7, 2.5, hd - 1.1), V(s * 0.7, 2.52, hd - 0.98)], 0.013, IRON, 8, 6); b.ball(s * 0.7, 2.525, hd - 0.95, 0.028, { color: '#8b8d8f', metal: 0.9, rough: 0.35 }, 12);
    const tx = s * (hw - 0.8), tz = -hd + 0.9;
    for (let k = 0; k < 420; k++) { const t = b.rnd(), a = b.rnd() * 6.28, rr = 0.55 * (1 - t) * (0.3 + 0.7 * b.rnd()), n = V(Math.sin(a), 0.1, Math.cos(a)); g.card(V(tx + n.x * rr * 0.5, 1.35 + t * 1.5, tz + n.z * rr * 0.5), V(n.x, 0.25, n.z).normalize(), V(0, 1, 0), n, 0.3 * (1.15 - t), 0.7 + 0.3 * b.rnd(), 0.4); if (k % 9 === 0) bulbs.push({ x: tx + n.x * rr, y: 1.35 + t * 1.5, z: tz + n.z * rr, r: 0.012, color: WARM }); }
    b.lathe(at(tx, 1, tz), [[0.16, 0], [0.2, 0.3], [0, 0.3]], RED, 18);
  }
  return { lamp: V(0, 3.9, 0.6), lampPower: 9, eaveA: V(-hw, eave - 0.2, hd + 0.3), eaveB: V(hw, eave - 0.2, hd + 0.3), eavePower: 0.3 };
}

function roundBar(b: UltraBuilder, g: SprigBuilder & { clumps: Clump[] }, bulbs: Bulb[], open = true): LocalLights {
  const step = Math.PI * 2 / SIDES, R = RADIUS - 0.28, side = 2 * R * Math.tan(step / 2), eave = 2.75, apex = 4.55, Re = RADIUS + 0.75, top = 1.06;
  for (let i = 0; i < SIDES; i++) {
    // místní osa z míří ven, x podél strany
    const a = i * step, m = at(0, 0, 0, 0, a), P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(m), put = (q: THREE.Matrix4) => m.clone().multiply(q);
    for (let x = -side / 2 + 0.09; x < side / 2; x += 0.175) b.board(put(at(x, 0.54, R, 0, 0, Math.PI / 2)), 0.94, 0.17, 0.028, { color: '#6e4c31' });
    for (const s of [-1, 1]) b.board(put(at(0, 0.54, R + 0.026 + (s + 1) * 0.004, 0, 0, s * 0.42)), side * 1.02, 0.075, 0.022, { color: DARK });
    for (const [z, sw] of [[-0.3, 0.86], [-0.1, 0.93], [0.1, 1], [0.27, 1.05]]) b.board(put(at(0, top, R + z, Math.PI / 2)), side * sw, 0.196, 0.05, { color: '#8f6a44', rough: 0.5 }, 0.08);
    b.board(put(at(0, 0.07, R + 0.01)), side, 0.14, 0.06, { color: DARK });
    const corner = R / Math.cos(step / 2);
    b.board(at(Math.sin(a + step / 2) * corner, eave / 2, Math.cos(a + step / 2) * corner, 0, a + step / 2).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), eave, 0.14, 0.14, { color: DARK });
    b.board(put(at(0, eave - 0.05, R)), side, 0.2, 0.08, { color: DARK });
    // střecha: díl kužele se šindeli
    const len = Math.hypot(apex - eave, Re), slope = Math.atan2(apex - eave, Re), face = put(at(0, (eave + apex) / 2, Re / 2, slope - Math.PI / 2)), wide = 2 * Re * Math.tan(step / 2);
    const tri = new THREE.Shape(); tri.moveTo(-wide / 2, -len / 2); tri.lineTo(wide / 2, -len / 2); tri.lineTo(0, len / 2); tri.closePath();
    b.add(new THREE.ShapeGeometry(tri), face, { color: '#3d2a1e', rough: 0.9 });
    for (let k = 0, n = Math.round(len / 0.19); k < n; k++) { const t = (k + 0.5) / n; b.board(face.clone().multiply(at(0, (t - 0.5) * len, -0.03)), wide * (1 - t) + 0.02, len / n - 0.006, 0.02, { color: '#6b4c33' }, 0.25); }
    b.board(at(Math.sin(a + step / 2) * Re / 2, (eave + apex) / 2 - 0.13, Math.cos(a + step / 2) * Re / 2, 0, a + step / 2).multiply(at(0, 0, 0, Math.atan2(apex - eave, Re / Math.cos(step / 2)), 0)).multiply(at(0, 0, 0, 0, Math.PI / 2)), len * 0.98, 0.11, 0.08, { color: DARK });
    shingles(b, face, wide, len, i % 2 ? '#54402f' : '#5b4534', (t) => wide * (1 - t) + 0.05);
    b.board(put(at(0, eave - 0.02, Re)), wide + 0.03, 0.13, 0.03, { color: '#7c5636' });
    garland(b, g, bulbs, P(-wide / 2, eave - 0.06, Re + 0.05), P(wide / 2, eave - 0.06, Re + 0.05), P(0, 0, 1).setY(0).normalize(), 0.12);
    b.aside(200 + i, () => {
      if (!open) {
        // spuštěné okenice mezi pultem a okapem, zboží ani lampa za nimi nejsou
        for (let x = -side / 2 + 0.09; x < side / 2; x += 0.175) b.board(put(at(x, (top + eave - 0.1) / 2, R, 0, 0, Math.PI / 2)), eave - 0.1 - top, 0.17, 0.026, { color: '#6e4c31' });
        for (const h of [top + 0.25, eave - 0.4]) b.board(put(at(0, h, R + 0.026)), side * 0.96, 0.075, 0.022, { color: DARK });
        return;
      }
      // zboží na pultu: kotlíky, hrnky, preclíky na stojanu, svíčky
      const y = top + 0.025, kind = i % 3;
      if (kind === 0) {
        b.lathe(put(at(-0.45, y, R - 0.12)), [[0.17, 0], [0.17, 0.05], [0.2, 0.07], [0.235, 0.17], [0.24, 0.36], [0.225, 0.43], [0.245, 0.436], [0.245, 0.45], [0.16, 0.5], [0.03, 0.525], [0.03, 0.56], [0, 0.57]], COPPER, 28);
        b.add(new THREE.CylinderGeometry(0.013, 0.013, 0.12, 8), put(at(-0.45, y + 0.12, R + 0.16, Math.PI / 2)), IRON);
      } else if (kind === 1) {
        for (const x of [-0.55, 0.4]) { b.lathe(put(at(x, y, R)), [[0, 0], [0.1, 0], [0.1, 0.015], [0.015, 0.03], [0.015, 0.46], [0, 0.47]], { color: PALE, rough: 0.6 }, 16); for (let k = 0; k < 7; k++) { const ry = b.rnd() * 6; for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.05, 0.016, 7, 14), put(at(x + s * 0.02, y + 0.05 + k * 0.055, R, Math.PI / 2, 0, ry)), { color: '#9a5a26', rough: 0.4 }); } }
      } else for (let k = 0; k < 6; k++) b.lathe(put(at(-0.7 + k * 0.13, y, R - 0.18 + (k % 2) * 0.1)), [[0, 0], [0.055, 0], [0.06, 0.02], [0.06, 0.15], [0.04, 0.18], [0.04, 0.2], [0.046, 0.2], [0.046, 0.215], [0, 0.216]], { color: ['#a34c12', '#c98a1c', '#5b1420'][k % 3], rough: 0.12 }, 14);
      for (let k = 0; k < 8; k++) b.lathe(put(at(0.02 + (k % 4) * 0.12, y, R - 0.02 + Math.floor(k / 4) * 0.13)), [[0, 0], [0.036, 0], [0.04, 0.012], [0.04, 0.09], [0.036, 0.09], [0.034, 0.075], [0, 0.074]], { color: ['#7c1b1f', '#e6dfd0', '#234434'][(k + i) % 3], rough: 0.25 }, 12);
      // lampa nad pultem
      b.tube([P(0, eave - 0.1, R - 0.55), P(0, 2.32, R - 0.55)], 0.006, IRON, 5, 2);
      b.lathe(put(at(0, 2.14, R - 0.55)), [[0.17, 0], [0.165, 0.014], [0.1, 0.08], [0.036, 0.12], [0.028, 0.17], [0, 0.17]], { color: '#1d3a2e', rough: 0.25, metal: 0.2 }, 20);
      b.ball(...P(0, 2.16, R - 0.55).toArray(), 0.042, { color: '#ffc478', glow: 4 }, 10);
    });
  }
  // podlaha, uprostřed sud, police a komín kamen
  b.lathe(at(0, 0, 0), [[R, 0.02], [R, 0.1], [0, 0.1]], { color: '#5a4632', rough: 0.85 }, SIDES);
  b.lathe(at(0, 0, 0), [[0.95, 0], [0.95, 0.92], [0, 0.921]], { color: '#4d3726', rough: 0.8 }, SIDES);
  for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283; b.board(at(Math.sin(a) * 0.96, 0.46, Math.cos(a) * 0.96, 0, a).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), 0.92, 0.22, 0.03, { color: WALL }); }
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283; b.lathe(at(Math.sin(a) * 0.62, 0.92, Math.cos(a) * 0.62), [[0.13, 0], [0.165, 0.14], [0.17, 0.24], [0.165, 0.34], [0.13, 0.46], [0, 0.46]], { color: '#8a5c34', wood: 0, rough: 0.55 }, 18); for (const y of [0.08, 0.36]) b.lathe(at(Math.sin(a) * 0.62, 0.92 + y, Math.cos(a) * 0.62), [[0.158, 0], [0.166, 0.02], [0.158, 0.04]], IRON, 18); }
  b.add(new THREE.CylinderGeometry(0.09, 0.09, 4.1, 16), at(0, 2.9, 0), IRON); b.lathe(at(0, 4.86, 0), [[0.09, 0], [0.17, 0.02], [0.02, 0.14], [0, 0.14]], IRON, 18);
  b.lathe(at(0, apex - 0.12, 0), [[0.42, 0], [0.2, 0.17], [0.1, 0.2]], { color: DARK, rough: 0.7 }, SIDES);
  return { lamp: V(0, 2.5, 0), lampPower: 8, eaveA: V(-2.6, 2.4, 0), eaveB: V(2.6, 2.4, 0), eavePower: 3 };
}

/** vyřezávaná malovaná postava: řasené roucho, plášť, hlava a sepjaté ruce; `y0` = klečící sníží */
function figure(b: UltraBuilder, x: number, z: number, ry: number, h: number, robe: string, cloak: string, hair: string, kneel = false, beard = false): void {
  const m = at(x, 0.1, z, 0, ry), k = h / 1.65, put = (q: THREE.Matrix4) => m.clone().multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(q), low = kneel ? 0.52 : 0;
  const folds = (profile: [number, number][], n: number, amp: number, s: Surface, tilt = 0) => {
    const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 40), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getX(i), p.getZ(i)), t = 1 + amp * Math.sin(a * n + p.getY(i) * 2) * Math.max(0, 1 - p.getY(i) / 1.3); p.setX(i, p.getX(i) * t); p.setZ(i, p.getZ(i) * t * 0.82 + tilt * p.getY(i)); }
    g.computeVertexNormals(); b.add(g, put(at(0, 0, 0)), s);
  };
  folds(kneel ? [[0, 0], [0.38, 0], [0.36, 0.12], [0.24, 0.4], [0.17, 0.55], [0.19, 0.78], [0.13, 0.88], [0, 0.9]] : [[0, 0], [0.27, 0], [0.25, 0.3], [0.18, 0.9], [0.19, 1.2], [0.14, 1.38], [0, 1.42]], 9, 0.09, { color: robe, rough: 0.62 });
  folds(kneel ? [[0.42, 0.02], [0.38, 0.2], [0.27, 0.45], [0.215, 0.7], [0.16, 0.89]] : [[0.31, 0.06], [0.27, 0.5], [0.22, 1.05], [0.225, 1.22], [0.16, 1.4]], 7, 0.12, { color: cloak, rough: 0.7 }, -0.05);
  const top = 1.5 - low; 
  b.lathe(put(at(0, top - 0.12, 0.01)), [[0.05, 0], [0.045, 0.08]], { color: '#c99a74', rough: 0.5 }, 12);
  b.add(new THREE.SphereGeometry(0.1, 20, 16), put(at(0, top + 0.03, 0.025)).multiply(new THREE.Matrix4().makeScale(0.86, 1.14, 0.95)), { color: '#d3a57e', rough: 0.5 });
  b.add(new THREE.SphereGeometry(0.112, 20, 14, 0, 6.29, 0, 1.9), put(at(0, top + 0.045, -0.006, -0.5)).multiply(new THREE.Matrix4().makeScale(0.95, 1.12, 1)), { color: hair, rough: 0.75 });
  b.ball(...V(0, top + 0.02, 0.122).applyMatrix4(put(at(0, 0, 0))).toArray(), 0.014 * k, { color: '#c8966e', rough: 0.5 }, 8);
  const dot = (dx: number, dy: number, dz: number, r: number, color: string, sx = 1, sy = 1) => b.add(new THREE.SphereGeometry(r, 10, 8), put(at(dx, top + dy, dz)).multiply(new THREE.Matrix4().makeScale(sx, sy, 0.6)), { color, rough: 0.5 });
  // malovaný obličej řezbářské práce
  for (const s of [-1, 1]) { dot(s * 0.033, 0.045, 0.108, 0.012, '#efe4d2', 1.25, 0.75); dot(s * 0.032, 0.044, 0.114, 0.0065, '#33231a'); dot(s * 0.034, 0.067, 0.107, 0.013, hair, 1.4, 0.28); dot(s * 0.05, 0.005, 0.092, 0.018, '#cf8d72'); }
  dot(0, -0.028, 0.107, 0.014, '#a8574a', 1.3, 0.42);
  if (beard) { b.add(new THREE.SphereGeometry(0.075, 16, 12), put(at(0, top - 0.062, 0.052, 0.2)).multiply(new THREE.Matrix4().makeScale(0.95, 1.15, 0.78)), { color: hair, rough: 0.8 }); dot(0, -0.012, 0.115, 0.022, hair, 1.5, 0.35); }
  for (const s of [-1, 1]) {
    const pts = [V(s * 0.18, top - 0.2, 0.0), V(s * 0.215, top - 0.42, 0.06), V(s * 0.1, top - 0.47, 0.2), V(s * 0.018, top - 0.36, 0.24)].map((p) => p.applyMatrix4(put(at(0, 0, 0))));
    b.tube(pts, 0.047 * k, { color: cloak, rough: 0.7 }, 10, 14); b.ball(pts[3].x, pts[3].y, pts[3].z, 0.036 * k, { color: '#d3a57e', rough: 0.5 }, 10, 1.3);
  }
}
function sheep(b: UltraBuilder, x: number, z: number, ry: number): void {
  const m = at(x, 0.1, z, 0, ry), wool: Surface = { color: '#d8cfba', rough: 0.95 }, face: Surface = { color: '#3b3029', rough: 0.7 }, p = V(0, 0, 0);
  for (let i = 0; i < 60; i++) { const u = b.rnd() * 2 - 1, a = b.rnd() * 6.283, s = Math.sqrt(1 - u * u); p.set(Math.cos(a) * s * 0.14, 0.38 + Math.sin(a) * s * 0.14, u * 0.25).applyMatrix4(m); b.ball(p.x, p.y, p.z, 0.05 + b.rnd() * 0.02, wool, 7); }
  b.add(new THREE.SphereGeometry(0.16, 14, 10), m.clone().multiply(at(0, 0.38, 0)).multiply(new THREE.Matrix4().makeScale(0.95, 0.95, 1.7)), wool);
  b.add(new THREE.SphereGeometry(0.075, 14, 10), m.clone().multiply(at(0, 0.5, 0.33, 0.5)).multiply(new THREE.Matrix4().makeScale(0.8, 0.9, 1.35)), face);
  for (const s of [-1, 1]) { b.add(new THREE.SphereGeometry(0.04, 8, 6), m.clone().multiply(at(s * 0.085, 0.53, 0.28, 0, 0, s * 0.6)).multiply(new THREE.Matrix4().makeScale(1.3, 0.35, 0.7)), face); for (const q of [-1, 1]) b.add(new THREE.CylinderGeometry(0.022, 0.018, 0.26, 8), m.clone().multiply(at(s * 0.08, 0.13, q * 0.16)), face); }
}
/** ležící vůl nebo osel */
function beast(b: UltraBuilder, x: number, z: number, ry: number, color: string, ears: number, horns: boolean): void {
  const m = at(x, 0.1, z, 0, ry), s: Surface = { color, rough: 0.8 }, put = (q: THREE.Matrix4, sx: number, sy: number, sz: number, r = 1) => b.add(new THREE.SphereGeometry(r, 22, 16), m.clone().multiply(q).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)), s);
  put(at(0, 0.34, -0.1), 0.3, 0.32, 0.62); put(at(0, 0.5, 0.34, -0.7), 0.17, 0.2, 0.36); put(at(0, 0.78, 0.56, 0.45), 0.115, 0.135, 0.23);
  b.add(new THREE.SphereGeometry(1, 16, 12), m.clone().multiply(at(0, 0.69, 0.73, 0.45)).multiply(new THREE.Matrix4().makeScale(0.092, 0.085, 0.09)), { color: '#b9a48c', rough: 0.7 });
  for (const q of [-1, 1]) {
    put(at(q * 0.13, 0.92, 0.46, -0.3, 0, -q * (horns ? 1.2 : 0.3)), 0.036, ears, 0.02);
    put(at(q * 0.24, 0.12, 0.3), 0.08, 0.08, 0.26); put(at(q * 0.27, 0.16, -0.42), 0.13, 0.15, 0.26);
    if (horns) b.tube([V(q * 0.07, 0.9, 0.48), V(q * 0.19, 0.95, 0.48), V(q * 0.23, 1.07, 0.5)].map((p) => p.applyMatrix4(m)), 0.018, { color: '#d9ccb0', rough: 0.4 }, 8, 10);
  }
}

function nativity(b: UltraBuilder, g: SprigBuilder & { clumps: Clump[] }, bulbs: Bulb[]): LocalLights {
  const { w, d } = SQUARE.betlem, hw = w / 2, hd = d / 2, eave = 2.1, ridge = 3, straw: Surface = { color: '#c9a24e', rough: 0.95 };
  for (let z = -hd + 0.12; z < hd; z += 0.24) b.board(at(0, 0.05, z, Math.PI / 2), w, 0.235, 0.08, { color: '#5f452e' });
  for (let y = 0.2; y < eave; y += 0.19) { b.board(at(0, y, -hd + 0.06, 0, 0, (b.rnd() - 0.5) * 0.01), w - 0.1, 0.18, 0.03, { color: '#5d4430' }, 0.3); for (const s of [-1, 1]) b.board(at(s * (hw - 0.06), y, -0.35, 0, Math.PI / 2, (b.rnd() - 0.5) * 0.012), d - 0.8, 0.18, 0.03, { color: '#5d4430' }, 0.3); }
  for (const s of [-1, 1]) for (const z of [-hd + 0.08, hd - 0.1]) b.board(at(s * (hw - 0.08), eave / 2, z, 0, 0, Math.PI / 2), eave, 0.15, 0.15, { color: DARK });
  b.board(at(0, eave, hd - 0.1), w, 0.16, 0.15, { color: DARK });
  // sedlová střecha z hrubých prken, hřeben podél čela, na ní hvězda
  const half = hd + 0.3, slope = Math.atan2(ridge - eave, half), len = Math.hypot(ridge - eave, half);
  for (const s of [-1, 1]) {
    const face = at(0, (eave + ridge) / 2 + 0.06, s * half / 2, 0, s > 0 ? 0 : Math.PI).multiply(at(0, 0, 0, slope - Math.PI / 2));
    b.board(face.clone().multiply(at(0, 0, -0.02)), w + 0.5, len, 0.02, { color: '#443020' }); shingles(b, face, w + 0.5, len, '#6e5436');
  }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const y = eave + 0.12 + i * 0.2, hz = half * (1 - (y + 0.08 - eave) / (ridge - eave)); if (hz > 0.1) b.board(at(s * (hw - 0.06), y, 0, 0, Math.PI / 2), hz * 1.9, 0.19, 0.03, { color: '#5d4430' }); }
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, l = k % 2 ? 0.17 : k === 4 ? 0.62 : 0.3; b.add(new THREE.ConeGeometry(0.035, l, 4), at(Math.sin(a) * l / 2, ridge + 0.42 + Math.cos(a) * l / 2, 0.5, 0, 0, -a), { color: '#ffcf6a', rough: 0.3, glow: 2.2 }); }
  b.board(at(0, ridge + 0.2, 0.46, 0, 0, Math.PI / 2), 0.6, 0.04, 0.03, { color: DARK });
  garland(b, g, bulbs, V(-hw - 0.2, eave - 0.02, half + 0.02), V(hw + 0.2, eave - 0.02, half + 0.02), V(0, 0, 1), 0.06);
  // sláma, jesle s dítětem, postavy a zvířata
  for (let i = 0; i < 900; i++) b.add(new THREE.BoxGeometry(0.12 + b.rnd() * 0.14, 0.004, 0.006), at((b.rnd() - 0.5) * (w - 0.3), 0.1 + b.rnd() * b.rnd() * 0.06, (b.rnd() - 0.5) * (d - 0.3), (b.rnd() - 0.5) * 0.4, b.rnd() * 6.3, (b.rnd() - 0.5) * 0.5), i % 3 ? straw : { color: '#a9822f', rough: 0.95 });
  for (const s of [-1, 1]) { b.board(at(0, 0.42, 0.28 + s * 0.13, s * 0.5), 0.62, 0.24, 0.02, { color: PALE }); for (const q of [-1, 1]) b.board(at(q * 0.27, 0.27, 0.28, 0, Math.PI / 2, s * 0.9), 0.56, 0.045, 0.035, { color: DARK }); }
  for (let i = 0; i < 160; i++) b.add(new THREE.BoxGeometry(0.16, 0.005, 0.006), at((b.rnd() - 0.5) * 0.52, 0.46 + b.rnd() * 0.05, 0.28 + (b.rnd() - 0.5) * 0.26, (b.rnd() - 0.5) * 0.7, b.rnd() * 6.3, (b.rnd() - 0.5) * 0.6), straw);
  b.add(new THREE.CapsuleGeometry(0.075, 0.2, 6, 14), at(0.03, 0.54, 0.28, 0, 0, Math.PI / 2), { color: '#ece4d3', rough: 0.85 }); b.ball(-0.17, 0.56, 0.28, 0.062, { color: '#dfb28c', rough: 0.5 }, 14);
  figure(b, -0.72, 0.18, 1.2, 1.6, '#b9463f', '#27508a', '#d9d2c2', true); figure(b, 0.72, 0.05, -1.1, 1.62, '#6b4a2c', '#8a6a3c', '#4a3020', false, true);
  b.tube([V(0.98, 0.1, 0.3), V(0.97, 1.7, 0.27)], 0.014, { color: '#6b4a2c', rough: 0.7 }, 7, 2);
  figure(b, 1.45, 0.62, -2, 1.5, '#7a6a4c', '#57452f', '#2c1f16', false, true); figure(b, -1.5, 0.6, 2.1, 1.55, '#4f6246', '#7c5a36', '#5a3a22');
  beast(b, -0.75, -0.72, 0.35, '#6f4a30', 0.085, true); beast(b, 0.75, -0.75, -0.3, '#77706a', 0.14, false);
  sheep(b, -1.02, 0.95, 1.1); sheep(b, 1.0, 0.98, -0.8); sheep(b, 0.45, 0.92, -2.2);
  b.tube([V(0, 2.1, 0.1), V(0, 1.86, 0.1)], 0.005, IRON, 5, 2); b.box(at(0, 1.76, 0.1), 0.1, 0.16, 0.1, { color: '#ffd08a', glow: 1.6, rough: 0.4 });
  for (const y of [1.67, 1.85]) b.box(at(0, y, 0.1), 0.14, 0.02, 0.14, IRON);
  // laťkový plůtek před čelem
  for (let x = -hw + 0.06; x < hw; x += 0.15) b.board(at(x, 0.36, hd - 0.02, 0, 0, Math.PI / 2), 0.6 + 0.05 * Math.sin(x * 21), 0.07, 0.02, { color: '#a89f8c', rough: 0.85 }, 0.1);
  for (const y of [0.22, 0.52]) b.board(at(0, y, hd - 0.045), w - 0.06, 0.06, 0.025, { color: '#a89f8c', rough: 0.85 }, 0.1);
  return { lamp: V(0, 1.62, 0.35), lampPower: 0.95, eaveA: V(-hw, eave - 0.1, half + 0.15), eaveB: V(hw, eave - 0.1, half + 0.15), eavePower: 0.12 };
}

/** `open` = otevřeno; spuštěné okenice má jen kruhové občerstvení */
export function buildSquare(kind: SquareKind, open = true): SquareModel {
  const b = new UltraBuilder(91), g = Object.assign(new SprigBuilder(17), { clumps: [] as Clump[] }), bulbs: Bulb[] = [];
  const lights = (kind === 'podium' ? stage : kind === 'obcerstveni' ? roundBar : nativity)(b, g, bulbs, open);
  return { solid: b.build(), garland: g.build(), bulbs, lights, clumps: g.clumps };
}
