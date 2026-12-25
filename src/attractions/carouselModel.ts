// Kolotoč s koníky na Matějské pouti: otáčivá podlaha, zrcadlový střed, střecha z klínů s volánem a žárovkami, tyče
// a kočárky. Vlastní obecný model bez značky provozovatele. Osa v počátku, y = 0 na zemi, vše v metrech.
import * as THREE from 'three';
import { Carver, FINISH, type V3 } from './carver';
import { POLE_Z } from './carouselHorse';

/** 1 = nízká až vysoká kvalita, 2 = Ultra */
export type CarouselDetail = 1 | 2;

export const CAROUSEL = {
  floorR: 6.9, floorY: 0.55, stepR: 7.55, stepY: 0.28,
  /** střecha: poloměr okraje, spodek a vršek obruby, špička */
  rimR: 7.3, rimY: 4.3, crownY: 5.0, topY: 7.1,
  drumR: 1.55, ceilY: 4.75,
} as const;
const WEDGES = 24;
/** rozteč světelných girland na spodku střechy */
const RIBS = 12;

/** místo na podlaze: poloměr, úhel (vlastní soustava kolotoče) a posun kliky; +z koně míří po směru jízdy */
export interface Mount { r: number; a: number; phase: number; coat: number }
/** kočárky zabírají obě řady */
/** horní plocha polstru nad podlahou kolotoče (m) */
export const CHARIOT_SEAT = 0.58;
export const CHARIOTS: readonly { r: number; a: number }[] = [{ r: 4.85, a: 0 }, { r: 4.85, a: Math.PI }];

/** dvě řady koní; vnitřní je pootočená, u kočárků je mezera */
export function mounts(): Mount[] {
  const out: Mount[] = [], rows = [{ r: 5.85, n: 14, turn: 0.5 }, { r: 4.05, n: 10, turn: 0.5 }];
  rows.forEach(({ r, n, turn }, row) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn) / n) * Math.PI * 2;
      if (CHARIOTS.some((c) => Math.abs(Math.atan2(Math.sin(a - c.a), Math.cos(a - c.a))) < 1.15 / r + 0.13)) continue;
      out.push({ r, a, phase: (i % 2) * Math.PI + row * 1.1, coat: (i + row * 2) % 4 });
    }
  });
  return out;
}

/** obsazení koně v otevírací době: jede zhruba polovina, tři děti na jednoho dospělého; `null` = volný */
export function horseRider(i: number): 'child' | 'adult' | null { return [0, 1, 4, 6].includes(i % 9) || i % 9 === 7 && i > 9 ? (i % 4 === 1 ? 'adult' : 'child') : null; }

/** výška sedla nad podlahou v klidu a zdvih klikového hřídele (m) */
export const SADDLE_Y = 1.2;
export const STROKE = 0.19;
/** otáček kliky na otáčku kolotoče: sousední koně se zvedají proti sobě */
export const CRANKS = 5;

/** výška sedla nad zemí při natočení `turn` */
export const saddleHeight = (m: Mount, turn: number): number => CAROUSEL.floorY + SADDLE_Y + STROKE * Math.sin(turn * CRANKS + m.phase);

/** matice místa `r`, `a` ve výšce `y`: +z po směru jízdy (proti směru hodinových ručiček shora), +x ke středu */
export function placeAt(r: number, a: number, y: number, out: THREE.Matrix4): THREE.Matrix4 {
  return out.makeRotationY(a + Math.PI).setPosition(Math.cos(a) * r, y, -Math.sin(a) * r);
}

const polar = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, -Math.sin(a) * r];
const GOLD = '#d9a93f', CREAM = '#f4ead0', RED = '#b3242e', TEAL = '#1f6f78', NIGHT = '#27406f';
const WOOD = ['#8a5a34', '#7c4f2c', '#96673e'];

/** žárovka: `i` určuje fázi běžícího světla */
function bulb(c: Carver, at: V3, i: number, detail: CarouselDetail): void {
  const r = 0.042, finish = FINISH.bulb + (i % 3) * 0.25;
  if (detail === 2) c.ball(at, [r, r, r], '#ffdf9a', finish, 7, 5);
  else c.solid(new THREE.OctahedronGeometry(r * 1.15), new THREE.Matrix4().setPosition(...at), '#ffdf9a', finish);
}

