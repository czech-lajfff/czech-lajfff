// Židovská radnice s Vysokou synagogou podrobně (Maiselova 18, přestavba Josef Schlesinger 1763–1765): rokokové šambrány, pilastry
// s volutami, vikýře, hebrejské hodiny nad Červenou a dřevěná věž s pavlačí. Půdorys, střechy a výšky sdílí s běžným modelem
// (josefovPlan.ts), členění je z fotografií. Pamětní desky a nápisy jsou prázdné; dvorní strany a sousední dům obce jsou odhad.
import * as THREE from 'three';
import { edges, HEBREW_CLOCK, roofAt, TOWN_AXES, TOWN_BREAK, TOWN_CLOCK, TOWN_DORMERS, TOWN_HALL, TOWN_PIERS, TOWN_TOWERS, type Edge } from '../../josefovPlan';
import { HEBREW_CLOCK_NUMERALS, HEBREW_STROKES, jewishClockNumeralPositions } from '../../jewishTownHallClock';
import { clockFace } from './clock';
import { CLEAR, GOLD, IRON } from './gothic';
import { KIND, LAYER, at, area, ellipse, offset, roundArch, shift, square, type Mason, type P2, type Profile, type Stone } from './mason';
import { METAL, both, edgeFrame, roofOf, wallOf } from './josefov';
import { leaf, volute } from './ornament';
import { V, block, bud, tr } from './palace';
import { pipe } from './staronova';

const BLUE: Stone = { color: '#b9c5c9', layer: LAYER.stucco, rough: 0.93, soot: 0.08 }, TRIM: Stone = { color: '#ddd8cd', layer: LAYER.stucco, rough: 0.9, soot: 0.1 }, OCHRE: Stone = { color: '#c3a884', layer: LAYER.stucco, rough: 0.95, soot: 0.16 }, SALMON: Stone = { color: '#d2a593', layer: LAYER.stucco, rough: 0.93, soot: 0.08 };
const TILES: Stone = { color: '#a2523a', layer: LAYER.tile, rough: 0.86 }, SHEET: Stone = { color: '#4f5254', layer: LAYER.slate, rough: 0.5 }, PLANK: Stone = { color: '#4b423b', layer: LAYER.wood, rough: 0.7 }, FRAME: Stone = { color: '#d9d5c8', kind: KIND.paint, rough: 0.6 }, LEAD: Stone = { color: '#5b5f61', kind: KIND.paint, metal: 0.3, rough: 0.55 };
const GILT: Stone = { ...GOLD, color: '#c9a04a', rough: 0.42 }, DIAL: Stone = { color: '#20242b', kind: KIND.paint, rough: 0.5 }, PLAQUE: Stone = { color: '#8f8a7e', rough: 0.6 }, DARK: Stone = { color: '#191817', kind: KIND.paint };
/** kancelář svítí / je zhasnutá; díl záře skla řídí windowLight.ts */
const OFFICE: Stone = { ...CLEAR, soot: 0.5 }, NIGHT: Stone = { ...CLEAR, soot: 0.04 };
const FOOT = -1.2, STREET = 3.05;
type M4 = THREE.Matrix4;
const glassOf = (i: number): Stone => (((i * 7919 + 5) % 17) % 5 < 2 ? OFFICE : NIGHT);
const slab = (w: number, y0: number, y1: number): P2[] => [[-w, y0], [w, y0], [w, y1], [-w, y1]];
const turn = (a: number): M4 => new THREE.Matrix4().makeRotationZ(a);

