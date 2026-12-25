// Věže katedrály sv. Víta v Ultra (#1411, docs/ultra-hrad.md, krok 5): dvě západní věže s prolamovanými helmicemi, průčelí
// s růžicí mezi nimi a Velká jižní věž. Hlavní výšky a obrysy drží běžný model (towerModels.vitusWestTower, vitusMainTower),
// členění je podle fotografií. Rámce věží z landmarkRules.TOWERS: +x k východu, +z k jihu, y od paty věže.
import * as THREE from 'three';
import { V, raise, tr } from './castle';
import { COPPER, GLASS as LEADED, GOLD, faces, gargoyle, slab, window as gothicWindow } from './gothic';
import { KIND, STAINED_ROUGH, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, ngon, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';

/** dostavba z 19. a 20. století je světlejší a šedší než Parléřova věž; nahoře obě zčernaly (fotografie v docs/ultra-hrad.md) */
const WALL: Stone = { color: '#978d79', kind: KIND.ashlar, soot: 0.42 }, PIER: Stone = { color: '#867b68', kind: KIND.ashlar, soot: 0.5 }, FRESH: Stone = { color: '#bdb196', kind: KIND.ashlar, soot: 0.16 };
const DARK: Stone = { color: '#5f574b', soot: 0.54 }, LACE: Stone = { color: '#948871', soot: 0.36 }, SPIRE: Stone = { color: '#554e46', soot: 0.6 };
const OLD: Stone = { color: '#a38c70', kind: KIND.ashlar, soot: 0.4 }, OLD_PIER: Stone = { color: '#927e65', kind: KIND.ashlar, soot: 0.48 }, OLD_LACE: Stone = { color: '#948266', soot: 0.4 }, BRONZE: Stone = { color: '#3f6153', kind: KIND.bronze }, PALE_LACE: Stone = { color: '#b9ac90', soot: 0.2 };
const GLASS: Stone = { ...LEADED, color: '#26272a', rough: STAINED_ROUGH }, VOID: Stone = { color: '#171513', kind: KIND.paint };
const LOUVRE: Stone = { color: '#4b4038', layer: LAYER.wood, kind: KIND.louvre, rough: 0.8 }, DOOR: Stone = { color: '#4a3a2c', layer: LAYER.wood, rough: 0.8 };
const HOOD: Profile = [[0, 0], [0, 0.08], [0.1, 0.15], [0.2, 0.08], [0.27, 0]], STRING: Profile = [[0, -0.2], [0.14, -0.1], [0.2, 0.04], [0, 0.3]];
const EAVES: Profile = [[0, -0.7], [0.14, -0.55], [0.2, -0.35], [0.45, -0.18], [0.52, -0.04], [0.46, 0.08], [-0.8, 0.12]];

/** slepé pole s lomeným obloukem a trojlistem */
function blind(m: Mason, f: THREE.Matrix4, x: number, y: number, w: number, h: number): void {
  if (h < w * 1.4) return;
  m.trim(tr(f, x, y), gothicArch(w, h - gothicTop(w, 0.95), 0.95, 4), [[0, 0], [0, 0.1], [0.07, 0.1], [0.1, 0]], LACE, true);
  m.trim(tr(f, x, y), foil(0, h - w * 0.62, w * 0.27, 3, 3), [[0, 0], [0, 0.07], [0.05, 0.07], [0.07, 0]], LACE, true);
}
/** vimperk nad oknem: štít s kraby a kytkou */
function wimperg(m: Mason, f: THREE.Matrix4, x: number, y: number, w: number, h: number): void {
  const g = tr(f, x, y);
  m.trim(g, [[w / 2, 0], [0, h], [-w / 2, 0]], [[-0.1, 0], [-0.08, 0.22], [0.08, 0.26], [0.16, 0]], DARK);
  m.fine(() => {
    m.trim(g, foil(0, h * 0.36, w * 0.13, 3, 4), [[0, 0], [0, 0.1], [0.06, 0.1], [0.08, 0]], LACE, true);
    for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { const k = (i + 0.7) / 5.6; m.crocket(tr(g, e * w / 2 * (1 - k) + e * 0.1, h * k, 0.12).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.34, DARK); }
    const p = V(0, 0, 0.14).applyMatrix4(g); m.finial(p.x, y + h, p.z, 0.42, DARK);
  });
}
/** předstoupený portál: ustupující oblouky nad příporami a nad nimi plný vimperk s medailonem; `ws` šířky od líce dovnitř */
function portal(m: Mason, f: THREE.Matrix4, ws: number[], hs: number, out: number, gw: number, gy: number, top: number): void {
  const arch = (w: number) => shift(gothicArch(w, hs, 0.95, 10), 0, 0.1), n = ws.length - 1;
  for (let i = 0; i < n; i++) {
    const z = out * (n - i) / n;
    m.plate(f, arch(ws[i]), [arch(ws[i + 1])], 0, z, FRESH);
    m.trim(tr(f, 0, 0, z), jambs(arch(ws[i + 1])), [[0, 0], [0, 0.07], [0.1, 0.13], [0.2, 0.07], [0.26, 0]], PALE_LACE);
    // konzoly a baldachýny archivolt
    m.fine(() => { const w = (ws[i] + ws[i + 1]) / 2, p = gothicArch(w, hs, 0.95, 5).filter((q) => q[1] > hs - 0.2); for (const [x, y] of p) m.trim(tr(f, x, y, z), foil(0, 0, 0.13, 4, 3), [[0, 0], [0, 0.1], [0.07, 0.1], [0.09, 0]], PALE_LACE, true); });
  }
  const line = arch(ws[0]).filter((q) => q[1] > gy).sort((a, b) => a[0] - b[0]), r = gw * 0.115, y = (Math.max(...line.map((q) => q[1])) + top) / 2 - r * 0.7;
  m.plate(f, [[gw / 2, gy], [0, top], [-gw / 2, gy], ...line], [], 0, out * 0.7, FRESH);
  const g = tr(f, 0, 0, out * 0.7);
  m.fine(() => {
    m.trim(g, ellipse(0, y, r, r, 20), [[0, 0], [0, 0.1], [0.1, 0.12], [0.16, 0]], PALE_LACE, true);
    m.trim(g, foil(0, y + r * 1.75, r * 0.42, 3, 4), [[0, 0], [0, 0.08], [0.06, 0.08], [0.08, 0]], PALE_LACE, true);
    for (const e of [-1, 1]) m.trim(g, foil(e * r * 1.45, y - r * 1.15, r * 0.46, 4, 4), [[0, 0], [0, 0.08], [0.06, 0.08], [0.08, 0]], PALE_LACE, true);
  });
  wimperg(m, g, 0, gy, gw, top - gy);
}
/** odstupňovaný pilíř čtvercového průřezu se slepými poli a fiálou na každém odskoku */
function corner(m: Mason, x: number, z: number, sx: number, sz: number, steps: readonly (readonly [number, number, number])[], s: Stone): void {
  steps.forEach(([y0, y1, w], i) => {
    const cx = x + sx * w / 2, cz = z + sz * w / 2, next = steps[i + 1]?.[2] ?? 0;
    m.box(cx, cz, w, w, y0, y1, s);
    m.course(rect(cx, cz, w, w), STRING, y1 - 0.1, DARK);
    m.fine(() => { for (const { m: f } of faces(cx - w / 2, cx + w / 2, cz - w / 2, cz + w / 2)) { const n = Math.max(1, Math.round((y1 - y0) / 6)); for (let k = 0; k < n; k++) blind(m, f, 0, y0 + 0.6 + k * (y1 - y0) / n, w * 0.56, (y1 - y0) / n - 1.1); } });
    if (next && w - next > 0.3) { const q = w - (w - next) * 0.5; m.pinnacle(x + sx * q, z + sz * q, y1, 0.55, 6.2, DARK, 0.42, 0, 4); }
  });
}
const slabAt = (x: number, y: number, w: number, h: number): P2[] => [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]];
/** ciferník s jedinou ručičkou: horní ukazuje hodiny, dolní čtvrti */
function clock(m: Mason, f: THREE.Matrix4, r: number, hand: 'hour' | 'minute'): void {
  m.panel(f, ellipse(0, 0, r, r, 32), 0.05, { color: '#1b1d20', kind: KIND.paint, rough: 0.5 });
  m.trim(f, ellipse(0, 0, r, r, 32), [[-0.12, 0.05], [-0.1, 0.14], [0.06, 0.16], [0.12, 0]], GOLD, true);
  for (let i = 0, n = hand === 'hour' ? 12 : 4; i < n; i++) { const g = tr(f, 0, 0, 0.07).multiply(new THREE.Matrix4().makeRotationZ(i / n * Math.PI * 2)); m.panel(g, shift(slab(r * (i % 3 ? 0.05 : 0.09), 0, r * 0.17), 0, r * 0.7), 0, GOLD); }
  m.part(hand, tr(f, 0, 0, 0.1), () => m.panel(at(0, 0, 0), [[-0.09 * r / 2, -r * 0.16], [0.09 * r / 2, -r * 0.16], [0.03 * r, r * 0.76], [-0.03 * r, r * 0.76]], 0, GOLD));
}