/** otáčivá část bez koní a kočárků */
export function carouselBody(detail: CarouselDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, k = CAROUSEL, gold = FINISH.gold, lacquer = FINISH.lacquer;
  const step = (Math.PI * 2) / WEDGES;

  // prkenná podlaha: vějíř prken od středu, v Ultra se spárami, dole bok
  const planks = fine ? 96 : 48, pa = (Math.PI * 2) / planks, gap = fine ? 0.006 : 0;
  for (let i = 0; i < planks; i++) {
    const a0 = i * pa, a1 = a0 + pa, inner = k.drumR - 0.05, mid = 4.95;
    const rows: [number, number][] = fine ? [[inner, mid], [mid + 0.012, k.floorR - 0.1]] : [[inner, k.floorR - 0.1]];
    rows.forEach(([r0, r1], row) => c.mesh([polar(r0, a0 + gap / r0, k.floorY), polar(r1, a0 + gap / r1, k.floorY), polar(r1, a1 - gap / r1, k.floorY), polar(r0, a1 - gap / r0, k.floorY)].map((p) => new THREE.Vector3(...p)),
      [0, 1, 2, 0, 2, 3], WOOD[(i * 7 + row * 2) % 3], FINISH.matte));
  }
  const ring = (n: number, rows: readonly (readonly [number, number])[], paint: string, finish: number, twoSided = false) =>
    c.patch(n, rows.length - 1, (u, w) => { const [r, y] = rows[Math.round(w * (rows.length - 1))]; return polar(r, u * Math.PI * 2, y); }, paint, finish, twoSided);
  if (fine) ring(48, [[k.drumR, k.floorY - 0.012], [k.floorR, k.floorY - 0.012]].reverse() as [number, number][], '#2a1a10', FINISH.matte);
  const round = fine ? 72 : WEDGES;
  ring(round, [[k.floorR - 0.1, k.floorY + 0.004], [k.floorR, k.floorY + 0.004]].reverse() as [number, number][], GOLD, gold);
  ring(round, [[k.floorR, k.floorY - 0.32], [k.floorR, k.floorY + 0.004]], RED, lacquer);

  // střed: dvanáct polí, zrcadla a malovaná pole střídavě, zlaté lišty
  const sides = 12, sa = (Math.PI * 2) / sides, width = 2 * k.drumR * Math.tan(sa / 2);
  for (let i = 0; i < sides; i++) {
    const a = (i + 0.5) * sa, turn = a + Math.PI / 2, mirrorField = i % 2 === 0;
    const at = (out: number, y: number, along = 0): V3 => {
      const p = polar(k.drumR + out, a, y);
      return [p[0] - Math.sin(a) * along, y, p[2] - Math.cos(a) * along];
    };
    const plate = (w: number, y0: number, y1: number, out: number, paint: string, finish: number) =>
      c.mesh([at(out, y0, -w / 2), at(out, y0, w / 2), at(out, y1, w / 2), at(out, y1, -w / 2)].map((p) => new THREE.Vector3(...p)), [0, 1, 2, 0, 2, 3], paint, finish);
    plate(width, k.floorY, 1.05, 0.02, RED, lacquer);
    plate(width, 1.05, 3.65, 0, mirrorField ? CREAM : TEAL, lacquer);
    plate(width, 3.65, k.ceilY + 0.15, 0.02, i % 2 ? RED : NIGHT, lacquer);
    if (mirrorField) {
      // zrcadlo s obloukem nahoře
      const pts = [at(0.03, 1.2, -0.27), at(0.03, 1.2, 0.27), at(0.03, 3.05, 0.27)], n = fine ? 12 : 4;
      for (let j = 1; j <= n; j++) { const b = (j / n) * Math.PI; pts.push(at(0.03, 3.05 + Math.sin(b) * 0.4, Math.cos(b) * 0.27)); }
      const tris: number[] = [];
      for (let j = 1; j + 1 < pts.length; j++) tris.push(0, j, j + 1);
      c.mesh(pts.map((p) => new THREE.Vector3(...p)), tris, '#c4d2da', FINISH.mirror);
      c.wire([...pts, pts[0]], 0.028, { sides: fine ? 6 : 3, paint: GOLD, finish: gold });
    } else {
      // malované pole: medailon krajiny v ozdobném rámu
      const n = fine ? 28 : 8, oval = (s: number, out: number) => Array.from({ length: n }, (_, j) => { const b = (j / n) * Math.PI * 2; return at(out, 2.35 + Math.sin(b) * 0.62 * s, Math.cos(b) * 0.25 * s); });
      const pts = [at(0.02, 2.35), ...oval(1, 0.02)], tris: number[] = [], sky = new THREE.Color('#a9cbd6'), hill = new THREE.Color('#5f7d3e'), sun = new THREE.Color('#e7c98a');
      for (let j = 1; j <= n; j++) tris.push(0, j, 1 + (j % n));
      c.mesh(pts.map((p) => new THREE.Vector3(...p)), tris, (_x, y) => (y < 2.2 ? hill : y < 2.45 ? sun : sky).clone(), lacquer);
      const frame = oval(1, 0.03); c.wire([...frame, frame[0]], 0.026, { sides: fine ? 6 : 3, paint: GOLD, finish: gold });
      if (fine) for (const [y, s] of [[1.35, 1], [3.35, -1]] as const) for (const d of [-1, 1]) c.wire([at(0.03, y, d * 0.03), at(0.03, y + s * 0.13, d * 0.17), at(0.03, y + s * 0.02, d * 0.27), at(0.03, y - s * 0.07, d * 0.2), at(0.03, y - s * 0.01, d * 0.14)], 0.014, { sub: 4, sides: 5, paint: GOLD, finish: gold });
    }
    for (const y of [1.05, 3.65]) c.box(at(0.04, y), [width + 0.03, 0.08, 0.08], GOLD, gold, turn);
    const corner = polar(k.drumR / Math.cos(sa / 2) + 0.01, i * sa, 0);
    c.box([corner[0], (k.floorY + k.ceilY) / 2, corner[2]], [0.07, k.ceilY - k.floorY, 0.07], GOLD, gold, i * sa);
    for (let j = 0; j < (fine ? 9 : 5); j++) bulb(c, [corner[0] * 1.03, 1.25 + j * (2.3 / (fine ? 8 : 4)), corner[2] * 1.03], i + j, detail);
  }

  // střecha: barevné klíny s mírným prohnutím, v Ultra lem na každém hřebenu
  const profile: [number, number][] = [[k.rimR + 0.06, k.crownY], [5.1, 5.42], [2.7, 6.1], [0.35, k.topY]];
  const cloth = ['#c42a34', CREAM];
  for (let i = 0; i < WEDGES; i++) {
    const a0 = i * step, seg = fine ? 4 : 1, sag = (u: number) => (fine ? 0.045 * Math.sin(Math.PI * u) : 0);
    c.patch(seg, profile.length - 1, (u, w) => { const [r, y] = profile[Math.round(w * (profile.length - 1))]; return polar(r, a0 + u * step, y - sag(u) * Math.min(1, r / 5)); }, cloth[i % 2], FINISH.matte);
    if (fine) c.wire(profile.map(([r, y]) => polar(r, a0, y + 0.012)), 0.02, { sides: 5, paint: GOLD, finish: gold });

    // strop: světlá plachta a nosná žebra
    c.patch(1, 1, (u, w) => polar(w ? k.rimR : k.drumR, a0 + u * step, w ? k.rimY + 0.12 : k.ceilY), i % 2 ? '#f1e3c0' : '#e9d3a4', FINISH.matte);

    // obruba: malované pole mezi zlatými lištami, nahoře vyřezávaný štítek
    const a = a0 + step / 2, half = (k.rimR * Math.tan(step / 2)), dir = (r: number, along: number, y: number): V3 => { const p = polar(r, a, y); return [p[0] - Math.sin(a) * along, y, p[2] - Math.cos(a) * along]; };
    const flat = (pts: V3[], paint: string, finish: number) => { const tris: number[] = []; for (let j = 1; j + 1 < pts.length; j++) tris.push(0, j, j + 1); c.mesh(pts.map((p) => new THREE.Vector3(...p)), tris, paint, finish); };
    flat([dir(k.rimR, -half, k.rimY), dir(k.rimR, half, k.rimY), dir(k.rimR, half, k.crownY), dir(k.rimR, -half, k.crownY)], i % 2 ? TEAL : CREAM, lacquer);
    flat([dir(k.rimR - 0.04, half, k.rimY), dir(k.rimR - 0.04, -half, k.rimY), dir(k.rimR - 0.04, -half, k.crownY), dir(k.rimR - 0.04, half, k.crownY)], '#e2c78c', FINISH.matte);
    for (const y of [k.rimY, k.crownY]) c.box(dir(k.rimR + 0.02, 0, y), [half * 2 + 0.02, 0.07, 0.09], GOLD, gold, a + Math.PI / 2);
    const n = fine ? 20 : 8, oval = Array.from({ length: n }, (_, j) => { const b = (j / n) * Math.PI * 2; return dir(k.rimR + 0.02, Math.cos(b) * 0.42, (k.rimY + k.crownY) / 2 + Math.sin(b) * 0.21); });
    flat(oval, i % 2 ? '#c4d2da' : [RED, NIGHT][(i / 2) % 2], i % 2 ? FINISH.mirror : lacquer);
    if (fine) {
      c.wire([...oval, oval[0]], 0.02, { sides: 5, paint: GOLD, finish: gold });
      for (const d of [-1, 1]) c.wire([dir(k.rimR + 0.03, d * 0.5, 4.65), dir(k.rimR + 0.03, d * 0.72, 4.8), dir(k.rimR + 0.03, d * 0.82, 4.65), dir(k.rimR + 0.03, d * 0.74, 4.55), dir(k.rimR + 0.03, d * 0.68, 4.63)], 0.015, { sub: 4, sides: 5, paint: i % 2 ? GOLD : '#b88a2c', finish: gold });
    }
    const crest: V3[] = [], cn = fine ? 10 : 4;
    for (let j = 0; j <= cn; j++) { const b = (j / cn) * Math.PI; crest.push(dir(k.rimR + 0.03, Math.cos(b) * half * 0.8, k.crownY + Math.sin(b) * 0.3)); }
    flat(crest, i % 2 ? RED : TEAL, lacquer); flat([...crest].reverse(), '#e2c78c', FINISH.matte);
    if (fine) { c.wire(crest, 0.022, { sides: 5, paint: GOLD, finish: gold }); c.ball(dir(k.rimR + 0.05, 0, k.crownY + 0.13), [0.06, 0.06, 0.06], GOLD, gold, 8, 6); }

    // vlnitý volán: zuby ve dvou barvách, látka se vlní ven a dovnitř
    const cuts = fine ? 16 : 6;
    for (let h = 0; h < 2; h++) {
      const w0 = a0 + (h * step) / 2, drop = (u: number) => k.rimY - 0.2 - 0.17 * Math.sin(Math.PI * u), wave = (u: number) => k.rimR + 0.05 + 0.045 * Math.sin(u * Math.PI * 4);
      c.patch(cuts, 1, (u, w) => polar(w ? k.rimR + 0.03 : wave(u), w0 + (u * step) / 2, w ? k.rimY - 0.02 : drop(u)), h ? CREAM : '#c42a34', FINISH.matte, true);
      if (fine) c.wire(Array.from({ length: cuts + 1 }, (_, j) => polar(wave(j / cuts), w0 + ((j / cuts) * step) / 2, drop(j / cuts))), 0.013, { sides: 4, paint: GOLD, finish: gold });
    }
    const rim = fine ? 4 : 3;
    for (let j = 0; j < rim; j++) bulb(c, polar(k.rimR + 0.1, a0 + ((j + 0.5) / rim) * step, k.rimY), i * rim + j, detail);
    if (fine) for (let j = 0; j < 3; j++) bulb(c, polar(k.rimR + 0.1, a0 + ((j + 0.5) / 3) * step, k.crownY), i * 3 + j, detail);
  }
  c.solid(new THREE.ConeGeometry(0.42, 0.5, fine ? 16 : 8), new THREE.Matrix4().setPosition(0, k.topY + 0.13, 0), GOLD, gold);
  c.ball([0, k.topY + 0.5, 0], [0.2, 0.2, 0.2], GOLD, gold, fine ? 14 : 8, fine ? 10 : 6);

  // žebra stropu s girlandou žárovek
  for (let i = 0; i < RIBS; i++) {
    const a = (i / RIBS) * Math.PI * 2, len = k.rimR - k.drumR, mid = (k.rimR + k.drumR) / 2, tilt = Math.atan2(k.ceilY - k.rimY - 0.12, len);
    const p = polar(mid, a, (k.ceilY + k.rimY + 0.12) / 2 - 0.05);
    c.solid(new THREE.BoxGeometry(len, 0.12, 0.1), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, a, -tilt, 'YXZ')).setPosition(...p), RED, lacquer);
    const count = fine ? 9 : 4;
    for (let j = 0; j < count; j++) { const r = k.drumR + 0.5 + (j / (count - 1)) * (len - 1); bulb(c, polar(r, a, k.ceilY - ((r - k.drumR) / len) * (k.ceilY - k.rimY - 0.12) - 0.15), i + j, detail); }
  }

  // tyče koní: mosaz, v Ultra kroucená
  for (const m of mounts()) {
    const q = new THREE.Vector3(0, 0, POLE_Z).applyMatrix4(placeAt(m.r, m.a, 0, new THREE.Matrix4()));
    const top = k.ceilY - ((Math.hypot(q.x, q.z) - k.drumR) / (k.rimR - k.drumR)) * (k.ceilY - k.rimY - 0.12);
    if (!fine) { c.solid(new THREE.CylinderGeometry(0.03, 0.03, top - k.floorY, 5, 1, true), new THREE.Matrix4().setPosition(q.x, (top + k.floorY) / 2, q.z), GOLD, gold); continue; }
    const rows = 44, n = 9;
    c.patch(n, rows, (u, w) => { const y = k.floorY + w * (top - k.floorY), a = u * Math.PI * 2, r = 0.027 + 0.004 * Math.cos(3 * (a - y * 14)); return [q.x + Math.cos(a) * r, y, q.z - Math.sin(a) * r]; }, GOLD, gold);
    c.solid(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 12), new THREE.Matrix4().setPosition(q.x, k.floorY + 0.025, q.z), GOLD, gold);
  }
  return c.build();
}