/** dřevěné okno v ostění: sklo, bílý rám, sloupek, poutec a spodní příčle; `o` je světlost otvoru od parapetu */
function sash(m: Mason, g: M4, o: P2[], glass: Stone, front: number, s: Stone): void {
  const w = Math.max(...o.map((p) => p[0])), h = Math.max(...o.map((p) => p[1])), d = -0.2;
  m.reveal(g, o, front, d, s); m.panel(g, o, d, glass); m.plate(g, o, [offset(o, -0.06)], d, d + 0.06, FRAME);
  m.fine(() => { block(m, g, -0.035, 0.035, 0.05, h - 0.04, d, d + 0.075, FRAME); block(m, g, -w + 0.05, w - 0.05, h * 0.62, h * 0.62 + 0.08, d, d + 0.09, FRAME); block(m, g, -w + 0.05, w - 0.05, h * 0.3, h * 0.3 + 0.035, d, d + 0.05, FRAME); });
}
/** zvlněná stříška nad oknem: rovná křídla a segment uprostřed, krytá plechem */
function hood(m: Mason, g: M4, w: number, y: number, rise: number, out: number): void {
  const path: P2[] = []; for (let i = 0; i <= 14; i++) { const t = 1 - i / 7, a = Math.abs(t); path.push([t * w, y + (a > 0.72 ? 0 : rise * Math.cos(a / 0.72 * Math.PI / 2) ** 0.8)]); }
  m.trim(g, path, [[-0.12, 0.05], [-0.1, 0.12], [-0.03, 0.14], [0, out * 0.7], [0.06, out], [0.12, out]], TRIM); m.trim(g, path, [[0.12, out + 0.03], [0.15, out + 0.03], [0.2, 0.04], [0.2, 0]], SHEET);
}
/** okno 1. patra: šambrána s uchy, prolamovaná suprafenestra a zvlněná stříška; `round` má půlkruhový záklenek */
function grand(m: Mason, f: M4, x: number, y: number, round: boolean, glass: Stone): P2[] {
  const g = tr(f, x, y), a = 0.53, h = 1.98, o: P2[] = round ? roundArch(a * 2, h - a, 12) : slab(a, 0, h), e = 0.05;
  const half: P2[] = round ? [[a + 0.2, 0], [a + 0.2, 1.75], [a + 0.12, 2.05], [a - 0.02, 2.35], [a + 0.02, 2.62], [a + 0.1, 2.75]]
    : [[a + 0.2, 0], [a + 0.2, h - 0.35], [a + 0.27, h - 0.35], [a + 0.27, h + 0.22], [a + 0.12, h + 0.34], [a, h + 0.52], [a - 0.02, h + 0.68], [a + 0.08, h + 0.82]];
  m.plate(g, both(half), [o], 0, e, TRIM); sash(m, g, o, glass, e, TRIM);
  m.trim(g, o.slice(1).concat(round ? [] : [o[0]]), [[0, e], [0.02, e + 0.03], [0.1, e + 0.03], [0.12, e]], TRIM);
  // vykrojené zrcadlo suprafenestry
  if (!round) m.fine(() => m.trim(g, [[a - 0.12, h + 0.26], [0.2, h + 0.26], [0.12, h + 0.33], [-0.12, h + 0.33], [-0.2, h + 0.26], [-a + 0.12, h + 0.26]].reverse() as P2[], [[-0.012, e], [-0.012, e + 0.02], [0.012, e + 0.02], [0.012, e]], TRIM));
  hood(m, g, a + 0.36, half[half.length - 1][1] + 0.06, 0.24, 0.27);
  return shift(o, x, y);
}
/** okno 2. patra: rovná šambrána s uchy, klenák do římsy, podokenice s čabrakou */
function upper(m: Mason, f: M4, x: number, y: number, key: boolean, glass: Stone): P2[] {
  const g = tr(f, x, y), a = 0.5, h = 1.75, o = slab(a, 0, h), e = 0.05;
  m.plate(g, both([[a + 0.17, 0], [a + 0.17, h - 0.45], [a + 0.23, h - 0.45], [a + 0.23, h + 0.2]]), [o], 0, e, TRIM); sash(m, g, o, glass, e, TRIM); m.trim(g, o.slice(1).concat([o[0]]), [[0, e], [0.02, e + 0.03], [0.09, e + 0.03], [0.11, e]], TRIM);
  if (key) { m.plate(g, [[-0.15, h - 0.02], [0.15, h - 0.02], [0.24, h + 0.52], [-0.24, h + 0.52]], [], 0, 0.15, TRIM); m.fine(() => { for (const u of [-0.07, 0.07]) block(m, g, u - 0.02, u + 0.02, h + 0.05, h + 0.45, 0.15, 0.17, TRIM); }); }
  else m.fine(() => { m.ball(...V(0, h + 0.33, 0.03).applyMatrix4(g).toArray(), 0.09, TRIM, 8); for (const s of [-1, 1]) volute(m, tr(g, s * 0.17, h + 0.33, 0.01), 0.08, 0.04, TRIM, 1.1, s); });
  // parapet s plechem a vykrajovaná čabraka
  m.trim(g, [[a + 0.3, -0.12], [-a - 0.3, -0.12]], [[0, 0], [0.02, 0.1], [0.09, 0.16]], TRIM); m.trim(g, [[a + 0.3, -0.03], [-a - 0.3, -0.03]], [[0, 0.17], [0.03, 0.17], [0.05, 0]], LEAD);
  const lace = both([[0.02, -0.66], [0.1, -0.56], [0.2, -0.56], [0.27, -0.48], [0.4, -0.52], [0.47, -0.42], [0.6, -0.38], [a + 0.18, -0.12]].map(([u, v]): P2 => [u, v])); m.plate(g, lace, [], 0, 0.045, TRIM); m.fine(() => { m.trim(g, ellipse(0, -0.33, 0.075, 0.1, 12), [[-0.02, 0.045], [-0.01, 0.075], [0.02, 0.045]], TRIM, true); m.ball(...V(0, -0.7, 0.03).applyMatrix4(g).toArray(), 0.035, TRIM, 6); });
  return shift(o, x, y);
}
/** přízemní okno: rovný rám s uchy ke kordonu, konzolový klenák a mříž z prohýbaných prutů; `blind` nese desku bez textu */
function ground(m: Mason, f: M4, x: number, y: number, blind = false): P2[] | null {
  const g = tr(f, x, y), a = 0.5, h = 2, o = slab(a, 0, h), e = 0.09;
  m.plate(g, both([[a + 0.19, -0.02], [a + 0.19, h + 0.2], [a + 0.12, h + 0.32], [a + 0.18, h + 0.55], [a + 0.05, h + 0.72], [0.18, h + 0.62]]), blind ? [] : [o], 0, e, TRIM);
  m.plate(g, [[-0.13, h + 0.06], [0.13, h + 0.06], [0.17, h + 0.66], [-0.17, h + 0.66]], [], e, 0.2, TRIM); m.fine(() => { for (const u of [-0.08, 0, 0.08]) block(m, g, u - 0.022, u + 0.022, h + 0.2, h + 0.56, 0.2, 0.225, TRIM); });
  m.trim(g, [[a + 0.27, -0.12], [-a - 0.27, -0.12]], [[0, 0], [0.02, 0.14], [0.1, 0.17], [0.12, 0]], TRIM);
  if (blind) { m.panel(g, slab(a * 0.66, 0.35, h - 0.35), e + 0.02, PLAQUE); m.trim(g, slab(a * 0.66, 0.35, h - 0.35), [[-0.02, e], [-0.02, e + 0.04], [0.05, e + 0.04], [0.05, e]], TRIM, true); return null; }
  m.reveal(g, o, e, -0.22, TRIM); m.panel(g, o, -0.2, NIGHT);
  m.fine(() => {
    // svislé pruty vlní v kosočtvercích, vodorovné je drží
    const P = (u: number, v: number) => V(u, v, -0.02).applyMatrix4(g), n = 5, k = 12;
    for (let i = 0; i <= n; i++) for (let j = 0; j < k; j++) { const u = (q: number) => Math.max(-a, Math.min(a, -a + 2 * a * i / n + ((i + q) % 2 ? 0.055 : -0.055))); m.rod(P(u(j), h * j / k), P(u(j + 1), h * (j + 1) / k), 0.012, IRON, 4); }
    for (const v of [0.02, h * 0.34, h * 0.67, h - 0.02]) m.rod(P(-a, v), P(a, v), 0.013, IRON, 4);
  });
  return shift(o, x, y);
}
/** portál: polopilíře s konzolovou hlavicí, segmentový oblouk, prohnutá stříška a zlacený znak; `door` má vrata, jinak mříž */
function portal(m: Mason, f: M4, x: number, door: boolean): P2[] {
  const g = tr(f, x, STREET + (door ? 0 : 1.75)), a = 0.62, h = door ? 3.35 : 1.95, o = roundArch(a * 2, h - 0.35, 12, 0.35 / a), top = 7.85 - STREET - (door ? 0 : 1.75), base = STREET - 3.2 + (door ? 0 : -1.75);
  m.plate(g, both([[a + 0.42, door ? 0 : -0.05], [a + 0.42, top - 0.35]]), [o], 0, 0.1, TRIM); m.reveal(g, o, 0.1, -0.26, TRIM); m.trim(g, o.slice(1), [[0, 0.1], [0.02, 0.15], [0.14, 0.15], [0.16, 0.1]], TRIM);
  if (door) { m.panel(g, o, -0.24, PLANK); m.fine(() => { for (const s of [-1, 1]) for (const [v0, v1] of [[0.15, 0.95], [1.1, 2.1]]) m.trim(g, [[s * 0.3 - 0.21, v0], [s * 0.3 + 0.21, v0], [s * 0.3 + 0.21, v1], [s * 0.3 - 0.21, v1]], [[-0.04, -0.24], [-0.02, -0.18], [0.02, -0.18], [0.03, -0.24]], PLANK, true); block(m, g, -a, a, 2.25, 2.36, -0.24, -0.12, PLANK); }); }
  else { m.panel(g, o, -0.24, NIGHT); m.fine(() => { const P = (u: number, v: number) => V(u, v, -0.03).applyMatrix4(g); for (let i = -4; i <= 4; i++) { const u = i * a / 4.5; m.rod(P(u, 0), P(u, h - 0.35 * (u / a) ** 2 - 0.02), 0.013, IRON, 4); } for (let v = 0.2; v < h - 0.2; v += 0.33) m.rod(P(-a, v), P(a, v), 0.013, IRON, 4); }); }
  for (const s of [-1, 1]) {
    const c = s * (a + 0.38); block(m, g, c - 0.17, c + 0.17, base, top - 1.05, 0, 0.2, TRIM); block(m, g, c - 0.21, c + 0.21, base, base + 0.35, 0, 0.26, TRIM); block(m, g, c - 0.21, c + 0.21, top - 0.42, top - 0.28, 0, 0.32, TRIM); block(m, g, c - 0.16, c + 0.16, top - 1.05, top - 0.42, 0, 0.16, TRIM);
    m.fine(() => { for (const e of [-1, 1]) volute(m, tr(g, c + e * 0.1, top - 0.55, 0.16), 0.09, 0.1, TRIM, 1.2, e); leaf(m, tr(g, c, top - 1.0, 0.17), 0.24, 0.36, 0.1, TRIM, 3, 4); });
    m.far(() => block(m, g, c - 0.17, c + 0.17, top - 0.95, top - 0.45, 0.16, 0.27, TRIM));
  }
  hood(m, g, a + 0.85, top - 0.18, 0.62, 0.42);
  // zlacený trojúhelník s paprsky v kartuši
  const e = tr(g, 0, top - 0.33, 0.12); m.fine(() => { for (const s of [-1, 1]) for (const [u, v, r] of [[0.2, 0.05, 0.8], [0.2, -0.12, 1.5]] as const) leaf(m, tr(e, s * u, v).multiply(turn(-s * r)), 0.14, 0.3, 0.07, TRIM, 2, 4); m.panel(e, [[-0.16, -0.12], [0.16, -0.12], [0, 0.16]], 0.05, GILT); });
  return shift(o, x, g.elements[13] - f.elements[13]);
}
/** pilastr 1. a 2. patra s volutovou hlavicí a trojím kladím nad ní */
function pilaster(m: Mason, f: M4, x: number, w = 0.36): void {
  const g = tr(f, x, 0); block(m, g, -w, w, 8.6, 13.75, 0, 0.12, TRIM); block(m, g, -w - 0.05, w + 0.05, 8.6, 8.9, 0, 0.16, TRIM); block(m, g, -w - 0.03, w + 0.03, 13.62, 13.72, 0, 0.17, TRIM);
  block(m, g, -w + 0.02, w - 0.02, 13.72, 14.4, 0, 0.14, TRIM); block(m, g, -w - 0.1, w + 0.1, 14.36, 14.46, 0, 0.27, TRIM); block(m, g, -w, w, 14.46, 14.72, 0, 0.15, TRIM); block(m, g, -w - 0.03, w + 0.03, 14.72, 14.95, 0, 0.19, TRIM); block(m, g, -w - 0.06, w + 0.06, 14.95, 15.25, 0, 0.23, TRIM);
  m.fine(() => { for (const s of [-1, 1]) volute(m, tr(g, s * (w - 0.06), 14.2, 0.13), 0.17, 0.12, TRIM, 1.6, s); for (const u of [-0.22, 0, 0.22]) leaf(m, tr(g, u, 13.74, 0.14), 0.2, 0.34, 0.08, TRIM, 2, 4); bud(m, tr(g, 0, 14.12, 0.14), 0.2, 0.2, 0.09, TRIM); });
  m.far(() => { for (const s of [-1, 1]) block(m, g, s * (w - 0.06) - 0.15, s * (w - 0.06) + 0.15, 14.02, 14.34, 0.1, 0.24, TRIM); });
  // přízemní pilíř pod ním
  block(m, g, -w - 0.03, w + 0.03, FOOT, 7.7, 0, 0.11, TRIM);
}
/** kordony, bosované spáry, výplně pod okny a korunní římsa radniční stěny */
function dress(m: Mason, f: M4, len: number, us: readonly number[], piers: readonly number[], corner: boolean): void {
  // vodorovné články obíhají nároží jedním tahem
  const w = TOWN_HALL.wing.p, plan: P2[] = [[w[8], w[9]], [w[0], w[1]], [w[2], w[3]]], line = (y: number, p: Profile, s = TRIM) => m.course(plan, p.map(([u, d]): P2 => [d, u]), y, s, false);
  if (area([...plan]) < 0) plan.reverse();
  if (corner) {
  line(7.62, [[0, 0], [0.04, 0.08], [0.12, 0.12], [0.2, 0.2], [0.26, 0.2]]); line(7.88, [[0, 0.21], [0.02, 0.21], [0.09, 0]], LEAD); line(8.42, [[0, 0], [0.03, 0.07], [0.09, 0.12], [0.15, 0.13]]); line(8.57, [[0, 0.14], [0.02, 0.14], [0.05, 0]], LEAD);
  line(15.05, [[0, 0], [0.03, 0.08], [0.2, 0.1], [0.24, 0.16], [0.34, 0.18], [0.45, 0.28], [0.56, 0.34], [0.62, 0.42], [0.76, 0.46], [0.86, 0.46], [0.88, 0]]);
  }
  const a = len / 2 + 0.02; m.trim(f, [[a, FOOT], [-a, FOOT]], [[0, 0], [0, 0.09], [STREET + 0.55 - FOOT, 0.09], [STREET + 0.6 - FOOT, 0]], BLUE);
  for (const u of us) m.fine(() => m.trim(f, [[u - 0.52, 8.02], [u - 0.44, 7.95], [u + 0.44, 7.95], [u + 0.52, 8.02], [u + 0.52, 8.29], [u + 0.44, 8.36], [u - 0.44, 8.36], [u - 0.52, 8.29]], [[-0.02, 0], [-0.015, 0.025], [0.02, 0.025], [0.025, 0]], TRIM, true));
  m.fine(() => { const cuts = [...us.map((u): P2 => [u - 0.72, u + 0.72]), ...piers.map((u): P2 => [u - 0.4, u + 0.4])].sort((p, q) => p[0] - q[0]); for (let y = STREET + 0.95; y < 7.5; y += 0.46) { let x = -len / 2; for (const [c, d] of [...cuts, [len / 2, len / 2] as P2]) { if (c - x > 0.08) m.trim(f, [[c, y], [x, y]], [[0, 0], [0, 0.006], [0.03, 0.006], [0.03, 0]], { ...BLUE, color: '#7f898c' }); x = Math.max(x, d); } } });
}
/** přesah prejzů přes římsu (vně = vpravo od cesty) s konci tašek, na okapu se žlabem */
function lip(m: Mason, run: P2[], y: number, out: number, back: number, rise: number, gutter = false): void {
  m.course(run, [...(gutter ? [[0.1, -0.06] as P2] : []), [out, -0.06], [out, 0], [-back, rise]], y, TILES, false); if (gutter) m.course(run, [[out - 0.04, -0.14], [out + 0.08, -0.14], [out + 0.12, -0.02], [out + 0.09, -0.02], [out, -0.08]], y, METAL, false);
  const h = (d: number) => y + rise * (out - d) / (out + back);
  m.fine(() => { for (let k = 1; k < run.length; k++) { const [ax, az] = run[k - 1], [bx, bz] = run[k], l = Math.hypot(bx - ax, bz - az), ox = (bz - az) / l, oz = -(bx - ax) / l, n = Math.round(l / 0.22), a = out + 0.04, b = Math.max(-back, out - 0.5); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; m.rod(V(x + ox * a, h(a) + 0.02, z + oz * a), V(x + ox * b, h(b) + 0.02, z + oz * b), 0.075, TILES, 6); } } });
}
/** ozdobný štít vikýře v rovině stěny: boky do střechy, římsa se zvlněním a prejzovou korunou */
function crest(m: Mason, g: M4, half: P2[], w: number, y: number, rise: number, depth: number, s: Stone, holes: P2[][] = []): void {
  const path: P2[] = []; for (let i = 0; i <= 12; i++) { const t = 1 - i / 6, b = Math.abs(t); path.push([t * (w + 0.1), y + (b > 0.74 ? 0 : rise * Math.cos(b / 0.74 * Math.PI / 2))]); }
  m.plate(g, [...half, ...path.map(([u, v]): P2 => [Math.max(-w, Math.min(w, u)), v]), ...[...half].reverse().map(([u, v]): P2 => [-u, v])], holes, -depth, 0.06, s);
  m.trim(g, path, [[-0.16, 0.06], [-0.14, 0.12], [-0.06, 0.15], [0.02, 0.27], [0.1, 0.3], [0.1, -0.2]], TRIM); m.trim(g, path, [[0.02, 0], [0.1, -0.2], [0.1, -depth]], PLANK);
  m.fine(() => { for (let i = 1; i < path.length; i++) { const [ax, ay] = path[i - 1], [bx, by] = path[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.2)); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = ax + (bx - ax) * t, v = ay + (by - ay) * t + 0.14; m.rod(V(x, v, 0.36).applyMatrix4(g), V(x, v + 0.05, -Math.min(0.5, depth)).applyMatrix4(g), 0.085, TILES, 6); } } });
  m.trim(g, path, [[0.1, 0.32], [0.17, 0.32], [0.2, -depth]], TILES);
}
/** vikýř: okno v rámu, boční voluty dosedající na krytinu */
function dormer(m: Mason, f: M4, x: number, wide: boolean): void {
  const g = tr(f, x, 15.92), w = wide ? 2.1 : 0.82, holes = (wide ? [-0.95, 0.95] : [0]).map((u) => { const q = tr(g, u, 0.72), o = slab(0.34, 0, 1.12); m.reveal(q, o, 0.06, -0.18, TRIM); m.panel(q, o, -0.16, NIGHT); m.trim(q, o, [[0, 0.06], [0, 0.1], [0.13, 0.1], [0.15, 0.06]], TRIM, true); m.fine(() => { block(m, q, -0.025, 0.025, 0, 1.12, -0.16, -0.1, FRAME); block(m, q, -0.34, 0.34, 0.55, 0.6, -0.16, -0.1, FRAME); }); return shift(o, u, 0.72); });
  crest(m, g, [[w, 0], [w, 2.15]], w, 2.15, wide ? 0.12 : 0.36, 2.7, wide ? TRIM : BLUE, holes);
  for (const s of [-1, 1]) { block(m, g, s * w - 0.14, s * w + 0.14, 0, 2.0, 0.02, 0.13, TRIM); const o: P2[] = [[0, 0], [0.62, 0], [0.55, 0.2], [0.34, 0.38], [0.2, 0.7], [0.12, 1.15], [0, 1.25]]; m.plate(tr(g, s * w, 0), s > 0 ? o : o.map(([u, v]): P2 => [-u, v]).reverse(), [], -0.3, 0.05, TRIM); m.fine(() => volute(m, tr(g, s * (w + 0.4), 0.18, 0.04), 0.17, 0.07, TRIM, 1.4, s)); }
  block(m, g, -w - 0.62, w + 0.62, 0.02, 0.16, 0, 0.12, TRIM);
  if (!wide) return;
  // střední vikýř má druhý štít s hvězdou
  const t = tr(g, 0, 2.35, -0.3); crest(m, t, [[1.0, 0], [1.0, 1.05]], 1.0, 1.05, 0.34, 2.0, TRIM); for (const s of [-1, 1]) { const o: P2[] = [[0, 0], [0.75, 0], [0.5, 0.2], [0.25, 0.5], [0.1, 0.95], [0, 1.0]]; m.plate(tr(t, s, 0), s > 0 ? o : o.map(([u, v]): P2 => [-u, v]).reverse(), [], -0.3, 0.05, TRIM); }
  m.fine(() => m.trim(t, ellipse(0, 0.72, 0.42, 0.32, 20), [[-0.03, 0.06], [-0.01, 0.1], [0.04, 0.1], [0.06, 0.06]], TRIM, true)); star(m, tr(t, 0, 2.05, -0.1), 0.27); m.rod(V(0, 1.4, -0.1).applyMatrix4(t), V(0, 1.8, -0.1).applyMatrix4(t), 0.025, GILT, 6);
}
/** šesticípá hvězda ze dvou rámů, čitelná z obou stran */
function star(m: Mason, f: M4, r: number): void {
  for (const s of [0, Math.PI]) for (let i = 0; i < 3; i++) { const p = (k: number) => V(Math.sin(s + k * Math.PI * 2 / 3) * r, Math.cos(s + k * Math.PI * 2 / 3) * r, s ? 0.012 : -0.012).applyMatrix4(f); m.rod(p(i), p(i + 1), r * 0.055, GILT, 5); }
}
/** zlacený ciferník s hebrejskými číslicemi; ručičky jdou opačně */
function hebrewClock(m: Mason, f: M4, r: number): void {
  m.panel(f, ellipse(0, 0, r, r, 40), 0, DIAL); m.trim(f, ellipse(0, 0, r, r, 40), [[-0.03, 0], [-0.03, 0.04], [0.02, 0.06], [0.07, 0]], LEAD, true); m.trim(f, ellipse(0, 0, r * 0.94, r * 0.94, 40), [[0, 0.008], [0.012, 0.012], [0.024, 0.008]], GILT, true);
  jewishClockNumeralPositions(r, true).forEach(([x, y], i) => { const letters = HEBREW_CLOCK_NUMERALS[i]; letters.forEach((letter, n) => { const u = x + ((letters.length - 1) / 2 - n) * 0.19; for (const [ax, ay, bx, by] of HEBREW_STROKES[letter]) { const l = Math.hypot(bx - ax, by - ay) || 1, w = (Math.abs(by - ay) < 0.05 ? 0.048 : 0.032) / 2, p = -(by - ay) / l * w, q = (bx - ax) / l * w; m.panel(f, [[u + ax - p, y + ay - q], [u + bx - p, y + by - q], [u + bx + p, y + by + q], [u + ax + p, y + ay + q]], 0.014, GILT); } }); });
  const o = new THREE.Matrix4(), hand = (l: number, w: number): P2[] => [[-w, -l * 0.25], [w, -l * 0.25], [w * 0.7, l * 0.7], [w * 1.9, l * 0.78], [0, l], [-w * 1.9, l * 0.78], [-w * 0.7, l * 0.7]];
  m.part('hourVlevo', tr(f, 0, 0, 0.04), () => { m.panel(o, hand(r * 0.5, 0.035), 0, GILT); m.panel(o, ellipse(0, -r * 0.2, 0.09, 0.09, 10), 0.002, GILT); }); m.part('minuteVlevo', tr(f, 0, 0, 0.065), () => { m.panel(o, hand(r * 0.76, 0.024), 0, GILT); m.panel(o, ellipse(0, 0, 0.055, 0.055, 10), 0.003, GILT); });
}