// ---- západní věže --------------------------------------------------------------------------------------------------
export const vitusSouth = (m: Mason): void => westTower(m, 9.64, 9.4, 1);
export const vitusNorth = (m: Mason): void => { westTower(m, 9.84, 9.97, -1); westFront(m); };

/** `inner` = strana hlavní lodi (+1 k jihu) */
function westTower(m: Mason, w: number, d: number, inner: number): void {
  m.coarse = true;
  const bw = w - 1.1, bd = d - 1.1, top = 34.4;
  faces(-bw / 2, bw / 2, -bd / 2, bd / 2).forEach(({ m: f, w: fw }, side) => {
    const west = side === 3, free = west || side === (inner > 0 ? 2 : 0), holes: P2[][] = [];
    if (west) {
      // portál: odstupňované ostění, dveře a vimperk
      const a = gothicArch(3, 4.6, 0.95, 8), b = gothicArch(2.2, 4.3, 0.95, 8), g = tr(f, 0, 0.1);
      holes.push(shift(a, 0, 0.1)); m.reveal(g, a, 0, -0.5, LACE); m.wall(g, a, [b], LACE, -0.5); m.reveal(g, b, -0.5, -0.8, LACE); m.panel(g, b, -0.79, BRONZE);
      for (const [p, z] of [[a, 0], [b, -0.5]] as const) m.trim(tr(g, 0, 0, z), jambs(p), HOOD, LACE);
      portal(m, f, [4.5, 3.7, 3], 4.6, 0.5, 5.2, 6.2, 13.2);
    }
    if (free) holes.push(gothicWindow(m, f, 0, 16.4, 2.7, 10.6 - gothicTop(2.7, 0.95), LACE, { depth: 0.6, lights: 3, glass: GLASS, trim: HOOD }));
    else holes.push(gothicWindow(m, f, 0, 19.4, 2.2, 7.4 - gothicTop(2.2, 0.95), LACE, { depth: 0.6, lights: 2, glass: GLASS, trim: HOOD }));
    // spodek po opravě světlý, výš zčernalý
    m.wall(f, slab(fw, -m.under, 13.6), west ? holes.slice(0, 1) : [], FRESH); m.wall(f, slab(fw, 13.6, top), west ? holes.slice(1) : holes, WALL);
    if (free) wimperg(m, f, 0, 25, 4, 4.6);
    m.fine(() => { for (let i = 0; i < 8; i++) blind(m, f, (i - 3.5) * fw / 8, 30.6, fw / 8 * 0.7, 3); if (free) for (const e of [-1, 1]) blind(m, f, e * 2.6, 17.4, 0.9, 8.6); });
  });
  const plan = rect(0, 0, bw, bd);
  for (const y of [13.6, 30.2]) m.course(plan, STRING, y, DARK);
  m.course(plan, EAVES, top, DARK); m.balustrade(rect(0, 0, bw + 0.6, bd + 0.6), top + 0.1, 1.3, LACE, { t: 0.18, cell: 0.95 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    corner(m, sx * (bw / 2 - 1.05), sz * (bd / 2 - 1.05), sx, sz, [[-m.under, 14, 2.15], [14, 29, 1.8], [29, 37.5, 1.5]], PIER);
    m.pinnacle(sx * (bw / 2 - 0.3), sz * (bd / 2 - 0.3), 37.4, 1.15, 11.2, DARK, 0.42, 0, 7);
  }
  // zvonicové patro: dvě vysoká okna na každé straně
  const q = Math.min(w, d) - 3, y1 = 52.6;
  for (const { m: f, w: fw } of faces(-q / 2, q / 2, -q / 2, q / 2)) {
    const holes = [-1, 1].map((e) => gothicWindow(m, f, e * fw * 0.23, 37.2, 1.5, 11.4 - gothicTop(1.5, 0.95), LACE, { depth: 0.5, lights: 2, glass: LOUVRE, trim: HOOD }));
    m.wall(f, slab(fw, top - 0.2, y1), holes, WALL);
    for (const e of [-1, 1]) wimperg(m, f, e * fw * 0.23, 47.4, 2.3, 3.8);
    m.fine(() => { for (let i = 0; i < 7; i++) blind(m, f, (i - 3) * fw / 7, 50.1, fw / 7 * 0.7, 2.1); });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (q / 2 - 0.1), z = sz * (q / 2 - 0.1);
    m.box(x, z, 1.05, 1.05, top, 51.6, PIER); m.pinnacle(x, z, 51.5, 0.95, 9.6, DARK, 0.42, 0, 7);
    m.pinnacle(x + sx * 0.75, z + sz * 0.75, 44, 0.5, 6.6, DARK, 0.42, 0, 4);
    m.fine(() => gargoyle(m, at(x, 51.9, z, Math.atan2(sx, sz)).multiply(at(0, 0, 0.6)), 1.4, DARK));
  }
  m.course(rect(0, 0, q, q), EAVES, y1, DARK); m.balustrade(rect(0, 0, q + 0.6, q + 0.6), y1 + 0.1, 1.2, LACE, { t: 0.16, cell: 0.9 });
  // osmiboká lucerna a prolamovaný jehlan s kraby
  const r = 3.25, ap = r * Math.cos(Math.PI / 8), sw = 2 * r * Math.sin(Math.PI / 8), y2 = 60.4;
  m.prism(ngon(0, 0, r - 0.75, 8), y1, y2, VOID, false);
  for (let i = 0; i < 8; i++) {
    const f = at(0, 0, 0, i * Math.PI / 4).multiply(at(0, 0, ap)), h = shift(gothicArch(sw * 0.56, 4.6, 0.95, 5), 0, y1 + 1.2), a = i * Math.PI / 4 + Math.PI / 8;
    m.plate(f, slab(sw, y1, y2), [h], -0.35, 0, PIER); m.trim(f, jambs(h), HOOD, LACE); wimperg(m, f, 0, y2 - 1.8, sw * 0.8, 3.1);
    m.pinnacle(Math.sin(a) * r, Math.cos(a) * r, y1 + 3, 0.46, 8.2, DARK, 0.45, a, 4);
  }
  m.course(ngon(0, 0, r, 8), STRING, y2, DARK);
  openSpire(m, y2, 82.6, 2.95);
  m.finial(0, 82.2, 0, 1.05, SPIRE);
}
/** prolamovaný kamenný jehlan: desky s čtyřlisty mezi žebry; z dálky plný */
function openSpire(m: Mason, y0: number, y1: number, r: number): void {
  const radius = (y: number) => r + (0.16 - r) * (y - y0) / (y1 - y0), levels = 9, c = Math.cos(Math.PI / 8), tilt = Math.atan2((r - 0.16) * c, y1 - y0);
  m.far(() => m.loft(0, 0, [[r, y0], [0.16, y1]], 8, SPIRE));
  // patra se nahoru zkracují, ať mají pole stejný tvar
  const ys = Array.from({ length: levels + 1 }, (_, i) => y0 + (y1 - y0) * (1 - Math.pow(0.77, i)) / (1 - Math.pow(0.77, levels)));
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8, P = (y: number) => V(Math.sin(a) * radius(y), y, Math.cos(a) * radius(y));
    m.rod(P(y0), P(y1), 0.17, SPIRE, 5, 0.08);
    m.fine(() => {
      for (let k = 0; k < levels; k++) {
        const ya = ys[k], yb = ys[k + 1], ra = radius(ya), rb = radius(yb), wa = 2 * ra * Math.sin(Math.PI / 8), wb = 2 * rb * Math.sin(Math.PI / 8), h = (yb - ya) / Math.cos(tilt);
        const f = at(0, ya, 0, i * Math.PI / 4).multiply(at(0, 0, ra * c)).multiply(new THREE.Matrix4().makeRotationX(-tilt)), mid = (wa + wb) / 2, q = Math.min(mid * 0.36, h * 0.3);
        const holes = q < 0.12 ? [] : [foil(0, h * 0.5, q, 4, 4)];
        m.plate(f, [[-wa / 2, 0], [wa / 2, 0], [wb / 2, h], [-wb / 2, h]], holes, -0.12, 0, SPIRE, true);
        if (k) m.rod(V(-wa / 2, 0, 0).applyMatrix4(f), V(wa / 2, 0, 0).applyMatrix4(f), 0.09, SPIRE, 4);
      }
      for (let k = 0; k < 17; k++) { const y = y0 + (y1 - y0) * (k + 0.6) / 17.6, p = P(y); m.crocket(at(p.x, p.y, p.z, a).multiply(new THREE.Matrix4().makeRotationX(-tilt)).multiply(at(0, 0, 0.08)), 0.62 - 0.018 * k, SPIRE); }
    });
  }
}
/** průčelí hlavní lodi mezi věžemi: portál, růžice, galerie a štít; střed v rámci severní věže běžného modelu */
function westFront(m: Mason): void {
  const f = at(-5.3, 0, -10.75, -Math.PI / 2), span = 12.4, eave = 38.2, top = 51.9, y = 22.9, r = 5.35;
  const door = gothicArch(4.4, 5.2, 0.95, 10), inner = gothicArch(3.4, 4.9, 0.95, 10), g = tr(f, 0, 0.1), circle = ellipse(0, y, r, r, 40);
  // zeď lodi je 0,35 m za lícem, portál a růžice proto nejsou hlubší
  m.wall(f, slab(span, -m.under, 16.2), [shift(door, 0, 0.1)], FRESH); m.wall(f, slab(span, 16.2, eave), [circle], WALL);
  m.reveal(g, door, 0, -0.16, LACE); m.wall(g, door, [inner], LACE, -0.16); m.reveal(g, inner, -0.16, -0.3, LACE); m.panel(g, inner, -0.29, { ...LACE, color: '#b3a78c' });
  // tympanon a bronzové dveře po stranách středního pilířku
  for (const e of [-1, 1]) { raise(m, g, e * 0.88 - 0.68, e * 0.88 + 0.68, 0, 4.6, -0.29, -0.22, BRONZE); m.fine(() => { for (let k = 0; k < 5; k++) m.trim(tr(g, 0, 0, -0.22), slabAt(e * 0.88, 0.25 + k * 0.88, 0.8, 0.66), [[0, 0], [0, 0.05], [0.06, 0.05], [0.08, 0]], BRONZE, true); }); }
  raise(m, g, -0.17, 0.17, 0, 4.6, -0.29, -0.1, LACE); raise(m, g, -1.7, 1.7, 4.6, 4.95, -0.29, -0.14, LACE);
  // reliéf tympanonu: dvě řady postav jen v náznaku
  m.fine(() => { for (const [y0, n, step, h] of [[5.02, 9, 0.33, 0.85], [6.05, 7, 0.32, 0.85], [7, 3, 0.34, 0.8]]) {
    raise(m, g, -n * step / 2, n * step / 2, y0 - 0.06, y0, -0.29, -0.12, PALE_LACE);
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * step, k = h * (0.86 + 0.14 * Math.sin(i * 2.3 + n)), p = V(x, y0, -0.2).applyMatrix4(g); m.loft(p.x, p.z, [[0.15, p.y], [0.12, p.y + k * 0.55], [0.05, p.y + k * 0.8]], 5, PALE_LACE, i, true); m.ball(p.x, p.y + k * 0.88, p.z, 0.075, PALE_LACE, 6); }
  } });
  // štíhlé přípory po stranách portálu s hlavicemi a drobnými štíty nad nimi
  m.fine(() => { for (const e of [-1, 1]) for (let k = 0; k < 4; k++) { const x = e * (4.15 + k * 0.46); raise(m, f, x - 0.08, x + 0.08, 0, 14.6, 0, 0.16, PALE_LACE); raise(m, f, x - 0.15, x + 0.15, 5.2, 5.9, 0, 0.26, PALE_LACE); } });
  for (const [p, z] of [[door, 0], [inner, -0.16]] as const) m.trim(tr(g, 0, 0, z), jambs(p), HOOD, LACE);
  portal(m, f, [7.6, 6.5, 5.4, 4.4], 5.2, 0.85, 8.6, 7.6, 17.4);
  m.balustrade([[-5.62, -10.75 - span / 2], [-5.62, -10.75 + span / 2]], 16.4, 1, LACE, { closed: false, t: 0.14, cell: 0.8 });
  m.reveal(f, circle, 0, -0.3, LACE); m.panel(f, circle, -0.29, GLASS);
  // růžice: střední kruh, věnec osmi velkých kruhů a mezi nimi trojlisty
  const BAR: Profile = [[-0.1, -0.2], [-0.08, 0.04], [0.08, 0.04], [0.1, -0.2]], ring8 = Array.from({ length: 8 }, (_, i) => (i + 0.5) * Math.PI / 4);
  m.trim(f, circle, HOOD, LACE, true); m.trim(f, ellipse(0, y, r * 0.93, r * 0.93, 40), BAR, LACE, true); m.trim(f, ellipse(0, y, r * 0.37, r * 0.37, 28), BAR, LACE, true);
  for (const a of ring8) m.trim(f, ellipse(Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65, r * 0.255, r * 0.255, 18), BAR, LACE, true);
  m.fine(() => {
    const c = tr(f, 0, y, -0.12), CUSP: Profile = [[-0.02, -0.08], [-0.02, 0.08], [0.09, 0.08], [0.11, -0.08]];
    for (const a of ring8) {
      const at0 = (q: number, w = a): P2 => [Math.cos(w) * r * q, Math.sin(w) * r * q];
      m.trim(c, foil(...at0(0.65), r * 0.21, 6, 4, a), CUSP, LACE, true); m.trim(c, foil(...at0(0.65), r * 0.08, 4, 3, a), CUSP, LACE, true);
      m.trim(c, foil(...at0(0.84, a + Math.PI / 8), r * 0.075, 3, 4, a), CUSP, LACE, true); m.trim(c, foil(...at0(0.455, a + Math.PI / 8), r * 0.05, 3, 3, a), CUSP, LACE, true);
      m.trim(c, foil(...at0(0.24), r * 0.085, 3, 4, a), CUSP, LACE, true);
    }
    m.trim(c, foil(0, 0, r * 0.13, 8, 4), CUSP, LACE, true);
    for (const e of [-1, 1]) for (const q of [-1, 1]) m.trim(f, foil(e * (span / 2 - 1.05), y + q * 5, 0.75, 3, 4), [[0, 0], [0, 0.1], [0.08, 0.1], [0.1, 0]], LACE, true);
    for (let i = 0; i < 12; i++) blind(m, f, (i - 5.5) * span / 12, 29.9, 0.7, 3.3);
    for (let i = 0; i < 12; i++) blind(m, f, (i - 5.5) * span / 12, 35, 0.7, 2.6);
  });
  for (const yy of [16.2, 29.3, 34.4]) m.trim(tr(f, 0, yy), [[-span / 2, 0], [span / 2, 0]], [[-0.25, 0], [0, 0.26], [0.14, 0.22], [0.2, 0]], DARK);
  const W = span / 2;
  m.wall(f, [[-W, eave], [W, eave], [0, top]], [], WALL);
  m.trim(f, [[W + 0.1, eave - 0.1], [0, top + 0.2], [-W - 0.1, eave - 0.1]], [[0, -0.4], [0, 0.24], [0.2, 0.3], [0.26, -0.4]], DARK);
  m.balustrade([[-5.6, -10.75 - W], [-5.6, -10.75 + W]], eave, 1.25, LACE, { closed: false, t: 0.16, cell: 0.95 });
  m.fine(() => {
    for (let i = -3; i <= 3; i++) { const h = (top - eave) * (1 - Math.abs(i) * 1.45 / W) - 2.6; blind(m, f, i * 1.45, eave + 1.5, 1.05, h); }
    for (const e of [-1, 1]) for (let i = 0; i < 12; i++) { const k = (i + 0.6) / 12.5; m.crocket(tr(f, e * (W + 0.2) * (1 - k), eave + (top + 0.2 - eave) * k + 0.1, 0).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.5, DARK); }
  });
  m.finial(-5.3, top + 0.4, -10.75, 0.95, DARK);
}

