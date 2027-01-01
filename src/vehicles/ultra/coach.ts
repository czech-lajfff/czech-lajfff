// Vozy MHD Ultra: články tramvají, autobusy, trolejbusy a vlaky z hladkého pole (stejná stavebnice jako osobní auta).
// Článek má střed v počátku, předek +z, výšky od temene kolejnice nebo vozovky. Obecné tvary vozů MHD bez
// značek výrobců a dopravců. Čistá logika bez DOM, počítá ji worker.
import * as THREE from 'three';
import { roundRect, smax, Surface, type Field3, type Patch } from './meshCutter';
import { MAT, Parts, wheelParts, type MatId } from './parts';
import { POLE_BOX } from './standGrip';
import { hasTramDesk, tramDesk } from './tramDesk';

export type CoachLevel = 'near' | 'mid' | 'far';
interface Quality { around: number; step: number; cap: number; fine: boolean; bare: boolean; wheel: number }
const QUALITY: Record<CoachLevel, Quality> = {
  near: { around: 56, step: 0.55, cap: 22, fine: true, bare: false, wheel: 56 },
  mid: { around: 28, step: 1.6, cap: 11, fine: false, bare: false, wheel: 14 },
  far: { around: 16, step: 4, cap: 6, fine: false, bare: true, wheel: 8 },
};

/** čelo: délka, sklon a prohnutí; `sign` = místo cedule linky [y, z od středu článku] */
export interface Nose {
  /** ustoupení čelního skla na jeho výšce (m), prohnutí v půdorysu (x² a x⁶) a brady pod pasem */
  rake: number; bulge: number; corner: number; chin: number;
  /** čelní okno: spodní a horní hrana, vzdálenost od boku */
  screen: readonly [number, number, number];
  lamps: 'round' | 'slim' | 'box' | 'line' | 'column'; mask?: MatId; tail?: boolean; mirrors?: boolean;
  /** stěrače u spodní hrany skla, aby nezasáhly do výhledu řidiče */ parked?: boolean;
  /** výška středu cedule linky a její šířka */ sign?: number; signW?: number;
}
export interface Door { z: number; w: number; side: -1 | 0 | 1 }
export interface CoachSpec {
  half: number; w: number; floor: number; sill: number; belt: number; top: number; roof: number; edge: number; tumble: number;
  front?: Nose; rear?: Nose;
  /** lak kabiny a čela mezi pásem a střechou; bez něj tam pokračuje `mid` a kolem cedule je tmavý štít */ cab?: MatId;
  /** úsporné díly (řidší žebrování, v dálce celá křídla dveří), aby vůz nepřidal trojúhelníky; tmavý kryt střechy */ thrift?: boolean;
  /** délka poloviny měchu na předním a zadním konci */ joint?: readonly [number, number];
  doors: readonly Door[]; look: 'retro' | 'band' | 'wood'; pane: number;
  /** laky odspodu: skříň, linka pod okny (výška), sloupky, horní pás, střecha */
  low: MatId; stripe?: readonly [MatId, number]; mid: MatId; high: MatId; roofMat: MatId;
  bogies?: readonly number[]; axles?: readonly (readonly [number, boolean])[];
  gear?: readonly (readonly [number, number, number, number])[];
  pantograph?: { z: number; elbow: number; height: number }; booms?: 'up' | 'down'; pole?: number;
  /** druhé patro: podlaha, spodní a horní hrana oken */ deck?: readonly [number, number, number];
  seats: MatId; frames?: readonly (readonly [MatId, number, number])[];
}

/** posun křídla dveří při otevření (ven, nahoru, podél vozu; m): `l` = křídlo vpředu (1) nebo vzadu (−1). U čela by trčelo
 *  před zaoblený roh vozu, proto zajede na druhou stranu a složí se vně přes druhé křídlo. */
export function leafSlide(c: CoachSpec, d: Door, l: -1 | 1): readonly [number, number, number] {
  const nose = l > 0 ? c.front : c.rear, free = c.half - l * d.z - d.w * 0.97;
  return nose && free < nose.rake + nose.bulge + nose.corner ? [0.09, 0, -l * d.w * 0.97] : [0.05, 0, l * d.w * 0.47];
}

/** sedadla článku: podle nich sedí cestující; `all` = i druhá sedadla dvojic a horní patro, jinak jen řada u oken */
export function coachSeats(c: CoachSpec, all = false): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [], a = -c.half + (c.rear ? 1.15 : 0.55), b = c.half - (c.front ? 2.0 : 0.55);
  for (const x of [0.77, -0.77]) for (let z = b; z >= a; z -= 0.82) {
    const s = Math.sign(x);
    if (c.doors.some((d) => (d.side === 0 || d.side === s) && Math.abs(d.z - z) < d.w / 2 + 0.42)) continue;
    out.push({ x, y: c.floor, z });
    if (!all) continue;
    if (c.deck && Math.abs(z) < c.half - 3.4) out.push({ x, y: c.deck[0], z });
    if (c.w > 2.7 || c.deck) out.push({ x: x - s * 0.46, y: c.floor, z });
  }
  return out;
}

/** osa sedadla řidiče: v tramvaji a ve vlaku uprostřed, v autobusu a trolejbusu vlevo, vedle předních dveří */
export const driverX = (c: CoachSpec): number => c.axles ? 0.55 : 0;

/** místa k stání: `order` 0–1 u dveří a tyčí, od 1 výš v uličce; `turn` = natočení (rad) vůči vozu */
export function coachStands(c: CoachSpec): { x: number; z: number; turn: number; order: number }[] {
  const out: { x: number; z: number; turn: number; order: number }[] = [], a = -c.half + (c.rear ? 1.0 : 0.3), b = c.half - (c.front ? 2.0 : 0.3);
  const seats = coachSeats(c, true).filter((p) => p.y === c.floor);
  const put = (x: number, z: number, turn: number, order: number) => {
    if (z > a && z < b && seats.every((p) => Math.hypot(p.x - x, p.z - z) > 0.45) && out.every((p) => Math.hypot(p.x - x, p.z - z) > 0.5)) out.push({ x, z, turn, order });
  };
  for (const [i, d] of c.doors.entries()) {
    const s = d.side || -1, q = i / 100;
    // naproti dveřím, u tyčí po stranách a uprostřed plošiny
    put(-s * 0.55, d.z - 0.3, s * 1.4, q); put(s * 0.5, d.z + d.w / 2 - 0.1, s * 2.4, 0.2 + q); put(-s * 0.05, d.z - 0.45, 0.5, 0.4 + q);
    put(s * 0.5, d.z - d.w / 2 + 0.1, s * 0.6, 0.6 + q); put(-s * 0.1, d.z + 0.35, -s * 1.9, 0.8 + q);
  }
  if (c.w < 2.7) for (let z = b - 0.3, i = 0; z > a; z -= 0.72, i++) put(i % 2 ? 0.14 : -0.14, z, [0.3, 1.5, -1.3, 2.9][i % 4], 1 + ((i * 0.618) % 1));
  return out;
}

/** závěsná držadla na podélných madlech; nad místy k stání chybí, aby lidem nevisela v obličeji */
export function coachGrips(c: CoachSpec): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [], a = -c.half + (c.rear ? 0.95 : 0.02), b = c.half - (c.front ? 2.6 : 0.62), stands = coachStands(c);
  if (c.look !== 'wood' && !c.deck) for (const s of [-1, 1]) for (let z = a + 0.7; z < b; z += 0.62) {
    const x = s * (c.w / 2 - 0.45);
    if (stands.every((p) => Math.hypot(p.x - x, p.z - z) >= 0.34)) out.push({ x, z });
  }
  return out;
}