/** hodinová věž: zděný tubus, pavlač s kovanou mříží, dřevěné patro, prohnutá stříška s ciferníky, lucerna a hrot s hvězdou */
function tower(m: Mason): void {
  const [T] = TOWN_TOWERS, C = TOWN_CLOCK, yaw = -T.a, side = (i: number, d = 0): M4 => at(T.x, 0, T.z, yaw + i * Math.PI / 2).multiply(at(0, 0, d)), sq = (h: number) => square(T.x, T.z, 2 * h, yaw), bell = (p: P2[], y: number) => m.course(sq(1), p.map(([r, v]): P2 => [r - 1, v]), y, SHEET);
  m.prism(sq(T.w / 2), 15.5, C.drum - 0.2, TRIM); m.course(sq(T.w / 2), [[0, 0], [0.05, 0.06], [0.2, 0.12], [0.3, 0.2], [0.34, 0.26], [0.34, 0.34], [-0.5, 0.36]], C.drum - 0.2, TRIM); m.course(sq(T.w / 2 + 0.3), [[0.02, 0], [0.06, 0.02], [0.06, 0.07], [-0.4, 0.08]], C.deck - 0.02, LEAD);
  m.prism(sq(1.5), C.deck, C.brim, PLANK); for (let i = 0; i < 4; i++) { const f = side(i, 1.5); m.fine(() => { for (const u of [-1.44, -0.5, 0.5, 1.44]) block(m, f, u - 0.05, u + 0.05, C.deck, C.brim - 0.1, 0, 0.05, PLANK); }); block(m, f, -1.55, 1.55, C.brim - 0.42, C.brim - 0.3, 0, 0.09, PLANK); }
  // pavlač: madlo, spodní pás, sloupky ke stříšce a zatočené pruty
  const R = 2.12, y0 = C.deck + 0.1, y1 = C.deck + 1.02;
  for (let i = 0; i < 4; i++) {
    const f = side(i, R), P = (u: number, v: number) => V(u, v, 0).applyMatrix4(f); m.rod(P(-R, C.deck), P(-R, C.brim), 0.035, IRON, 6); for (const v of [y0, y1 - 0.12, y1]) m.rod(P(-R, v), P(R, v), v === y1 ? 0.03 : 0.018, IRON, 5); for (const u of [-R / 3, R / 3]) m.rod(P(u, y0), P(u, y1), 0.022, IRON, 5);
    m.fine(() => { for (let k = 0; k < 9; k++) { const u = -R + (k + 0.5) * 2 * R / 9, s = k % 2 ? 1 : -1; for (const [v, d] of [[y0 + 0.24, s], [y0 + 0.55, -s]] as const) for (const back of [0, Math.PI]) volute(m, f.clone().multiply(at(u, v, 0, back)), 0.17, 0.014, IRON, 1.5, back ? -d : d); m.rod(P(u - s * 0.2, y0), P(u + s * 0.2, y1 - 0.12), 0.011, IRON, 4); } });
    m.far(() => { for (let k = 1; k < 18; k += 2) m.rod(P(-R + k * R / 9, y0), P(-R + k * R / 9, y1), 0.02, IRON, 3); });
  }
  // stříška: přímý okap, konkávní přechod do zvonu a ciferníky v obloučcích
  m.prism(sq(2.3), C.brim - 0.02, C.brim, PLANK, false, true);
  bell([[2.3, 0], [2.36, 0.03], [2.36, 0.15], [2.3, 0.17], [1.9, 0.36], [1.62, 0.6], [1.46, 0.9], [1.4, 1.25], [1.3, 1.6], [1.1, 1.9], [0.86, 2.12], [0.84, 2.2], [0.96, 2.24], [0.96, 2.34], [0.8, 2.4], [0.68, 2.7]], C.brim);
  for (let i = 0; i < 4; i++) { const f = side(i, 1.66).multiply(at(0, C.brim + 1.42, 0)); m.plate(f, ellipse(0, 0, 0.92, 0.92, 32), [], -0.8, 0, SHEET); clockFace(m, tr(f, 0, 0, 0.015), 0.82, `Radnice${i}`, DIAL, GILT, SHEET); }
  // lucerna s oválnými otvory a zvonem
  const L0 = C.brim + 2.7, L1 = C.lantern + 0.95, q = 0.6; for (let i = 0; i < 4; i++) { const f = side(i, q), o = ellipse(0, L0 + (L1 - L0) * 0.5, 0.25, 0.4, 20); m.wall(f, slab(q, L0, L1), [o], SHEET); m.reveal(f, o, 0, -0.16, SHEET); m.trim(f, o, [[0, 0], [0, 0.03], [0.07, 0.03], [0.08, 0]], SHEET, true); for (const s of [-1, 1]) block(m, f, s * q - 0.07, s * q + 0.07, L0, L1, 0, 0.07, SHEET); }
  m.box(T.x, T.z, 1, 1, L0, L0 + 0.02, DARK, yaw); m.loft(T.x, T.z, [[0.24, L0 + 0.3], [0.2, L0 + 0.42], [0.13, L0 + 0.7], [0.03, L0 + 0.76]], 12, METAL, 0, true);
  bell([[0.6, 0], [0.7, 0.05], [0.72, 0.12], [0.86, 0.2], [0.98, 0.26], [0.98, 0.36], [0.8, 0.42], [0.66, 0.62], [0.5, 0.86], [0.34, 1.02], [0.3, 1.08]], L1); m.loft(T.x, T.z, [[0.3, L1 + 1.05], [0.2, L1 + 1.1], [0.17, L1 + 1.2], [0.27, L1 + 1.32], [0.27, L1 + 1.42], [0.14, L1 + 1.55], [0.08, L1 + 1.66], [0.06, C.ball - 0.3]], 12, SHEET, 0, true);
  // žebrovaná makovice, kovaný květ a hvězda se zlatou čapkou
  m.ball(T.x, C.ball, T.z, 0.33, GILT, 18); m.fine(() => { for (let i = 0; i < 8; i++) { const f = at(T.x, C.ball, T.z, i * Math.PI / 8); m.mesh(new THREE.TorusGeometry(0.335, 0.018, 4, 20), f, GILT, true); } }); m.loft(T.x, T.z, [[0.12, C.ball - 0.36], [0.17, C.ball - 0.32], [0.1, C.ball - 0.28]], 10, GILT, 0, true);
  m.rod(V(T.x, C.ball + 0.3, T.z), V(T.x, C.star, T.z), 0.035, SHEET, 6); const f = at(T.x, 0, T.z, yaw + Math.PI * 0.25); m.fine(() => { for (const s of [-1, 1]) for (const back of [0, Math.PI]) volute(m, f.clone().multiply(at(s * 0.17, C.ball + 0.72, 0, back)), 0.16, 0.02, GILT, 1.5, back ? -s : s); });
  star(m, f.clone().multiply(at(0, C.star, 0)), 0.44); m.loft(T.x, T.z, [[0.14, C.star - 0.12], [0.13, C.star], [0.06, C.star + 0.12], [0, C.star + 0.18]], 10, GILT, 0, true); m.rod(V(T.x, C.star, T.z), V(T.x, C.star + 0.75, T.z), 0.014, GILT, 5);
}