/** pevný dřevěný schod kolem podlahy; sukně pod ním zakryje nerovnou zem */
export function carouselStep(detail: CarouselDetail): THREE.BufferGeometry {
  const c = new Carver(), n = detail === 2 ? 72 : 36, k = CAROUSEL, a = (Math.PI * 2) / n;
  // tma pod spárami prken
  if (detail === 2) c.patch(n, 1, (u, w) => polar(w ? k.floorR - 0.04 : k.stepR, u * Math.PI * 2, k.stepY - 0.012), '#2a1a10', FINISH.matte);
  for (let i = 0; i < n; i++) {
    const [r0, r1] = [k.floorR - 0.04, k.stepR], g = detail === 2 ? 0.0006 : 0;
    c.mesh([polar(r0, i * a + g, k.stepY), polar(r1, i * a + g, k.stepY), polar(r1, (i + 1) * a - g, k.stepY), polar(r0, (i + 1) * a - g, k.stepY)].map((p) => new THREE.Vector3(...p)), [0, 1, 2, 0, 2, 3], WOOD[(i * 5) % 3], FINISH.matte);
  }
  c.patch(n, 1, (u, w) => polar(k.stepR, u * Math.PI * 2, w ? k.stepY : k.stepY - 0.045), GOLD, FINISH.gold);
  c.patch(n, 1, (u, w) => polar(k.stepR - 0.015, u * Math.PI * 2, w ? k.stepY - 0.04 : -0.45), '#5a3a22', FINISH.matte);
  return c.build();
}