export function coach(c: CoachSpec, level: CoachLevel): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; wheel?: THREE.BufferGeometry; /** jízdní páka kolem kloubu */ lever?: ReturnType<typeof tramDesk> } {
  const q = QUALITY[level], { fine, bare } = q, P = new Parts(), S = new Surface();
  const hw = c.w / 2, axis = (c.sill + c.roof) / 2;
  const nose = (n: Nose, dir: 1 | -1): Field3 => (x, y, z) => {
    // plynulý přechod mezi maskou a sklem, ostrý zlom by se v síti zobrazil zubatě
    const t0 = (y - n.screen[0]) / (c.roof - n.screen[0]), t = (t0 + Math.sqrt(t0 * t0 + 0.006)) / 2 - 0.0387 * Math.exp(-t0 * t0 * 60);
    const lean = n.rake * Math.max(0, t) * (0.72 + 0.28 * t) + n.chin * Math.min(0, t0) ** 2;
    return dir * z - c.half + n.bulge * x * x + n.corner * (x / hw) ** 6 + lean;
  };
  const F = c.front && nose(c.front, 1), B = c.rear && nose(c.rear, -1);
  const field: Field3 = (x, y, z) => {
    const over = Math.max(0, y - c.belt), side = Math.abs(x) - hw + c.tumble * (over / (c.roof - c.belt)) ** 1.6 + 0.02 * Math.max(0, (c.belt - y) / (c.belt - c.sill)) ** 3;
    let f = smax(side, y - c.roof + 0.07 * (x / hw) ** 2, c.edge);
    f = smax(f, c.sill - y, 0.06);
    if (F) f = smax(f, F(x, y, z), 0.22);
    if (B) f = smax(f, B(x, y, z), 0.22);
    return f;
  };
  const trace = (o: readonly number[], d: readonly number[], far: number): number => {
    let t = far;
    while (t > 0 && field(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) > 0) t -= 0.08;
    let a = Math.max(0, t), b = Math.min(far, t + 0.08);
    for (let i = 0; i < 13; i++) { const m = (a + b) / 2; if (field(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) > 0) b = m; else a = m; }
    return (a + b) / 2;
  };
  const normal = (x: number, y: number, z: number): [number, number, number] => {
    const e = 0.004, n: [number, number, number] = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)];
    const l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  // ---------- povrch: řezy napříč, na čelech vějíř ----------
  const inset = 1.05, z0 = -c.half + (B ? inset : 0), z1 = c.half - (F ? inset : 0), along = Math.max(1, Math.round((z1 - z0) / q.step)), rows: number[][] = [];
  const row = (z: number, phi: number): number[] => {
    const cp = Math.cos(phi), sp = Math.sin(phi), out: number[] = [], pole = Math.abs(phi) > Math.PI / 2 - 1e-6;
    for (let k = 0; k <= q.around; k++) {
      if (pole && k) { out.push(out[0]); continue; }
      // víc paprsků k rohům střechy a prahu
      const th = (k / q.around - 0.5) * Math.PI, d = [pole || k === 0 || k === q.around ? 0 : Math.cos(th) * cp, pole ? 0 : Math.sin(th) * cp, sp];
      const t = trace([0, axis, z], d, 3.2), x = d[0] * t, y = axis + d[1] * t, zz = z + d[2] * t, n = normal(x, y, zz);
      if (!d[0]) { n[0] = 0; const l = Math.hypot(n[1], n[2]) || 1; n[1] /= l; n[2] /= l; }
      out.push(S.vertex(x, y, zz, ...n));
    }
    return out;
  };
  if (B) for (let i = q.cap; i > 0; i--) rows.push(row(z0, -i / q.cap * Math.PI / 2));
  for (let i = 0; i <= along; i++) rows.push(row(z0 + (z1 - z0) * i / along, 0));
  if (F) for (let i = 1; i <= q.cap; i++) rows.push(row(z1, i / q.cap * Math.PI / 2));
  let paint: Patch = [];
  for (let i = 1; i < rows.length; i++) for (let k = 0; k < q.around; k++) {
    const [a, b, d, e] = [rows[i - 1][k], rows[i - 1][k + 1], rows[i][k + 1], rows[i][k]];
    for (const t of [[a, b, d], [a, d, e]]) if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) paint.push(t[0], t[1], t[2]);
  }
  if (fine) paint = S.sharpen(paint, field, 0.992, 0.035);
  const near = (p: Patch, f: Field3, size: number) => (fine ? S.refine(p, f, size) : p);
  /** průnik podmínek po jedné: řez rovinou je přesný i na velkých trojúhelnících */
  const slice = (p: Patch, planes: readonly Field3[]): [Patch, Patch] => {
    let inside: Patch = [], outside: Patch = [];
    // trojúhelník celý za některou rovinou se nedělí, jinak by každé okno rozřezalo bok po celé výšce
    for (let t = 0; t < p.length; t += 3) {
      const tri = [p[t], p[t + 1], p[t + 2]], off = planes.some((f) => tri.every((i) => f(S.pos[i * 3], S.pos[i * 3 + 1], S.pos[i * 3 + 2]) > -1e-5));
      (off ? outside : inside).push(...tri);
    }
    for (const f of planes) { const [keep, off] = S.cut(inside, f); inside = keep; outside = outside.concat(off); }
    return [inside, outside];
  };
  /**
   * Výřez obdélníku se zaoblenými rohy (střed, poloviční rozměry, poloměr) v průmětu na bok (`zy`) nebo čelo (`xy`).
   * Zblízka řeže přesné pole `f` na zjemněné síti. Vzdálené úrovně mají trojúhelníky větší než okno a pole by na nich
   * nechalo jen cípy, proto řežou rovinami a oblouk nahradí zkosený roh.
   */
  const carve = (p: Patch, f: Field3, size: number, [u, v, h, k, r]: readonly [number, number, number, number, number], on: 'zy' | 'xy' = 'zy', reach?: Field3): [Patch, Patch] => {
    if (fine) return S.cut(near(p, f, size), f);
    const a = (x: number, z: number) => (on === 'zy' ? z : x) - u, planes: Field3[] = reach ? [reach] : [], bevel = h + k - r * 0.586;
    planes.push((x, _y, z) => a(x, z) - h, (x, _y, z) => -a(x, z) - h, (_x, y) => y - v - k, (_x, y) => v - y - k);
    if (r > (bare ? 0.15 : 0.08)) for (const i of [-1, 1]) for (const j of [-1, 1]) planes.push((x, y, z) => i * a(x, z) + j * (y - v) - bevel);
    return slice(p, planes);
  };
  const hitZ = (x: number, y: number, dir: 1 | -1) => { const o = dir * (c.half - 1.4); return o + dir * trace([x, y, o], [0, 0, dir], 1.7); };
  const hitX = (y: number, z: number) => trace([0, y, z], [1, 0, 0], 2);
  const [under, shell] = S.cut(paint, (_x, y) => y - c.sill - 0.035);
  P.patch(S, under, MAT.UNDER); paint = shell;

  // ---------- čelní skla ----------
  const faces: [Nose, 1 | -1][] = [];
  if (c.front) faces.push([c.front, 1]);
  if (c.rear) faces.push([c.rear, -1]);
  for (const [n, dir] of faces) {
    const [ya, yb, gap] = n.screen, reach = c.half - 1.0;
    const rect = [0, (ya + yb) / 2, hw - gap, (yb - ya) / 2, c.look === 'retro' ? 0.2 : 0.12] as const, pane = roundRect(...rect), front: Field3 = (_x, _y, z) => reach - dir * z;
    const zone: Field3 = (x, y, z) => smax(pane(x, y), reach - dir * z, 0.05);
    if (n.sign && !n.tail && c.look !== 'retro' && c.cab === undefined) {
      // tmavý štít s cedulí navazuje na sklo
      const plate = [0, (ya + n.sign) / 2 + 0.14, hw - gap + 0.03, (n.sign - ya) / 2 + 0.17, 0.14] as const, shield: Field3 = (x, y, z) => Math.max(roundRect(...plate)(x, y), reach - dir * z);
      const [dark, rest] = carve(paint, shield, 0.09, plate, 'xy', front);
      paint = rest;
      const [win, frame] = carve(dark, zone, 0.09, rect, 'xy', front);
      P.patch(S, frame, MAT.GLOSS); face(win);
    } else {
      const [win, rest] = carve(paint, zone, 0.07, rect, 'xy', front);
      paint = rest; face(win);
    }
    if (n.mask !== undefined) {
      const low = [0, (ya + c.sill) / 2, hw - 0.3, (ya - c.sill) / 2 - 0.12, 0.16] as const, mask: Field3 = (x, y, z) => Math.max(roundRect(...low)(x, y), reach - dir * z);
      const [m, rest] = carve(paint, mask, 0.08, low, 'xy', front);
      P.patch(S, m, n.mask); paint = rest;
    }
  }
  function face(win: Patch): void {
    const [n, dir] = faces.find(([, d]) => win.length && Math.sign(S.pos[win[0] * 3 + 2]) === d) ?? faces[0], [ya, yb, gap] = n.screen;
    const rect = [0, (ya + yb) / 2, hw - gap - 0.045, (yb - ya) / 2 - 0.045, c.look === 'retro' ? 0.17 : 0.1] as const, inner = roundRect(...rect), reach = c.half - 0.95;
    const f: Field3 = (x, y, z) => smax(inner(x, y), reach - dir * z, 0.05), [pane, frit] = fine ? S.cut(win, f) : carve(win, f, 0, rect, 'xy', (_x, _y, z) => reach - dir * z);
    P.patch(S, frit, MAT.FRIT);
    P.patch(S, pane, bare ? MAT.GLASS_DARK : MAT.GLASS, { window: dir > 0 ? 'front' : 'rear' }, true);
  }

  // ---------- boky: okna mezi dveřmi, každý bok zvlášť ----------
  const glassLow = c.belt, glassTop = c.top, end = (n: Nose | undefined, d: 1 | -1) => c.half * d - d * (n ? 1.02 + (n.rake > 0.45 ? 0.1 : 0) : 0.16);
  const zA = end(c.rear, -1), zB = end(c.front, 1);
  const region = (p: Patch, planes: readonly Field3[]): [Patch, Patch] => (fine ? S.cut(p, (x, y, z) => Math.max(...planes.map((f) => f(x, y, z)))) : slice(p, planes));
  const [sides, middle] = region(paint, [(x) => hw - 0.32 - x, (_x, _y, z) => zA - 0.3 - z, (_x, _y, z) => z - zB - 0.3, (_x, y) => y - c.top - 0.16]);
  const paints: [Patch, number][] = [[middle, 0]];
  const decks: [number, number][] = [[glassLow, glassTop]];
  if (c.deck) decks.push([c.deck[1], c.deck[2]]);
  let upper: Patch = [];
  if (c.deck) { const cut = region(paints[0][0], [(x) => hw - 0.55 - x, (_x, _y, z) => zA - z, (_x, _y, z) => z - zB, (_x, y) => c.deck![1] - 0.14 - y, (_x, y) => y - c.deck![2] - 0.12]); upper = cut[0]; paints[0][0] = cut[1]; }
  for (const s of [1, -1] as const) {
    let wall = sides;
    const doors = c.doors.filter((d) => d.side === 0 || d.side === s);
    for (const d of doors) {
      const top = Math.max(glassTop + 0.02, c.floor + 1.95), low = c.sill + 0.06, rect = [d.z, (low + top) / 2, d.w / 2, (top - low) / 2, 0.05] as const, box = roundRect(...rect);
      const f: Field3 = (_x, y, z) => box(z, y);
      const [leafs, rest] = carve(wall, f, 0.12, rect); wall = rest;
      // těsnění a mezera křídel jsou z dálky užší než bod obrazu
      const [inside, seal]: [Patch, Patch] = fine ? S.cut(leafs, (_x, y, z) => box(z, y) + 0.016) : bare || c.thrift ? [leafs, []] : carve(leafs, f, 0, [d.z, rect[1], rect[2] - 0.016, rect[3] - 0.016, 0]);
      P.patch(S, seal, MAT.GAP, {}, false, s);
      // křídla se při stání v zastávce vysunou a odjedou do stran
      for (const l of [-1, 1] as const) {
        const [leaf] = S.cut(inside, (_x, _y, z) => -l * (z - d.z) + (fine ? 0.006 : 0));
        const hole = [d.z + l * d.w / 4, (low + top) / 2 + 0.03, d.w / 4 - 0.055, (top - low) / 2 - 0.13, 0.05] as const, pane = roundRect(...hole), g: Field3 = (_x, y, z) => pane(z, y);
        // zdálky je rám křídla užší než bod obrazu
        const [glass, frame] = bare && c.thrift ? [leaf, [] as Patch] : carve(leaf, g, 0.14, hole), slide = s < 0 ? { slide: leafSlide(c, d, l) } : {};
        const flat = (floor: Patch) => ({ floor, walls: [] as Patch }), moved = fine ? S.inset(frame, 0.012) : flat(frame), panes = fine ? S.inset(glass, 0.016) : flat(glass);
        P.patch(S, moved.floor, c.look === 'band' ? MAT.GLOSS : c.high, slide, false, s); P.patch(S, moved.walls, MAT.GAP, slide, false, s);
        P.patch(S, panes.floor, bare ? MAT.GLASS_DARK : MAT.GLASS, { window: 'side', ...slide }, true, s);
      }
      if (!bare) P.box([0.09, 0.03, d.w - 0.05], [s * (hw - 0.07), low + 0.01, d.z], MAT.STEEL, { r: 0.008, seg: 1 });
    }
    const spans: [number, number][] = [];
    let from = zA;
    for (const d of [...doors].sort((a, b) => a.z - b.z)) { if (d.z - d.w / 2 - from > 0.5) spans.push([from, d.z - d.w / 2 - 0.09]); from = d.z + d.w / 2 + 0.09; }
    if (zB - from > 0.45) spans.push([from, zB]);
    for (const [k, [ya, yb]] of decks.entries()) {
      let area = k ? upper : wall;
      for (const [a, b] of k ? [[zA + 0.5, zB - 0.5]] : spans) {
        const n = Math.max(1, Math.round((b - a) / c.pane)), len = (b - a) / n;
        if (c.look === 'band') {
          const rect = [(a + b) / 2, (ya + yb) / 2, (b - a) / 2, (yb - ya) / 2 + 0.03, 0.07] as const, band = roundRect(...rect), f: Field3 = (_x, y, z) => band(z, y);
          const [strip, rest] = carve(area, f, 0.14, rect); area = rest;
          // z dálky je pás oken souvislý, sloupky mezi skly jsou užší než dva body obrazu
          if (bare) { P.patch(S, strip, MAT.GLASS_DARK, { window: 'side' }, true, s); continue; }
          let left = strip;
          for (let i = 0; i < n; i++) left = pane(left, a + len * (i + 0.5), len / 2 - 0.035, ya, yb, 0.05, s);
          P.patch(S, left, MAT.GLOSS, {}, false, s);
        } else for (let i = 0; i < n; i++) {
          const z = a + len * (i + 0.5), h = len / 2 - (c.look === 'wood' ? 0.07 : 0.085), rect = [z, (ya + yb) / 2, h, (yb - ya) / 2, c.look === 'wood' ? 0.05 : 0.11] as const, rim = roundRect(...rect), f: Field3 = (_x, y, zz) => rim(zz, y);
          const [win, rest] = carve(area, f, 0.1, rect); area = rest;
          if (bare) { P.patch(S, win, MAT.GLASS_DARK, { window: 'side' }, true, s); continue; }
          const left = pane(win, z, h - 0.022, ya + 0.022, yb - 0.022, c.look === 'wood' ? 0.04 : 0.09, s);
          P.patch(S, left, c.look === 'wood' ? MAT.WOOD : MAT.GAP, {}, false, s);
          // posuvné horní okénko
          if (fine) P.box([0.018, 0.022, h * 2 - 0.06], [s * (hitX(yb - (yb - ya) * 0.32, z) - 0.004), yb - (yb - ya) * 0.32, z], c.look === 'wood' ? MAT.WOOD : MAT.STEEL, { r: 0.005, seg: 1 });
        }
      }
      if (k) upperSide(area, s); else wall = area;
    }
    paints.push([wall, s]);
  }
  function upperSide(p: Patch, s: number): void { paints.push([p, s]); }
  function pane(p: Patch, z: number, h: number, ya: number, yb: number, r: number, s: 1 | -1): Patch {
    const rect = [z, (ya + yb) / 2, h, (yb - ya) / 2, r] as const, box = roundRect(...rect), f: Field3 = (_x, y, zz) => box(zz, y);
    const [win, rest] = carve(p, f, 0.09, rect), g = fine ? S.inset(win, 0.008) : { floor: win, walls: [] };
    P.patch(S, g.walls, MAT.GAP, {}, false, s);
    P.patch(S, g.floor, MAT.GLASS, { window: 'side' }, true, s);
    return rest;
  }

  // ---------- výřezy pro podvozky a kola, laky po výšce ----------
  const arches = [...(c.bogies ?? []).map((z) => [z, 1.18, Math.min(c.sill + (c.look === 'band' ? 0.1 : 0.2), c.floor < 0.5 ? c.floor - 0.02 : Infinity)]), ...(c.axles ?? []).map(([z]) => [z, 0.6, 1.08])];
  for (const [patch, side] of paints) {
    let p = patch;
    const put = (part: Patch, mat: MatId) => (side ? P.patch(S, part, mat, {}, false, side as 1 | -1) : P.patch(S, part, mat));
    for (const [z, half, y] of arches) {
      const f: Field3 = c.axles ? (x, yy, zz) => Math.max(Math.hypot(zz - z, yy - 0.48) - half, hw - 0.5 - x) : (x, yy, zz) => Math.max(roundRect(z, 0, half, y, 0.14)(zz, yy), hw - 0.5 - x);
      // podběh kola nahradí z dálky osmiúhelník
      const out: Field3 = (x) => hw - 0.5 - x, [hole, rest] = fine ? S.cut(near(p, f, 0.12), f) : c.axles
        ? slice(p, [out, ...[0, 1, 2, 3, 4, 5, 6, 7].map((i): Field3 => (_x, yy, zz) => (zz - z) * Math.cos(i * Math.PI / 4) + (yy - 0.48) * Math.sin(i * Math.PI / 4) - half)]) : carve(p, f, 0, [z, 0, half, y, 0.14], 'zy', out);
      p = rest;
      const well = S.inset(hole, 0.36, [-1, 0, 0]);
      put(well.walls, MAT.UNDER); put(well.floor, MAT.UNDER);
    }
    for (const [mat, a, b] of c.frames ?? []) { const [strip, rest] = region(p, [(_x, _y, z) => a - z, (_x, _y, z) => z - b, (x) => hw - 0.4 - x]); put(strip, mat); p = rest; }
    if (c.stripe) { const [ya, rest] = S.cut(p, (_x, y) => y - c.belt + c.stripe![1]); put(ya, c.low); const [line, above] = S.cut(rest, (_x, y) => y - c.belt + 0.06); put(line, c.stripe[0]); p = above; }
    else { const [low, above] = S.cut(p, (_x, y) => y - c.belt + 0.06); put(low, c.low); p = above; }
    let [mid, above] = S.cut(p, (_x, y) => y - c.top - 0.05);
    // kabina začíná za krajními dveřmi
    if (c.cab !== undefined) for (const [, dir] of faces) {
      const from = Math.max(...c.doors.map((d) => dir * d.z + d.w / 2)) + 0.05, [cab, rest] = region(mid, [(_x, _y, z) => from - dir * z]);
      put(cab, c.cab); mid = rest;
    }
    put(mid, c.mid);
    const [high, roof] = S.cut(above, (_x, y) => y - c.roof + 0.13); put(high, c.high); put(roof, c.roofMat);
  }

  let lever: ReturnType<typeof tramDesk> | undefined;
  ends(); if (!bare) cabin(); running(); roofGear(); if (c.axles && !bare) roadTrim(); for (const [n, dir] of faces) mask(n, dir);
  let wheel: THREE.BufferGeometry | undefined;
  if (c.axles) { const w = new Parts(); wheelParts(w, 0.48, 0.29, { spokes: 8, width: 0.03, twin: 0, cover: true }, q.wheel); wheel = w.solid.build(); }
  return { body: P.solid.build(), glass: P.glass.build(), wheel, lever };

  /** rám konce článku a polovina měchu */
  function ends(): void {
    for (const [i, dir] of [[0, 1], [1, -1]] as const) {
      if (dir > 0 ? F : B) continue;
      const line = rows[dir > 0 ? rows.length - 1 : 0], pt = (k: number, scale: number, z: number, m: number): [number, number, number] => [m * S.pos[line[k] * 3] * scale, axis + (S.pos[line[k] * 3 + 1] - axis) * scale, z];
      const strip = (za: number, sa: number, zb: number, sb: number, mat: MatId) => {
        const pos: number[] = [];
        for (const m of [1, -1]) for (let k = 0; k < q.around; k++) {
          const a = pt(k, sa, za, m), b = pt(k + 1, sa, za, m), d = pt(k + 1, sb, zb, m), e = pt(k, sb, zb, m);
          pos.push(...(m * dir > 0 ? [a, b, d, a, d, e] : [a, d, b, a, e, d]).flat());
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        P.add(g, mat);
      };
      const len = c.joint?.[i] ?? 0, z = dir * c.half;
      strip(z, 1, z, 0.84, MAT.GAP);
      if (!len) continue;
      const folds = bare ? 1 : fine ? Math.max(2, Math.round(len / 0.05)) : 2;
      for (let k = 0; k < folds; k++) {
        const a = z + dir * len * k / folds, m = z + dir * len * (k + 0.5) / folds, b = z + dir * len * (k + 1) / folds;
        strip(a, 0.955, m, 0.905, MAT.BELLOWS); strip(m, 0.905, b, 0.955, MAT.BELLOWS);
      }
      // vnitřní záhyb přesahuje do druhé poloviny: v oblouku a na lomu svahu by se jinak mezi polovinami otevřela mezera
      if (!bare) strip(z + dir * len * 0.9, 0.9 - i * 0.012, z + dir * len * 1.65, 0.885 - i * 0.012, MAT.BELLOWS);
    }
  }

  /** podlaha, strop se světly, výplně boků, sedadla, tyče a stanoviště řidiče */
  function cabin(): void {
    const a = -c.half + (B ? 0.95 : 0.02), b = c.half - (F ? 1.0 : 0.02), len = b - a, m = (a + b) / 2, seg = fine ? 3 : 1;
    P.box([c.w - 0.14, 0.05, len], [0, c.floor - 0.025, m], MAT.FLOOR, { seg: 0 });
    for (const [n, dir] of faces) P.box([c.w - 0.75, 0.05, 0.75], [0, c.floor - 0.025, dir * (c.half - (n.rake > 0.4 ? 0.75 : 0.62))], MAT.FLOOR, { seg: 0 });
    const la = a + (c.rear ? c.rear.rake * 0.6 : 0), lb = b - (c.front ? c.front.rake * 0.6 : 0), lm = (la + lb) / 2;
    P.box([c.w - 0.5 - c.tumble - c.edge * 0.4, 0.03, lb - la], [0, c.roof - 0.17, lm], MAT.LINER, { seg: 0 });
    for (const x of [-0.5, 0.5]) P.box([0.12, 0.02, lb - la - 0.6], [x, c.roof - 0.195, lm], MAT.CABIN_LIGHT, { seg: 0 });
    if (c.deck) {
      P.box([c.w - 0.16, 0.12, len - 5], [0, c.deck[0] - 0.06, m], MAT.LINER, { seg: 0 });
      for (const x of [-0.6, 0.6]) P.box([0.1, 0.02, len - 5.4], [x, c.deck[0] - 0.13, m], MAT.CABIN_LIGHT, { seg: 0 });
    }
    // výplně pod okny
    for (const s of [-1, 1] as const) {
      const doors = c.doors.filter((d) => d.side === 0 || d.side === s).sort((p, r) => p.z - r.z);
      let from = a;
      for (const d of [...doors, { z: b + 1, w: 2 }]) {
        const to = Math.min(b, d.z - d.w / 2 - 0.03);
        if (to - from > 0.1) P.box([0.03, c.belt - c.floor, to - from], [s * (hw - 0.09), (c.belt + c.floor) / 2, (from + to) / 2], MAT.WALL, { seg: 0 });
        from = d.z + d.w / 2 + 0.03;
      }
      // tyče a zástěny u dveří
      for (const d of doors) for (const k of [-1, 1]) {
        const z = d.z + k * (d.w / 2 + 0.08);
        if (z < a + 0.1 || z > b - 0.1) continue;
        P.tube([[s * (hw - 0.42), c.floor, z], [s * (hw - 0.42), c.roof - 0.2, z]], 0.017, MAT.POLE, { sides: fine ? 8 : 4, steps: 1 });
        if (fine) P.box([0.3, 0.72, 0.014], [s * (hw - 0.26), c.floor + 0.6, z], MAT.GLASS, { r: 0.005, seg: 1, glass: true });
        if (!fine || c.look === 'wood') continue;
        const x = s * (hw - 0.42);
        // označovač jízdenek na jedné tyči každých dveří, na druhé tlačítko zastávky
        if (k > 0) {
          P.box([0.13, POLE_BOX.ticket.h, 0.09], [x - s * 0.02, c.floor + POLE_BOX.ticket.y, z], MAT.POLE, { r: 0.018, seg: 2 });
          P.box([0.012, 0.075, 0.066], [x - s * 0.087, c.floor + 1.16, z], MAT.SCREEN, { r: 0.004, seg: 1 });
          P.box([0.014, 0.012, 0.07], [x - s * 0.087, c.floor + 1.065, z], MAT.GAP, { r: 0.004, seg: 0 });
        } else {
          P.box([0.055, POLE_BOX.button.h, 0.055], [x, c.floor + POLE_BOX.button.y, z], MAT.TRIM_DARK, { r: 0.014, seg: 1 });
          P.box([0.012, 0.034, 0.034], [x - s * 0.03, c.floor + 1.12, z], MAT.LAK_RED, { r: 0.005, seg: 1 });
        }
      }
      // závěsná držadla na madle pod stropem
      if (fine) for (const g of coachGrips(c)) if (g.x * s > 0) {
        const y = c.roof - 0.42;
        P.box([0.012, 0.17, 0.03], [g.x, y - 0.09, g.z], MAT.TRIM_DARK, { seg: 0 });
        const grip = new THREE.TorusGeometry(0.052, 0.011, 6, 14); grip.scale(1, 0.85, 1); grip.rotateY(Math.PI / 2); grip.translate(g.x, y - 0.215, g.z);
        P.add(grip, MAT.TRIM_DARK);
      }
      P.tube([[s * (hw - 0.45), c.roof - 0.42, a + 0.1], [s * (hw - 0.45), c.roof - 0.42, b - (F ? 1.0 : 0.1)]], 0.015, MAT.POLE, { sides: fine ? 8 : 4, steps: 1 });
    }
    const rail = c.w > 2.7, soft = rail ? (fine ? 1 : 0) : seg; // vlak má přes sto sedadel
    const seat = (x: number, y: number, z: number) => {
      P.box([0.45, 0.07, 0.42], [x, y + 0.43, z], c.seats, { r: 0.03, seg: soft });
      P.box([0.45, 0.52, 0.06], [x, y + 0.74, z - 0.235], c.seats, { r: 0.028, seg: soft, rot: [-0.13, 0, 0] });
      if (!fine || rail) return;
      P.box([0.47, 0.56, 0.03], [x, y + 0.73, z - 0.265], MAT.WALL, { r: 0.014, seg: 2, rot: [-0.13, 0, 0] });
      P.box([0.06, 0.4, 0.3], [x, y + 0.2, z - 0.02], MAT.STEEL, { r: 0.012, seg: 1 });
      P.tube([[x - 0.2, y + 1.0, z - 0.3], [x - 0.19, y + 1.045, z - 0.31], [x + 0.19, y + 1.045, z - 0.31], [x + 0.2, y + 1.0, z - 0.3]], 0.012, MAT.POLE, { sides: 6, steps: 8 });
    };
    for (const { x, y, z } of coachSeats(c, true)) seat(x, y, z);
    for (const [n, dir] of faces) {
      // příčka a pult řidiče; zadní čelo jednosměrného vozu má jen lavici
      const z = dir * (c.half - 1.62);
      if (n.tail && c.look !== 'wood') { P.box([c.w - 0.9, 0.4, 0.42], [0, c.floor + 0.24, -c.half + 0.85], MAT.WALL, { r: 0.03, seg: 1 }); continue; }
      const x = driverX(c), wall = c.axles ? c.w / 2 - 0.2 : c.w - 0.24, wx = c.axles ? 0.08 + wall / 2 : 0;
      P.box([wall, c.belt - c.floor, 0.04], [wx, (c.belt + c.floor) / 2, z], MAT.WALL, { seg: 0 });
      P.box([c.axles ? wall - 0.1 : c.w - 0.5, c.top - c.belt - 0.05, 0.014], [wx, (c.top + c.belt) / 2, z], MAT.GLASS, { r: 0.005, seg: 1, glass: true });
      // autobus: přední dveře vedou vedle řidiče, jeho kabinu od nich dělí nízká dvířka
      if (c.axles) P.box([0.04, c.belt - c.floor, 0.72], [0.08, (c.belt + c.floor) / 2, z + dir * 0.38], MAT.WALL, { seg: 0 });
      const y = Math.max(c.floor + 0.62, n.screen[0] - 0.16), zd = dir * (c.half - 0.5);
      if (fine && dir > 0 && hasTramDesk(c)) lever = tramDesk(P, c);
      else {
        P.box([c.w - 0.85, 0.1, 0.42], [0, y, zd], MAT.TRIM_DARK, { r: 0.04, seg });
        P.box([0.5, 0.16, 0.03], [x, y + 0.12, zd - dir * 0.02], MAT.SCREEN, { r: 0.01, seg: 1, rot: [dir * 0.5, 0, 0] });
      }
      P.box([0.48, 0.09, 0.46], [x, c.floor + 0.46, dir * (c.half - 1.15)], MAT.SEAT, { r: 0.04, seg });
      P.box([0.46, 0.62, 0.1], [x, c.floor + 0.82, dir * (c.half - 1.4)], MAT.SEAT, { r: 0.045, seg, rot: [-dir * 0.12, 0, 0] });
      if (c.axles) { const w = new THREE.TorusGeometry(0.22, 0.016, 8, fine ? 36 : 12); w.rotateX(-0.95); w.translate(x, y + 0.12, dir * (c.half - 0.72)); P.add(w, MAT.TRIM_SOFT); }
    }
  }

  function running(): void {
    for (const z of c.bogies ?? []) {
      // nízkopodlažní vůz: kola i rám se musí vejít pod podlahu, jinak v kabině vyčnívají jako černé kotouče
      const full = c.w > 2.7 ? 0.42 : 0.31, r = c.floor < 0.5 ? Math.min(full, (c.floor - 0.04) / 2) : full, gauge = 0.7175, base = c.w > 2.7 ? 1.2 : 0.92;
      for (const s of [-1, 1]) {
        for (const k of [-1, 1]) {
          const w = new THREE.CylinderGeometry(r, r, 0.12, bare ? 8 : fine ? 36 : 14); w.rotateZ(Math.PI / 2); w.translate(s * (gauge + 0.03), r, z + k * base); P.add(w, MAT.STEEL);
          if (bare) continue;
          const f = new THREE.CylinderGeometry(r + (r < full ? 0.022 : 0.028), r + (r < full ? 0.022 : 0.028), 0.03, fine ? 36 : 14); f.rotateZ(Math.PI / 2); f.translate(s * (gauge - 0.04), r, z + k * base); P.add(f, MAT.UNDER);
          const hub = new THREE.CylinderGeometry(0.1, 0.12, 0.09, 14); hub.rotateZ(Math.PI / 2); hub.translate(s * (gauge + 0.12), r, z + k * base); P.add(hub, MAT.UNDER);
        }
        P.box([0.13, 0.16, base * 2 + 0.75], [s * (gauge + 0.2), r + 0.06, z], MAT.UNDER, { r: 0.03, seg: fine ? 2 : 0 });
        if (fine && r + 0.32 < c.floor) for (const k of [-0.32, 0.32]) { const spring = new THREE.CylinderGeometry(0.075, 0.075, 0.2, 12); spring.translate(s * (gauge + 0.2), r + 0.22, z + k); P.add(spring, MAT.STEEL); }
      }
      P.box([1.3, 0.26, base * 1.4], [0, r + 0.08, z], MAT.UNDER, { seg: 0 });
      // kolejnicová brzda
      if (fine) for (const s of [-1, 1]) P.box([0.07, 0.07, 0.95], [s * gauge, 0.09, z], MAT.UNDER, { r: 0.015, seg: 1 });
    }
    if (c.sill > 0.45 && !bare) for (const [z, l] of [[-0.6, 1.5], [1.4, 1.1], [-c.half * 0.32, 0.9]]) P.box([c.w - 0.5, c.sill - 0.28, l], [0, (c.sill + 0.28) / 2, z], MAT.UNDER, { r: 0.03, seg: 1 });
  }

  function roofGear(): void {
    const y0 = c.roof - 0.02;
    for (const [z, l, h, w] of c.gear ?? []) {
      P.box([w, h, l], [0, y0 + h / 2, z], c.thrift ? MAT.LAK_DARK : MAT.ROOF_GEAR, { r: Math.min(0.08, h * 0.3), seg: fine ? 3 : bare ? 0 : 1 });
      const pitch = c.thrift ? 0.2 : 0.1;
      if (fine) for (let i = 0; i < Math.floor(l / pitch) - 2; i++) P.box([0.006, h * 0.5, 0.05], [w / 2, y0 + h * 0.5, z - l / 2 + 0.17 + i * pitch], MAT.GAP, { seg: 0, both: true });
    }
    const sides = fine ? 8 : 4;
    if (c.pantograph) {
      const { z, elbow, height } = c.pantograph, knee = y0 + 0.12 + (height - y0) * 0.46, bar = (a: V3, b: V3, r: number) => P.tube([a, b], r, MAT.STEEL, { sides, steps: 1 });
      P.box([1.0, 0.07, 1.0], [0, y0 + 0.13, z - elbow], MAT.STEEL, { r: 0.02, seg: fine ? 1 : 0 });
      for (const x of [-0.42, 0.42]) for (const k of [-0.42, 0.42]) { const g = new THREE.CylinderGeometry(0.035, 0.045, 0.13, sides); g.translate(x, y0 + 0.06, z - elbow + k); P.add(g, MAT.INSULATOR); }
      bar([0, y0 + 0.17, z - elbow], [0, knee, z + elbow], 0.045);
      if (!bare) bar([0.1, y0 + 0.17, z - elbow - 0.25 * Math.sign(elbow)], [0.06, knee - 0.12, z + elbow], 0.018);
      for (const x of [-0.24, 0.24]) bar([x * 0.4, knee, z + elbow], [x * 1.6, height - 0.09, z], 0.024);
      P.box([1.0, 0.04, 0.3], [0, height - 0.075, z], MAT.STEEL, { r: 0.012, seg: fine ? 1 : 0 });
      for (const k of [-0.13, 0.13]) P.tube([[-0.86, height - 0.16, z + k], [-0.68, height - 0.02, z + k], [0.68, height - 0.02, z + k], [0.86, height - 0.16, z + k]], 0.017, MAT.UNDER, { sides, steps: fine ? 14 : 5 });
    }
    if (c.booms) for (const s of [-0.3, 0.3]) {
      // základna je na střeše zadního článku (gear), stažené sběrače leží nad střechou
      const [y, z] = c.booms === 'up' ? [5.55, -3.7] : [y0 + 0.4, -3.25];
      P.tube([[s, y0 + 0.2, 1.6], [s, y, z]], 0.03, MAT.STEEL, { sides, steps: 1 });
      P.box([0.06, 0.1, 0.16], [s, y + 0.03, z - 0.05], MAT.UNDER, { r: 0.02, seg: 1 });
    }
    if (c.pole) {
      P.tube([[0, y0 + 0.1, -0.62], [0, 4.2, 0.1], [0, c.pole - 0.1, 0.72]], 0.028, MAT.STEEL, { sides, steps: 6 });
      const g = new THREE.CylinderGeometry(0.07, 0.07, 0.22, 12); g.rotateZ(Math.PI / 2); g.translate(0, c.pole - 0.07, 0.72); P.add(g, MAT.STEEL);
    }
  }

  /** zadní sdružená svítilna: brzda, blinkr, obrysové světlo a zpátečka nad sebou v tmavém rámu */
  function column(s: number, dir: 1 | -1, at: (x: number, y: number, out: number) => V3): void {
    const x = s * (hw - 0.21), y0 = c.sill + 0.52, step = 0.17;
    if (bare) { P.box([0.15, step * 4, 0.04], at(x, y0 + step * 1.5, 0), MAT.TAIL, { seg: 0, lamp: 'tail' }); return; }
    P.box([0.18, step * 4 + 0.05, 0.05], at(x, y0 + step * 1.5, 0.002), MAT.GLOSS, { r: 0.022, seg: fine ? 3 : 1 });
    for (const [i, m] of ([MAT.REVERSE, MAT.TAIL, MAT.BLINK, MAT.BRAKE] as const).entries()) {
      const [px, py, pz] = at(x, y0 + step * i, 0.026), ring = new THREE.TorusGeometry(0.066, 0.007, fine ? 8 : 4, fine ? 32 : 12), lens = new THREE.SphereGeometry(0.062, fine ? 24 : 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      ring.translate(px, py, pz); P.add(ring, MAT.CHROME);
      lens.rotateX(dir * Math.PI / 2); lens.scale(1, 1, 0.28); lens.translate(px, py, pz - dir * 0.002); P.add(lens, m, { lamp: 'tail' });
    }
  }

  /** autobus a trolejbus: spáry a víka karoserie, lemy blatníků, dělené nárazníky, tabulky a odrazky */
  function roadTrim(): void {
    const steps = fine ? 12 : 4, sides = fine ? 5 : 3, r = 0.006;
    const faceAt = (x: number, y: number, dir: 1 | -1, out = -0.002): V3 => [x, y, hitZ(Math.abs(x), y, dir) + dir * out];
    const line = (points: V3[], radius = r, mat: MatId = MAT.GAP) => {
      for (let i = 1; i < points.length; i++) P.tube([points[i - 1], points[i]], radius, mat, { sides, steps: 1 });
    };
    const flat = (xa: number, xb: number, y: number, dir: 1 | -1) => line(Array.from({ length: steps + 1 }, (_, i) => faceAt(xa + (xb - xa) * i / steps, y, dir)));
    const upright = (x: number, ya: number, yb: number, dir: 1 | -1) => line(Array.from({ length: 5 }, (_, i) => faceAt(x, ya + (yb - ya) * i / 4, dir)));
    const plate = (y: number, dir: 1 | -1) => {
      const z = hitZ(0.26, y, dir) + dir * 0.012, g = new THREE.PlaneGeometry(0.52, 0.11);
      P.box([0.55, 0.14, 0.03], [0, y, z - dir * 0.008], MAT.PLASTIC, { r: 0.008, seg: 1 });
      if (dir < 0) g.rotateY(Math.PI);
      g.translate(0, y, z + dir * 0.0085); P.add(g, MAT.PLATE);
    };
    if (c.front) {
      const y = c.sill + 0.3, w = hw - 0.2;
      flat(-w, w, y, 1);
      for (const s of [-1, 1]) upright(s * (hw - 0.62), c.sill + 0.17, y, 1);
      plate(c.sill + 0.21, 1);
    }
    if (c.rear) {
      const [low, high] = [c.sill + 0.42, c.rear.screen[0] - 0.09], w = hw - 0.36, y = c.sill + 0.33;
      // nárazník ze tří dílů, víko motoru nebo výzbroje s mřížkou, zámky a madlem
      flat(-(hw - 0.12), hw - 0.12, y, -1);
      for (const s of [-1, 1]) { upright(s * (hw - 0.5), c.sill + 0.17, y, -1); upright(s * w, low, high, -1); P.box([0.13, 0.045, 0.014], faceAt(s * (hw - 0.3), c.sill + 0.24, -1, 0.004), MAT.REFLECTOR, { r: 0.004, seg: 1 }); }
      flat(-w, w, low, -1); flat(-w, w, high, -1);
      for (let i = 0; i < (fine ? 7 : 3); i++) P.box([0.62, fine ? 0.017 : 0.03, 0.016], faceAt(-0.4, high - 0.09 - i * (fine ? 0.036 : 0.08), -1, 0.001), MAT.GAP, { r: 0.004, seg: fine ? 1 : 0 });
      P.box([0.2, 0.034, 0.03], faceAt(0.42, high - 0.1, -1, 0.012), MAT.PLASTIC, { r: 0.012, seg: fine ? 2 : 0 });
      if (fine) for (const s of [-1, 1]) { const lock = new THREE.CylinderGeometry(0.02, 0.02, 0.012, 14); lock.rotateX(Math.PI / 2); lock.translate(...faceAt(s * (w - 0.07), low + 0.07, -1, 0.005)); P.add(lock, MAT.STEEL); }
      plate(low + 0.12, -1);
      // třetí brzdové světlo, obrysová světla pod střechou a couvací kamera
      const top = c.roof - 0.13;
      P.box([0.34, 0.03, 0.03], faceAt(0, top, -1, 0.004), MAT.BRAKE, { r: 0.01, seg: 1, lamp: 'tail' });
      for (const s of [-1, 1]) P.box([0.09, 0.035, 0.03], faceAt(s * (hw - 0.24), top - 0.02, -1, 0.004), MAT.TAIL, { r: 0.01, seg: 1, lamp: 'tail' });
      P.box([0.07, 0.05, 0.06], faceAt((c.rear.signW ?? 0) / 2 + 0.2, top - 0.02, -1, 0.02), MAT.PLASTIC, { r: 0.014, seg: fine ? 2 : 0 });
    }
    const arches = c.axles!.map(([z]) => z), free = (z: number, s: number, gap: number) => arches.every((a) => Math.abs(a - z) > 0.62 + gap) && c.doors.every((d) => (d.side !== 0 && d.side !== s) || Math.abs(d.z - z) > d.w / 2 + gap);
    const a = -c.half + (c.rear ? 0.5 : 0.12), b = c.half - (c.front ? 0.9 : 0.12), ledge = c.sill + 0.36;
    for (const s of [-1, 1]) {
      const wall = (y: number, z: number, out = -0.002): V3 => [s * (hitX(y, z) + out), y, z];
      // lem blatníku kopíruje výřez (střed 0,48 m nad zemí, poloměr 0,6 m), nahoře končí pod oknem
      for (const z of arches) {
        const arc: V3[] = [], n = fine ? 28 : 10, from = Math.asin(Math.max(-1, (c.sill + 0.03 - 0.48) / 0.612));
        for (let i = 0; i <= n; i++) { const t = from + (Math.PI - 2 * from) * i / n; arc.push(wall(Math.min(0.48 + Math.sin(t) * 0.612, c.belt - 0.02), z + Math.cos(t) * 0.612, 0.004)); }
        P.tube(arc, 0.02, MAT.PLASTIC, { sides: fine ? 8 : 4, steps: n });
      }
      // spodní díly boku: podélná spára a svislé dělení po 1,3 m, u kol a dveří končí
      let start: number | null = null;
      for (let z = a; z <= b + 0.05; z += 0.1) {
        const ok = z <= b && free(z, s, 0.05);
        if (ok && start === null) start = z;
        if (!ok && start !== null) {
          const end = z - 0.1;
          if (end - start > 0.25) {
            line([wall(ledge, start), wall(ledge, end)]);
            const n = Math.max(1, Math.round((end - start) / 1.3));
            for (let i = 0; i <= n; i++) { const q = start + (end - start) * i / n; line([wall(c.sill + 0.06, q), wall(ledge, q)]); }
            // boční odrazka uprostřed dílu
            if (end - start > 0.7) P.box([0.012, 0.035, 0.09], wall(ledge - 0.09, (start + end) / 2 + 0.25, 0.003), MAT.REFLECTOR, { r: 0.004, seg: 1 });
          }
          start = null;
        }
      }
    }
  }

  /** světla, nárazník, stěrače, zrcátka a skříň cedule na čele */
  function mask(n: Nose, dir: 1 | -1): void {
    const seg = fine ? 3 : bare ? 0 : 1, lamp: MatId = n.tail ? MAT.TAIL : MAT.HEAD, tag = n.tail ? 'tail' as const : 'head' as const;
    const at = (x: number, y: number, out: number): V3 => [x, y, hitZ(Math.abs(x), y, dir) + dir * out];
    const ly = c.sill + (n.screen[0] - c.sill) * (n.lamps === 'round' ? 0.45 : 0.55), lx = hw - (n.lamps === 'round' ? 0.52 : 0.42);
    for (const s of [-1, 1]) {
      if (n.lamps === 'column') { column(s, dir, at); continue; }
      if (n.lamps === 'round') {
        for (const [x, r, m] of [[lx, 0.105, lamp], [lx - 0.27, 0.07, n.tail ? MAT.BRAKE : MAT.BLINK]] as const) {
          // červené světlo na červené kabině potřebuje tmavý lem
          const dark = n.tail && c.cab !== undefined;
          const [px, py, pz] = at(s * x, ly, 0), ring = new THREE.TorusGeometry(r + (dark ? 0.02 : 0.012), dark ? 0.032 : 0.016, fine ? 10 : 5, fine ? 32 : 12), lens = new THREE.SphereGeometry(r, fine ? 24 : 10, 8, 0, Math.PI * 2, 0, Math.PI / 2);
          ring.translate(px, py, pz + dir * 0.01); P.add(ring, dark ? MAT.PLASTIC : MAT.CHROME);
          lens.rotateX(dir * Math.PI / 2); lens.scale(1, 1, 0.3); lens.translate(px, py, pz); P.add(lens, m, { lamp: tag });
        }
      } else {
        const wide = n.lamps === 'line' ? 0.36 : n.lamps === 'slim' ? 0.3 : 0.26, tall = n.lamps === 'line' ? 0.07 : n.lamps === 'slim' ? 0.11 : 0.17, a = at(s * (lx + 0.05), ly, 0), b = at(s * (lx - wide), ly - 0.02, 0);
        const turn = Math.atan2(b[2] - a[2], b[0] - a[0]) * -1 + (s > 0 ? Math.PI : 0), p: V3 = [(a[0] + b[0]) / 2, ly, (a[2] + b[2]) / 2];
        const m = new THREE.Matrix4().makeTranslation(...p).multiply(new THREE.Matrix4().makeRotationY(turn)), put = (w: number, h: number, d: number, x: number, z: number, mat: MatId, r: number) => {
          const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1); if (fine && r) { g.dispose(); P.boxAt([w, h, d], m.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0, dir * z)), mat, r); } else P.add(g.applyMatrix4(m.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0, dir * z))), mat, { lamp: tag });
        };
        put(wide + 0.12, tall + 0.05, 0.05, 0, 0.004, MAT.GLOSS, 0.022);
        put(wide * 0.52, tall, 0.03, s * wide * 0.2, 0.022, lamp, 0);
        put(wide * 0.26, tall, 0.03, -s * wide * 0.26, 0.022, n.tail ? MAT.BRAKE : MAT.BLINK, 0);
        if (!n.tail) put(wide + 0.02, 0.014, 0.03, 0, 0.026, MAT.DRL, 0);
      }
    }
    if (n.tail && !c.axles) P.box([0.3, 0.05, 0.03], at(0, c.roof - 0.28, 0), MAT.BRAKE, { r: 0.01, seg: 1, lamp: 'tail' });
    // nárazník a kryt spřáhla
    const [, , zb] = at(0, c.sill + 0.12, 0);
    if (c.look !== 'wood') P.tube([-1, -0.72, -0.36, 0, 0.36, 0.72, 1].map((k) => at(k * (hw - 0.22), c.sill + 0.11, -0.015)), 0.055, MAT.PLASTIC, { sides: fine ? 10 : 5, steps: fine ? 40 : 8 });
    else P.box([c.w - 0.3, 0.16, 0.2], [0, c.sill + 0.05, zb + dir * 0.05], MAT.UNDER, { r: 0.05, seg });
    if (c.look === 'retro' && !bare) P.tube([[0, c.sill - 0.05, zb - dir * 0.5], [0, c.sill - 0.06, zb + dir * 0.22]], 0.06, MAT.UNDER, { sides: 8, steps: 1 });
    if (n.sign && n.tail) {
      // skříňka s číslem linky nad zadním oknem
      const y = n.sign;
      P.box([(n.signW ?? SIGN_W) + 0.08, 0.36, 0.06], [0, y, dir * (rearSignZ(c) - 0.034)], MAT.GLOSS, { r: 0.02, seg });
    }
    if (n.sign && !n.tail) {
      // rovná skříň těsně za cedulí linky, kterou kreslí Transit
      P.box([(n.signW ?? SIGN_W) + 0.07, 0.36, 0.3], [0, n.sign, dir * (signZ(c) - 0.155)], MAT.GLOSS, { r: 0.035, seg });
    }
    if (bare || n.tail) return;
    for (const [x0, x1] of [[0.1, 0.62], [-0.62, -0.1]]) {
      const y = n.screen[0];
      if (n.parked) {
        // stejný počet dílů jako u vztyčených stěračů, jen leží u spodní hrany skla
        P.tube([at(x0, y + 0.03, 0.02), at((x0 * 0.55 + x1 * 0.45), y + 0.05, 0.045)], 0.012, MAT.PLASTIC, { sides: 6, steps: 1, caps: fine });
        P.tube([at(x0 + 0.12, y + 0.08, 0.018), at((x0 + x1) / 2, y + 0.1, 0.025), at(x1, y + 0.06, 0.02)], 0.009, MAT.PLASTIC, { sides: 5, steps: fine ? 10 : 3, caps: fine });
      } else {
        const p = [at(x0, y - 0.05, 0.02), at((x0 + x1) / 2, y + 0.3, 0.025), at(x1, y + 0.72, 0.02)];
        P.tube([p[0], at((x0 * 0.55 + x1 * 0.45), y + 0.34, 0.045)], 0.012, MAT.PLASTIC, { sides: 6, steps: 1, caps: fine });
        P.tube([at(x0 + 0.12, y + 0.06, 0.018), p[1], p[2]], 0.009, MAT.PLASTIC, { sides: 5, steps: fine ? 10 : 3, caps: fine });
      }
    }
    if (n.mirrors) for (const s of [-1, 1]) {
      const z = dir * (c.half - 0.62), x = hitX(n.screen[1] - 0.2, Math.abs(z)), y = n.screen[1] - 0.35;
      P.tube([[s * (x - 0.03), y + 0.26, z], [s * (x + 0.17), y + 0.3, z + dir * 0.1], [s * (x + 0.23), y + 0.16, z + dir * 0.13]], 0.016, MAT.PLASTIC, { sides: 6, steps: fine ? 10 : 3, caps: fine });
      P.box([0.19, 0.36, 0.08], [s * (x + 0.23), y, z + dir * 0.14], MAT.PLASTIC, { r: 0.035, seg });
      P.box([0.16, 0.31, 0.006], [s * (x + 0.23), y, z + dir * 0.098], MAT.MIRROR, { seg: 0 });
    }
  }
}

type V3 = [number, number, number];
export const SIGN_W = 1.5;
/** výška cedule linky v Ultra; Transit ji kreslí stejně vysokou */
export const SIGN_H = 0.29;
/** sklon čela v ose: výš ustupuje, dole vystupuje */
function noseLean(c: CoachSpec, y: number): number {
  const n = c.front!;
  const t = (y - n.screen[0]) / (c.roof - n.screen[0]);
  return n.rake * Math.max(0, t) * (0.72 + 0.28 * Math.max(0, t));
}
/** hloubka roviny cedule linky od středu článku; spodní hrana zůstane před čelem, které tam vystupuje nejvíc */
export function signZ(c: CoachSpec): number {
  const n = c.front;
  if (!n?.sign) return c.half;
  return c.half - noseLean(c, n.sign - SIGN_H / 2) + 0.02;
}
/** rovina čísla linky na zádi (od středu článku, směrem dozadu) */
export function rearSignZ(c: CoachSpec): number {
  const n = c.rear!, t = (n.sign! - n.screen[0]) / (c.roof - n.screen[0]);
  return c.half - n.rake * t * (0.72 + 0.28 * t) + 0.05;
}