// ---- Velká jižní věž -----------------------------------------------------------------------------------------------
const PLASTER: Stone = { color: '#c0ad94', layer: LAYER.stucco, soot: 0.22 }, PALE: Stone = { color: '#aaa08a', soot: 0.24 }, HELM: Stone = { ...COPPER, color: '#7fb39d' }, HELM_DARK: Stone = { ...COPPER, color: '#5d8a78' };
/** obrys předsazeného spodku (OSM 1568419065) jako v towerModels.VITUS_BASE */
const BASE = [9.15, 15.91, 8.05, 15.7, 7.26, 16.35, 6.58, 15.87, 7.08, 15.42, 7.19, 11.6, -2.08, 11.39, -2.33, 15.05, -1.91, 15.33, -2.57, 15.93, -4, 15.47, -4.8, 16.13, -5.86, 15.28, -5.1, 14.72,
  -4.99, 12.51, -6.13, 11.31, -10.4, 11.24, -10.97, 11.88, -11.81, 11.01, -11.11, 10.86, -11.27, 9.08, -11.64, 8.93, -10.86, 8.05, -10.6, 8.48, -10.68, 5.65, -11.68, 4.94, -11.13, 4.08, -10.43, 3.93, -10.51, -9,
  -10.99, -9.4, -10.99, -9.94, -9.9, -10.8, -9.53, -10.12, 7.78, -9.87, 7.8, -10.19, 8.55, -10.75, 9.06, -10.66, 10.33, -9.52, 10.37, -9.07, 9.59, -8.19, 9.28, -8.21];