/** dvousedadlový kočárek: vyřezávané bočnice, lavice s polstrováním a rohož; počátek na podlaze, +z po směru jízdy */
export function chariotGeometry(detail: CarouselDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, gold = FINISH.gold, lacquer = FINISH.lacquer, half = 0.62;
  // obrys bočnice: vpředu stočený krk, vzadu vysoké opěradlo
  const outline: [number, number][] = [[-0.86, 0.12], [0.62, 0.12], [0.86, 0.3], [0.98, 0.62], [0.96, 0.95], [0.8, 1.08], [0.68, 0.98], [0.7, 0.84], [0.62, 0.62], [0.36, 0.52], [0.02, 0.58], [-0.24, 0.8], [-0.46, 1.14], [-0.72, 1.3], [-0.95, 1.16], [-0.98, 0.7]];
  const curve = new THREE.CatmullRomCurve3(outline.map(([z, y]) => new THREE.Vector3(0, y, z)), true, 'centripetal');
  const edge = fine ? curve.getPoints(64).slice(0, -1) : outline.map(([z, y]) => new THREE.Vector3(0, y, z));
  const shape = THREE.ShapeUtils.triangulateShape(edge.map((p) => new THREE.Vector2(p.z, p.y)), []);
  for (const s of [-1, 1]) {
    for (const out of [1, -1]) {
      const x = s * (half + out * 0.022), flip = (s * out > 0) !== (THREE.ShapeUtils.isClockWise(edge.map((p) => new THREE.Vector2(p.z, p.y))));
      c.mesh(edge.map((p) => new THREE.Vector3(x, p.y, p.z)), shape.flatMap(([a, b, d]) => (flip ? [a, d, b] : [a, b, d])), out > 0 ? '#1f5f8a' : CREAM, lacquer);
    }
    const loop = edge.map((p): V3 => [s * half, p.y, p.z]);
    c.wire([...loop, loop[0], loop[1]], 0.035, { sides: fine ? 7 : 3, paint: GOLD, finish: gold });
    if (fine) {
      const x = s * (half + 0.035);
      c.wire([[x, 0.3, 0.5], [x, 0.42, 0.2], [x, 0.3, -0.1], [x, 0.44, -0.4], [x, 0.72, -0.62], [x, 0.98, -0.66], [x, 0.9, -0.5], [x, 0.8, -0.58]], 0.018, { sides: 6, sub: 5, paint: GOLD, finish: gold });
      for (const [y, z] of [[0.3, -0.62], [0.55, 0.78], [1.1, -0.74]] as const) { c.ball([x, y, z], [0.02, 0.075, 0.075], RED, lacquer, 14, 8); for (let j = 0; j < 8; j++) { const b = (j / 8) * Math.PI * 2; c.ball([x, y + Math.sin(b) * 0.095, z + Math.cos(b) * 0.095], [0.014, 0.022, 0.022], GOLD, gold, 6, 4); } }
    }
  }
  c.box([0, 0.12, -0.02], [half * 2, 0.06, 1.66], '#7c4f2c', FINISH.matte);
  c.box([0, 0.32, -0.55], [half * 2 - 0.05, 0.36, 0.5], '#6d2434', lacquer);
  c.box([0, 0.36, 0.76], [half * 2 - 0.05, 0.5, 0.05], '#1f5f8a', lacquer, 0, 0.25);
  // polstr sedáku a opěradla
  for (const s of fine ? [-1, 1] : [0]) {
    const w = fine ? 0.28 : 0.57, x = s * 0.29;
    c.ball([x, 0.52, -0.52], [w, 0.075, 0.27], RED, FINISH.matte, fine ? 16 : 8, fine ? 8 : 4);
    c.solid(new THREE.SphereGeometry(1, fine ? 16 : 8, fine ? 8 : 4), new THREE.Matrix4().makeRotationX(-0.16).scale(new THREE.Vector3(w, 0.36, 0.075)).setPosition(x, 0.86, -0.77), RED, FINISH.matte);
  }
  return c.build();
}