/** okno sousedního domu a dvorních stran: rám, klenák, volitelně oblouk */
function plainWindow(m: Mason, f: M4, x: number, y: number, w: number, h: number, i: number, round = false): P2[] {
  const g = tr(f, x, y), o = round ? roundArch(w, h - w / 2, 10) : slab(w / 2, 0, h); sash(m, g, o, glassOf(i), 0, TRIM); m.trim(g, o.slice(1).concat(round ? [] : [o[0]]), [[0, 0], [0, 0.05], [0.13, 0.06], [0.16, 0]], TRIM); m.trim(g, [[w / 2 + 0.2, -0.12], [-w / 2 - 0.2, -0.12]], [[0, 0], [0.03, 0.1], [0.1, 0.13], [0.12, 0]], TRIM);
  if (round) block(m, g, -0.09, 0.09, h - 0.02, h + 0.24, 0, 0.12, TRIM); return shift(o, x, y);
}
/** jednoduchá korunní římsa */
function eaves(m: Mason, e: Edge, s: Stone): void { const { f } = edgeFrame(e), a = e.len / 2 + 0.02, y = Math.min(...e.top.map((t) => t[1])); m.trim(f, [[a, y - 0.6], [-a, y - 0.6]], [[0, 0], [0.03, 0.06], [0.14, 0.08], [0.2, 0.16], [0.32, 0.2], [0.44, 0.28], [0.5, 0.28], [0.5, 0]], s); }