export function vitusMain(m: Mason): void {
  m.coarse = true;
  const base = Array.from({ length: BASE.length / 2 }, (_, i): P2 => [BASE[i * 2], BASE[i * 2 + 1]]);
  m.prism(base, -m.under, 22, OLD); m.course(base, EAVES, 22, DARK); m.course(base, STRING, 3.2, DARK);
  // jižní líc spodku: okno pod věží a okno kaple, oba s kružbou
  const south = at(2.5, 0, 11.52, 0.022), chapel = at(-7.9, 0, 11.3, 0.016);
  for (const [f, x, y, w, h] of [[south, 0, 5, 4.4, 14], [chapel, -0.35, 6, 2.2, 11.5]] as const) {
    const a = gothicArch(w, h - gothicTop(w, 0.95), 0.95, 10), g = tr(f, x, y);
    m.panel(g, a, 0.04, GLASS); m.trim(g, jambs(a), [[-0.12, 0.04], [-0.1, 0.24], [0.08, 0.3], [0.26, 0.16], [0.32, 0]], OLD_LACE);
    m.trim(g, [[-w / 2 - 0.4, 0], [w / 2 + 0.4, 0]], [[-0.3, 0], [0, 0.4], [0.12, 0.3], [0.16, 0]], DARK);
    const n = Math.round(w), hs = h - gothicTop(w, 0.95), cw = w / n;
    for (let i = 1; i < n; i++) raise(m, g, -w / 2 + i * cw - 0.05, -w / 2 + i * cw + 0.05, 0, hs, 0.04, 0.16, OLD_LACE);
    m.fine(() => { for (let i = 0; i < n; i++) m.trim(g, shift(foil(0, 0, cw * 0.36, 3, 4), -w / 2 + (i + 0.5) * cw, hs + 0.1), [[0, 0.04], [0, 0.16], [0.07, 0.16], [0.1, 0.04]], OLD_LACE, true); m.trim(g, foil(0, hs + w * 0.45, w * 0.2, 6, 4), [[0, 0.04], [0, 0.18], [0.1, 0.18], [0.14, 0.04]], OLD_LACE, true); });
  }
  m.balustrade([[-11.2, 8], [-11.2, 11.4], [-5.2, 11.4], [-5.2, 15.2], [-2.2, 15.2], [-2.2, 11.6], [7.2, 11.6], [7.2, 15.6], [9.1, 15.6], [9.1, 8]].reverse() as P2[], 22.1, 1.25, OLD_LACE, { closed: false, t: 0.2, cell: 1 });
  for (const [x, z] of [[8.1, 14.9], [-3.8, 14.7], [-10.9, 11]]) { m.pinnacle(x, z, 22, 1.1, 9, DARK, 0.42, 0, 6); }

  // gotická věž 22–53 m
  const zs = 7.5, zn = -10, hw = 7.25, top = 53;
  faces(-hw, hw, zn, zs).forEach(({ m: f, w }, side) => {
    const holes: P2[][] = [];
    if (side === 0) {
      // velké okno se zlacenou renesanční mříží
      const ww = 4.7, h = gothicWindow(m, f, 0, 24.3, ww, 12 - gothicTop(ww, 0.95), OLD_LACE, { depth: 0.9, splay: 0.4, glass: VOID, trim: HOOD }), g = tr(f, 0, 24.3, -0.42);
      holes.push(h);
      const a = gothicArch(ww, 12 - gothicTop(ww, 0.95), 0.95, 8);
      m.panel(g, a, -0.1, { color: '#5a4218', kind: KIND.paint, rough: 0.5 });
      m.fine(() => {
        const inside = (x: number) => { let y = 0; for (let i = 2; i + 1 < a.length; i++) { const [p, q] = [a[i], a[i + 1]]; if ((x - p[0]) * (x - q[0]) <= 0 && p[0] !== q[0]) y = p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]); } return y; };
        for (let i = 1; i < 8; i++) { const x = -ww / 2 + i * ww / 8; m.rod(V(x, 0, 0).applyMatrix4(g), V(x, inside(x), 0).applyMatrix4(g), 0.035, GOLD, 5); }
        for (let j = 1; j < 14; j++) { const y = j * 0.82, x = a.reduce((s, p, i) => { const q = a[(i + 1) % a.length]; return (p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1] ? Math.max(s, Math.abs(p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]))) : s; }, 0); if (x > 0.2) m.rod(V(-x, y, 0).applyMatrix4(g), V(x, y, 0).applyMatrix4(g), 0.03, GOLD, 5); }
        for (let i = 0; i < 8; i++) for (let j = 0; j < 12; j++) { const x = -ww / 2 + (i + 0.5) * ww / 8, y = (j + 0.5) * 0.82; if (y + 0.35 < inside(x)) m.trim(g, ellipse(x, y, 0.2, 0.28, 8), [[-0.025, 0], [0, 0.05], [0.025, 0]], GOLD, true); }
      });
      // horní pole: hluboký lomený výklenek, dvě mřížovaná okna a velký ciferník
      const n = gothicArch(5, 11.2 - gothicTop(5, 0.95), 0.95, 10), q = tr(f, 0, 41);
      holes.push(shift(n, 0, 41)); m.reveal(q, n, 0, -0.55, OLD_LACE); m.panel(q, n, -0.55, OLD); m.trim(q, jambs(n), HOOD, OLD_LACE);
      const r = tr(q, 0, 0, -0.54);
      for (const e of [-1, 1]) { const b = shift(gothicArch(1.45, 3.1, 0.95, 5), e * 1.05, 0.7); m.panel(r, b, 0.03, { ...GOLD, color: '#6f5a2e', rough: 0.55 }); m.trim(r, b, [[-0.02, 0.03], [0, 0.16], [0.14, 0.16], [0.18, 0]], OLD_LACE, true); }
      clock(m, tr(r, 0, 7.55, 0.04), 1.65, 'hour'); clock(m, tr(f, 0, 39, 0.05), 1.0, 'minute');
      m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 3; i++) m.trim(f, foil(e * (1.95 + i * 0.95), 39, 0.42, 4, 4), [[0, 0], [0, 0.12], [0.07, 0.12], [0.1, 0]], OLD_LACE, true); });
    } else for (const y of side === 2 ? [41] : [25, 40.4]) for (const x of [-3.6, 3.6]) {
      const h = y > 30 ? 9.4 : 10.4, k = y > 30 ? 2.4 : 2.2;
      holes.push(gothicWindow(m, f, x, y, k, h - gothicTop(k, 0.95), OLD_LACE, { depth: 0.7, lights: 2, glass: y > 30 ? LOUVRE : GLASS, trim: HOOD }));
    }
    m.wall(f, slab(w, 21, top), holes, OLD);
    for (const y of [37.4, 40.6]) m.trim(tr(f, 0, y), [[-w / 2, 0], [w / 2, 0]], [[-0.22, 0], [0, 0.24], [0.12, 0.2], [0.18, 0]], DARK);
    m.fine(() => { for (let i = 0, n = Math.round(w / 1.1); i < n; i++) { const x = (i + 0.5) * w / n - w / 2; if (side || Math.abs(x) > 5) blind(m, f, x, 37.7, 0.75, 2.6); } });
  });
  for (const sx of [-1, 1]) for (const [z, sz] of [[zs, 1], [zn, -1]] as const) {
    corner(m, sx * (hw - 1.5), z - sz * 1.5, sx, sz, [[21, 35, 2.75], [35, 45.5, 2.4], [45.5, 52.6, 2.0]], OLD_PIER);
    m.pinnacle(sx * (hw + 0.1), z + sz * 0.95, 34, 0.6, 7, DARK, 0.42, 0, 5); m.pinnacle(sx * (hw + 0.95), z + sz * 0.1, 34, 0.6, 7, DARK, 0.42, 0, 5);
  }
  for (const x of [-3.9, 3.9]) { m.box(x, zs + 0.45, 1.05, 1.1, 21, 48, OLD_PIER); m.pinnacle(x, zs + 0.5, 47.8, 0.85, 7, DARK, 0.42, 0, 6); m.pinnacle(x, zs + 1.05, 35, 0.5, 6, DARK, 0.42, 0, 4); m.fine(() => { for (const y of [23, 29, 36, 42]) blind(m, at(x, 0, zs + 1), 0, y, 0.55, 5); }); }
  m.course(rect(0, (zs + zn) / 2, hw * 2, zs - zn), EAVES, top, DARK);

  // renesanční patro s arkádami ochozu
  const w2 = 14.5, d2 = 15.05, top2 = 61.7;
  for (const { m: f, w } of faces(-w2 / 2, w2 / 2, -d2 / 2, d2 / 2)) {
    const holes: P2[][] = [];
    for (const x of [-2.9, 0, 2.9]) {
      const h = shift(roundArch(1.75, 2.75, 8), x, 56.2); holes.push(h); m.reveal(f, h, 0, -0.7, PALE); m.panel(f, h, -0.68, VOID);
      m.trim(f, jambs(h), [[0, 0], [0, 0.09], [0.16, 0.11], [0.22, 0]], PALE);
      m.fine(() => { for (let i = 0; i < 5; i++) m.rod(V(x - 0.7 + i * 0.35, 56.2, -0.12).applyMatrix4(f), V(x - 0.7 + i * 0.35, 57.2, -0.12).applyMatrix4(f), 0.07, PALE, 6); raise(m, f, x - 0.88, x + 0.88, 57.2, 57.36, -0.25, 0.05, PALE); raise(m, f, x - 0.14, x + 0.14, 59.75, 60.35, 0, 0.16, PALE); });
    }
    m.wall(f, slab(w, 52.8, top2), holes, PLASTER);
    for (const x of [-4.4, -1.45, 1.45, 4.4]) raise(m, f, x - 0.28, x + 0.28, 55.2, 60.6, 0, 0.14, PALE);
    for (const [y, o] of [[54.9, 0.16], [60.6, 0.2]]) m.trim(tr(f, 0, y), [[-w / 2, 0], [w / 2, 0]], [[-0.2, 0], [-0.08, o], [0.12, o + 0.04], [0.18, 0]], PALE);
  }
  m.course(rect(0, 0, w2, d2), [[0, -0.8], [0.15, -0.65], [0.2, -0.4], [0.62, -0.18], [0.72, 0], [0.66, 0.12], [-1.2, 0.5]], top2, PALE);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) turret(m, sx * 6.4, sz * 6.6, sx, sz);
  helmet(m);
}
/** nárožní věžička s měděnou cibulí a lucernou */
function turret(m: Mason, x: number, z: number, sx: number, sz: number): void {
  const r = 1.85, ap = r * Math.cos(Math.PI / 8);
  m.loft(x, z, [[0.4, 49.4], [0.9, 50.2], [1.5, 51], [r, 51.8], [r, 63.2]], 8, PLASTER);
  for (const y of [54.9, 60.6]) m.course(ngon(x, z, r, 8), [[0, -0.15], [0.12, -0.05], [0.16, 0.08], [0, 0.18]], y, PALE);
  for (const yaw of [Math.atan2(sx, 0), Math.atan2(0, sz), Math.atan2(sx, sz)]) { const f = at(x, 0, z, yaw).multiply(at(0, 0, ap)), h = shift(roundArch(0.62, 1, 6), 0, 57.1); m.panel(f, h, 0.02, VOID); m.trim(f, h, [[0, 0], [0, 0.08], [0.12, 0.08], [0.15, 0]], PALE, true); }
  m.course(ngon(x, z, r, 8), [[0, -0.35], [0.12, -0.25], [0.2, 0], [0.3, 0.14], [-0.4, 0.3]], 63.2, PALE);
  m.loft(x, z, [[1.75, 63.4], [1.5, 63.8], [1.35, 64.2], [1.8, 64.7], [1.98, 65.3], [1.85, 65.95], [1.35, 66.6], [0.8, 67.1], [0.5, 67.6], [0.42, 68]], 16, HELM, 0, true);
  m.loft(x, z, [[0.44, 68], [0.6, 68.15], [0.6, 68.3], [0.42, 68.4], [0.42, 69.1], [0.58, 69.2], [0.5, 69.6], [0.22, 70.3], [0.06, 71.4]], 12, HELM_DARK, 0, true);
  m.ball(x, 71.5, z, 0.2, GOLD, 12); m.rod(V(x, 71.6, z), V(x, 72.6, z), 0.035, GOLD, 5);
}
/** Pacassiho helmice: zvonovitá báň, dvě lucerny s arkádami, cibulka, zlatá koule a lev */
function helmet(m: Mason): void {
  const c8 = Math.cos(Math.PI / 8);
  m.loft(0, 0, [[7.1, 62.1], [6.75, 62.7], [6.1, 63.6], [5.35, 64.7], [4.75, 65.7], [4.5, 66.2]], 8, HELM);
  m.loft(0, 0, [[4.7, 66.1], [4.85, 66.4], [4.8, 66.9], [4.55, 67.6], [4.1, 68.4], [3.55, 69.1], [3.25, 69.5]], 8, HELM);
  m.course(ngon(0, 0, 3.4, 8), [[0, -0.3], [0.25, -0.15], [0.35, 0.05], [0.3, 0.16], [-0.8, 0.2]], 69.6, HELM_DARK);
  m.balustrade(ngon(0, 0, 3.55, 8), 69.8, 1, HELM_DARK, { t: 0.1, cell: 0.55, lancets: true });
  for (const [y0, y1, r, hw, top] of [[69.8, 74.7, 2.75, 1.05, 3.05], [79.1, 82.5, 1.5, 0.6, 1.8]] as const) {
    const ap = r * c8, sw = 2 * r * Math.sin(Math.PI / 8);
    m.prism(ngon(0, 0, r * 0.62, 8), y0, y1, VOID, false);
    for (let i = 0; i < 8; i++) {
      const f = at(0, 0, 0, i * Math.PI / 4).multiply(at(0, 0, ap)), h = shift(roundArch(hw, (y1 - y0) * 0.55, 8), 0, y0 + (y1 - y0) * 0.16), a = i * Math.PI / 4 + Math.PI / 8;
      m.plate(f, slab(sw, y0, y1), [h], -0.22, 0, HELM); m.trim(f, jambs(h), [[0, 0], [0, 0.07], [0.09, 0.07], [0.12, 0]], HELM_DARK);
      m.rod(V(Math.sin(a) * (r + 0.05), y0, Math.cos(a) * (r + 0.05)), V(Math.sin(a) * (r + 0.05), y1, Math.cos(a) * (r + 0.05)), r * 0.06, HELM_DARK, 8);
    }
    m.course(ngon(0, 0, r, 8), [[0, -0.3], [0.12, -0.2], [0.18, 0], [top - r + 0.1, 0.15], [top - r + 0.12, 0.32], [-r * 0.4, 0.4]], y1, HELM_DARK);
  }
  m.loft(0, 0, [[3.05, 75], [3, 75.6], [2.75, 76.3], [2.25, 77.1], [1.75, 77.9], [1.5, 78.6], [1.45, 79.15]], 8, HELM);
  m.loft(0, 0, [[1.75, 82.8], [1.6, 83.5], [1.15, 84.4], [0.72, 85.3], [0.5, 86.2], [0.8, 86.9], [0.84, 87.5], [0.6, 88.3], [0.28, 89.1], [0.16, 92.2]], 16, HELM, 0, true);
  m.ball(0, 92.5, 0, 0.45, GOLD, 18);
  // lev s korunkou je zjednodušená silueta, 3,5 m vysoká
  const f = at(0, 0, 0, Math.PI / 2), lion: P2[] = [[-0.45, 92.9], [0.3, 92.9], [0.42, 93.7], [0.75, 94.2], [0.55, 94.5], [0.4, 94.4], [0.42, 95.1], [0.55, 95.6], [0.3, 96], [-0.1, 95.95], [-0.25, 95.3], [-0.35, 94.4], [-0.75, 95.1], [-0.95, 94.7], [-0.6, 93.8]];
  m.plate(f, lion, [], -0.13, 0.13, GOLD, true); m.reveal(f, lion, -0.13, 0.13, GOLD);
  for (const e of [0, 0.18, 0.36]) m.tri(V(-0.02 + e, 95.95, 0).applyMatrix4(f), V(0.16 + e, 95.95, 0).applyMatrix4(f), V(0.07 + e, 96.45, 0).applyMatrix4(f), GOLD);
}