export function jewishTownHall(m: Mason): void {
  const T = TOWN_HALL, main = edges(T.main), wing = edges(T.wing), link = edges(T.link), temple = edges(T.temple), hall = edges(T.hall);
  roofOf(m, T.main, TILES, -Infinity, 0, Infinity, false); for (const [i, slope] of [[1, 0.41], [3, 1.02]] as const) { const e = main[i]; lip(m, [e.a, e.b], Math.min(...e.top.map((t) => t[1])) - 0.03, 0.35, 0.12, 0.05 + 0.12 * slope, true); } roofOf(m, T.wing, TILES, -Infinity, 0, Infinity, false); lip(m, [[T.wing.p[8], T.wing.p[9]], [T.wing.p[0], T.wing.p[1]], [T.wing.p[2], T.wing.p[3]]], 15.98, 0.53, 0.12, 0.27, true); roofOf(m, T.temple, TILES); roofOf(m, T.hall, TILES); roofOf(m, T.link, { ...SHEET, color: '#6f6f6b' }, -Infinity, 0.1, Infinity, false);

  // Maiselova: osy měřené od nároží s Červenou
  { const e = wing[4], { f, at: u } = edgeFrame(e), x = (d: number) => u(e.len - d), us = TOWN_AXES.map(x), piers = TOWN_PIERS.map(x);
    wallOf(m, e, BLUE, FOOT, () => us.flatMap((v, i) => [i === 0 || i === 6 ? portal(m, f, v, i === 6) : ground(m, f, v, 4.9, i === 4), grand(m, f, v, 8.66, i === 3 || i === 4, glassOf(i)), upper(m, f, v, 12.75, i % 3 === 1, glassOf(i + 20))]).filter((h): h is P2[] => !!h));
    for (const p of piers) pilaster(m, f, p); dress(m, f, e.len, us, piers, true); for (const d of TOWN_DORMERS) dormer(m, f, x(d), d === TOWN_DORMERS[1]);
    const p = V(x(8.75), 0, 0.2).applyMatrix4(f); pipe(m, p.x, p.z, STREET, 15.2, 0.07);
    // pamětní deska u portálu, bez textu
    m.panel(f, slab(0.3, 5.4, 6.5).map(([a, b]): P2 => [a + x(15.95), b]), 0.04, PLAQUE); }
  // Červená: dvě osy, plochá lizéna mezi nimi, sdružené pilastry u nároží a štít s hebrejskými hodinami
  { const e = wing[0], { f, at: u } = edgeFrame(e), us = [2.75, 5.5].map(u), piers = [0.5, 1.45, 7.35].map(u);
    wallOf(m, e, BLUE, FOOT, () => us.flatMap((v, i) => [ground(m, f, v, 4.9), grand(m, f, v, 8.66, false, glassOf(i + 40)), upper(m, f, v, 12.75, true, glassOf(i + 43))]).filter((h): h is P2[] => !!h));
    for (const p of piers) pilaster(m, f, p, 0.32); dress(m, f, e.len, us, piers, false); { const c = u(4.12); m.plate(f, [[c - 0.27, 9.15], [c - 0.15, 9.05], [c, 9.0], [c + 0.15, 9.05], [c + 0.27, 9.15], [c + 0.27, 14.35], [c + 0.17, 14.45], [c - 0.17, 14.45], [c - 0.27, 14.35]], [], 0, 0.05, TRIM); }
    const g = tr(f, u(HEBREW_CLOCK.u), 15.92), w = 1.22; crest(m, g, [[2.55, 0], [2.55, 0.42], [2.1, 0.46], [1.75, 0.62], [1.45, 0.98], [w, 1.45], [w, 2.62]], w, 2.62, 0.42, 1.1, BLUE); m.trim(g, [[1.02, 0.35], [1.02, 2.72], [-1.02, 2.72], [-1.02, 0.35]], [[0, 0.06], [0, 0.1], [0.14, 0.1], [0.16, 0.06]], TRIM); block(m, g, -2.6, 2.6, 0, 0.16, 0, 0.16, TRIM);
    m.trim(g, [[2.55, 0.42], [2.1, 0.46], [1.75, 0.62], [1.45, 0.98], [w + 0.02, 1.45]], [[0, 0.03], [0, 0.13], [0.09, 0.13], [0.1, -0.5]], TRIM); m.trim(g, [[-w - 0.02, 1.45], [-1.45, 0.98], [-1.75, 0.62], [-2.1, 0.46], [-2.55, 0.42]], [[0, 0.03], [0, 0.13], [0.09, 0.13], [0.1, -0.5]], TRIM); m.fine(() => { for (const s of [-1, 1]) { volute(m, tr(g, s * 1.32, 2.0, 0.05), 0.2, 0.09, TRIM, 1.5, s); volute(m, tr(g, s * 2.2, 0.33, 0.05), 0.2, 0.09, TRIM, 1.5, s); } });
    hebrewClock(m, tr(f, u(HEBREW_CLOCK.u), HEBREW_CLOCK.y, 0.09), HEBREW_CLOCK.r); const p = V(u(7.62), 0, 0.2).applyMatrix4(f); pipe(m, p.x, p.z, STREET, 15.2, 0.07); }
  // nárazník na nároží
  m.loft(T.wing.p[0] - 0.12, T.wing.p[1] - 0.12, [[0.27, FOOT], [0.24, STREET + 0.75], [0.16, STREET + 0.95], [0, STREET + 1.0]], 10, { color: '#8d8778', rough: 0.9, soot: 0.3 }, 0, true);
  // hřebenáče na nárožní hraně střechy
  { const c = T.wing.p, P = (t: number) => { const x = c[0] - 0.2 + t * 0.813, z = c[1] - 0.25 + t; return V(x, roofAt(T.wing, x, z) + 0.05, z); }; m.fine(() => { for (let i = 0; i < 13; i++) m.rod(P(i * 0.33), P(i * 0.33 + 0.38), 0.13, TILES, 7, 0.1); }); }
  // zalomení mansardy nad oběma ulicemi: prejzový okraj s římsou mezi vikýři, kolem nároží jedním tahem
  { const mf = edgeFrame(wing[4]), cf = edgeFrame(wing[0]), L = wing[4].len, C = wing[0].len, { d: back, y } = TOWN_BREAK;
    const on = (e: typeof mf, u: number): P2 => { const p = V(e.at(u), 0, -back).applyMatrix4(e.f); return [p.x, p.z]; };
    const [d0, d1, d2] = TOWN_DORMERS, runs: P2[][] = [[on(mf, L - d0 + 1), on(mf, L - back), on(cf, HEBREW_CLOCK.u - 1.4)], [on(mf, L - d1 + 2.3), on(mf, L - d0 - 1)], [on(mf, L - d2 + 1), on(mf, L - d1 - 2.3)], [on(mf, 0.1), on(mf, L - d2 - 1)], [on(cf, HEBREW_CLOCK.u + 1.4), on(cf, C - 0.1)]];
    for (const run of runs) { m.course(run, [[0.05, -0.22], [0.1, -0.16], [0.14, -0.04], [0.24, 0], [0.24, 0.06]], y, PLANK, false); lip(m, run, y + 0.12, 0.28, 0.12, 0.08); }
  }
  for (const i of [1, 2, 3]) wallOf(m, wing[i], BLUE, FOOT, (f, w) => (i === 2 ? [-w / 4, w / 4].map((v, k) => plainWindow(m, f, v, 12.6, 1, 1.8, k + 60)) : []));
  for (const e of link) wallOf(m, e, BLUE, FOOT);
  tower(m);

  // Vysoká synagoga: tři hluboké niky s okny ve dně, vrstvená podokapní římsa a nízké vikýře
  { const e = temple[0], { f, at: u } = edgeFrame(e), us = [2.5, 5.75, 9].map(u), w = 1.25, h = 4.95, o = roundArch(w, h - w / 2, 14);
    wallOf(m, e, OCHRE, FOOT, () => us.map((v, i) => { const g = tr(f, v, 7.35), q = roundArch(w - 0.44, h - 0.55 - (w - 0.44) / 2, 12); m.reveal(g, o, 0, -0.62, OCHRE, 0.1); m.wall(g, offset(o, -0.1), [shift(q, 0, 0.3)], OCHRE, -0.62); const d = tr(g, 0, 0.3, -0.62); sash(m, d, q, glassOf(i * 3 + 1), 0, OCHRE); m.fine(() => { for (const y of [0.9, 1.75, 2.6, 3.4]) block(m, d, -w / 2 + 0.25, w / 2 - 0.25, y, y + 0.03, -0.2, -0.13, FRAME); }); return shift(o, v, 7.35); }));
    const a = e.len / 2; m.trim(f, [[a, 14.25], [-a, 14.25]], [[0, 0], [0.03, 0.05], [0.14, 0.06], [0.16, 0.11], [0.3, 0.12], [0.32, 0.18], [0.46, 0.19], [0.48, 0.25], [0.62, 0.26], [0.64, 0.33], [1.0, 0.36], [1.02, 0]], OCHRE); const p = V(u(0.25), 0, 0.2).applyMatrix4(f); pipe(m, p.x, p.z, STREET, 15, 0.07);
    for (const v of [3.6, 8.2]) { const g = tr(f, u(v), 17.05, -1.75); m.quad(...([[-0.95, 0, 0.35], [0.95, 0, 0.35], [0.95, 0.95, -0.75], [-0.95, 0.95, -0.75]].map((q) => V(q[0], q[1] + 0.52, q[2]).applyMatrix4(g)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), TILES); m.panel(g, slab(0.8, 0.02, 0.5), 0.2, NIGHT); m.trim(g, slab(0.8, 0.02, 0.5), [[-0.01, 0.2], [-0.01, 0.27], [0.07, 0.27], [0.07, -0.4]], PLANK, true); } }
  wallOf(m, temple[1], OCHRE, FOOT, (f, w) => [-w / 4, 0, w / 4].map((v, i) => plainWindow(m, f, v, 9.6, 1.2, 3.6, i + 70, true))); wallOf(m, hall[1], OCHRE, FOOT, (f, w) => [-w / 5, w / 5].map((v, i) => plainWindow(m, f, v, 9.6, 1, 2.8, i + 75, true)));
  for (const e of [temple[2], temple[3], hall[0], hall[2], hall[3]]) wallOf(m, e, OCHRE, FOOT); for (const e of [temple[1], hall[1]]) eaves(m, e, OCHRE);

  // sousední dům obce: čtyři podlaží s pilastry a strmou věžičkou
  for (const [i, n, ys] of [[3, 6, [4.7, 8.6, 12.3, 16.3]], [2, 5, [4.7, 8.6, 12.3, 16.2]], [1, 5, [8.6, 12.3]], [0, 0, []]] as const) {
    const e = main[i], { f, at: u } = edgeFrame(e), ax = Array.from({ length: n }, (_, k) => u(0.5 + (e.len - 1) * (k + 0.5) / n));
    wallOf(m, e, SALMON, FOOT, () => ys.flatMap((y, r) => ax.map((x, k) => plainWindow(m, f, x, y, 1.12, r === 0 ? 2.3 : 2, i * 31 + r * 7 + k, r === 1 || r === 2))));
    if (!n) continue; eaves(m, e, TRIM); if (i === 1) continue;
    const a = e.len / 2; for (const y of [7.5, 11.55, 15.55]) m.trim(f, [[a, y], [-a, y]], [[0, 0], [0.04, 0.08], [0.14, 0.12], [0.24, 0.2], [0.3, 0.2], [0.32, 0]], TRIM); m.trim(f, [[a, FOOT], [-a, FOOT]], [[0, 0], [0, 0.1], [STREET + 0.6 - FOOT, 0.1], [STREET + 0.65 - FOOT, 0]], TRIM);
    const cap = Math.min(...e.top.map((t) => t[1])) - 0.6; for (let k = 0; k <= n; k++) { const c = u(Math.min(e.len - 0.22, Math.max(0.22, 0.5 + (e.len - 1) * k / n))); block(m, f, c - 0.2, c + 0.2, STREET + 0.6, 7.5, 0, 0.1, TRIM); block(m, f, c - 0.17, c + 0.17, 7.8, cap, 0, 0.1, TRIM); block(m, f, c - 0.23, c + 0.23, cap - 0.45, cap - 0.3, 0, 0.18, TRIM); m.fine(() => { for (const s of [-1, 1]) volute(m, tr(f, c + s * 0.13, cap - 0.58, 0.1), 0.1, 0.08, TRIM, 1.3, s); }); }
  }
  { const R = TOWN_TOWERS[1], h = R.w / 2, p = (d: number) => square(R.x, R.z, 2 * d, -R.a); m.prism(p(h), 18, 22, SALMON); m.course(p(h), [[0, 0], [0.05, 0.08], [0.2, 0.18], [0.28, 0.26], [0.28, 0.34], [-0.2, 0.36]], 21.8, TRIM); m.course(p(h), [[0.32, 0], [0.3, 0.06], [-0.35, 1.2], [-0.95, R.eaves + 0.6 - 22.1]], 22.1, TILES); m.course(p(h), [[-0.85, -0.02], [-0.78, 0.1], [-1.1, 0.24], [0.08 - h, R.top - R.eaves - 0.6]], R.eaves + 0.6, TILES); m.rod(V(R.x, R.top - 0.05, R.z), V(R.x, R.top + 1.5, R.z), 0.03, IRON, 6); }
}
