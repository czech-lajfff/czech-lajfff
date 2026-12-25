// Loreta podrobně: západní průčelí Dientzenhoferů, věž se zvonkohrou, nádvoří s arkádami ambitu, Svatá chýše a kostel Narození
// Páně. Rozměry sdílí s běžným modelem přes world/loretaPlan.ts. Sochy světců, reliéfy chýše i andílky na balustrádě zastupují
// obecné postavy ze sady `brana`, vnější boční stěny ambitu jsou bez předlohy hladké.
import * as THREE from 'three';
import { AEDICULE, ANNEX, AXES, CASA, CHURCH, COURT, COURT_EAVES, FENCE, GABLE, OUTER, PAVILION, SAINTS, TOWER, TURRETS, TWINS, WEST, roofs, type P3 } from '../../loretaPlan';
import { octagon, rect4 } from '../../klementinumPlan';
import type { XZ } from '../../nationalTheatrePlan';
import { CLEAR as GLASS, GOLD, IRON, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, volute } from './ornament';
import { V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const WHITE: Stone = { color: '#efe3c4', layer: LAYER.stucco, soot: 0.14 }, FIELD: Stone = { color: '#ead9a5', layer: LAYER.stucco, soot: 0.12 }, OCHRE: Stone = { color: '#dcc084', layer: LAYER.stucco, soot: 0.24 }, STUCCO: Stone = { color: '#d5b778', soot: 0.35 }, COURTWALL: Stone = { color: '#e6dfcd', layer: LAYER.stucco, soot: 0.2 };
const SAND: Stone = { color: '#9c907b', soot: 0.42 }, PLINTH: Stone = { color: '#aba08b', kind: KIND.ashlar, soot: 0.3 }, CASASTONE: Stone = { color: '#d6c3a0', soot: 0.32 }, CASADARK: Stone = { color: '#bda888', soot: 0.5 }, FIGURE: Stone = { color: '#5d564b', soot: 0.6 }, PUTTO: Stone = { color: '#8d8372', soot: 0.55 };
const COPPER: Stone = { color: '#6fa591', layer: LAYER.copper, rough: 0.55 }, BLACK: Stone = { color: '#26302d', kind: KIND.paint, metal: 0.3, rough: 0.55 }, TILE: Stone = { color: '#8c4a38', layer: LAYER.tile, rough: 0.7 }, DOOR: Stone = { color: '#66343a', layer: LAYER.wood, rough: 0.55 }, SILVER: Stone = { color: '#b6b1ab', kind: KIND.paint, metal: 0.5, rough: 0.45 }, FRAMES: Stone = { color: '#5a2a20', layer: LAYER.wood, rough: 0.5 }, SHADE: Stone = { color: '#191a1a', kind: KIND.paint, rough: 0.9 }, DIAL: Stone = { color: '#1a2230', kind: KIND.paint, rough: 0.5 }, BRONZE: Stone = { color: '#4d4a3f', kind: KIND.bronze, metal: 0.6, rough: 0.45 };
/** balustráda před průčelím: šedočerný zvětralý pískovec */
const RAIL: Stone = { color: '#7a7163', soot: 0.5 };
const white = palace({ rustic: WHITE, trim: WHITE }), yellow = palace({ rustic: FIELD, trim: OCHRE }), casa = palace({ rustic: CASASTONE, trim: CASASTONE }), court = palace({ rustic: COURTWALL, trim: COURTWALL }), stone = palace({ rustic: SAND, trim: SAND });
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a), flatten = (m4: THREE.Matrix4, k: number, z: number) => m4.clone().multiply(new THREE.Matrix4().makeScale(k, k, k * z)), Q = 1 / Math.cos(Math.PI / 8);
const RIM: Profile = [[0, 0], [0, 0.05], [0.1, 0.09], [0.2, 0.09], [0.24, 0]];
const light = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s = FIGURE): void => { m.fine(() => place(m, st, `${id}~`, f, s)); m.far(() => bud(m, f, 0.8, 1.8, 0.3, s)); };
const figure = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s = FIGURE): void => { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };
/** zlacená svatozář z paprsků */
const halo = (m: Mason, f: THREE.Matrix4, y = 1.95): void => m.fine(() => { const c = tr(f, 0, y, -0.12); m.mesh(new THREE.TorusGeometry(0.2, 0.018, 4, 16), c, GOLD, true); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; m.rod(V(0, 0, 0).applyMatrix4(c), V(Math.sin(a) * 0.2, Math.cos(a) * 0.2, 0).applyMatrix4(c), 0.012, GOLD, 3); } });
const bounds = (o: P2[]): [number, number, number, number] => { const x = o.map((p) => p[0]), y = o.map((p) => p[1]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };

/** okno: špaleta, sklo, šambrána a mříž nebo příčle; vrací otvor pro stěnu */
function opening(m: Mason, w: THREE.Matrix4, o: P2[], depth: number, wall: Stone, trim: Stone | null, bars: Stone, nx: number, ny: number, t = 0.03, back: Stone = GLASS): P2[] {
  m.reveal(w, o, 0, -depth, wall); m.panel(w, o, -depth + 0.02, back); if (trim) m.trim(w, o, RIM, trim, true);
  const [x0, x1, y0, y1] = bounds(o), arch = o.length > 4, r = (x1 - x0) / 2, c = (x0 + x1) / 2, spring = y1 - r;
  m.fine(() => {
    for (let i = 1; i < nx; i++) { const x = x0 + (x1 - x0) * i / nx, top = arch ? spring + Math.sqrt(Math.max(0, r * r - (x - c) ** 2)) : y1; block(m, w, x - t, x + t, y0, top, -depth, -depth + 0.06, bars); }
    for (let i = 1; i < ny; i++) { const y = y0 + (y1 - y0) * i / ny, q = arch && y > spring ? Math.sqrt(Math.max(0, r * r - (y - spring) ** 2)) : r; block(m, w, c - q, c + q, y - t, y + t, -depth, -depth + 0.06, bars); }
  });
  return o;
}
/** mušle: vějíř listů */
const shell = (m: Mason, f: THREE.Matrix4, k: number, s: Stone): void => { m.fine(() => { for (let i = 0; i < 7; i++) leaf(m, f.clone().multiply(turn((i - 3) * 0.42)), 0.26 * k, 0.62 * k, 0.2 * k, s); for (const e of [-1, 1]) volute(m, tr(f, e * 0.5 * k, 0.08 * k), 0.2 * k, 0.1 * k, s, 1.3, e); }); m.far(() => bud(m, f, k, 0.6 * k, 0.2 * k, s)); };
/** dveře s kosočtvercovou sítí zlacených květů */
function doors(m: Mason, w: THREE.Matrix4, x: number, dw: number, y0: number, h: number, depth: number): P2[] {
  const o = shift(slab(dw, y0, y0 + h), x, 0), z = -depth + 0.02; m.reveal(w, o, 0, -depth, SAND); m.panel(w, o, z, DOOR);
  m.fine(() => { block(m, w, x - 0.03, x + 0.03, y0, y0 + h, z, z + 0.05, FRAMES); const g = 0.36; for (let j = 0; j * g * 0.75 < h - 0.3; j++) for (let i = 0; i * g < dw - 0.25; i++) { const q = tr(w, x - dw / 2 + 0.2 + i * g + (j % 2 ? g / 2 : 0), y0 + 0.22 + j * g * 0.75, z); if (j % 2 && (i + 1.5) * g > dw - 0.05) continue; star(m, q, 0.085, SILVER, 4, 0.5); } });
  return o;
}

/** prolamovaná výplň balustrády: madlo a propletené ovály */
function openwork(m: Mason, x0: number, x1: number, y: number, z: number): void {
  const len = x1 - x0, c = (x0 + x1) / 2, n = Math.max(1, Math.round((len - 0.75) / 0.62)), step = (len - 0.75) / n;
  m.box(c, z, len, 0.42, y + 0.78, y + 0.93, RAIL); m.box(c, z, len, 0.34, y, y + 0.1, RAIL);
  m.fine(() => {
    const oval = new THREE.TorusGeometry(0.27, 0.062, 3, 10), knot = new THREE.TorusGeometry(0.12, 0.05, 3, 5);
    for (let i = 0; i < n; i++) {
      const x = x0 + 0.375 + (i + 0.5) * step, f = at(x, y + 0.44, z);
      m.mesh(oval, f.clone().multiply(new THREE.Matrix4().makeScale(step / 0.58, 1.08, 1.7)), RAIL, true);
      m.mesh(knot, f.clone().multiply(new THREE.Matrix4().makeScale(1, 1.5, 1.7)), RAIL, true);
      if (i) m.box(x - step / 2, z, 0.1, 0.16, y + 0.1, y + 0.78, RAIL);
    }
  });
  m.far(() => m.box(c, z, len, 0.16, y + 0.1, y + 0.78, { ...RAIL, soot: 0.7 }));
}

function facade(m: Mason, st: Statues): void {
  const W = WEST, cx = W.axis, low = -m.under, w = at(cx, 0, W.mid), I = PAVILION.inner, O = PAVILION.outer;
  const xz = (x: number, z: number): P2 => [cx + x, z], small = (f: THREE.Matrix4, x: number): P2[] => { const o = opening(m, f, shift(slab(1.0, 7.8, 8.6), x, 0), 0.3, WHITE, OCHRE, FRAMES, 4, 3, 0.018); shell(m, tr(f, x, 8.86, 0.06), 0.55, STUCCO); m.fine(() => { for (const e of [-1, 1]) leaf(m, tr(f, x + e * 0.2, 8.95, 0.05).multiply(turn(-e * 1.45)), 0.2, 0.42, 0.08, STUCCO); }); return o; };
  const large = (f: THREE.Matrix4, x: number): P2[] => { const o = opening(m, f, shift(slab(1.05, 3, 5.2), x, 0), 0.4, WHITE, null, IRON, 6, 11, 0.016); block(m, f, x - 0.85, x + 0.85, 5.45, 5.6, 0, 0.1, OCHRE); block(m, f, x - 0.92, x + 0.92, 5.6, 5.78, 0, 0.2, OCHRE); return o; };
  const capped = (f: THREE.Matrix4, s: number, kit: typeof white): void => { kit.pilaster(m, f, -s, W.plinth, 8.8, 0.95, 0.18, false); for (const [y0, y1, z] of [[8.8, 9, 0.24], [9, 9.12, 0.32]] as const) block(m, f, s - 0.55, s + 0.55, y0, y1, 0, z, OCHRE); block(m, f, s - 0.48, s + 0.48, 9.12, W.cornice, 0, 0.18, kit === white ? WHITE : OCHRE); };
  // střední část
  { const holes: P2[][] = [doors(m, w, 0, 2, 0.35, 4.05, 0.7)];
    { const o = shift(slab(1.15, 6.75, 8.85), 0, 0); m.reveal(w, o, 0, -0.35, OCHRE); m.panel(w, o, -0.33, DOOR); m.trim(w, jambs(o), [[0, 0], [0, 0.07], [0.12, 0.12], [0.3, 0.1], [0.32, 0]], OCHRE); m.fine(() => { for (let j = 0; j < 7; j++) for (const x of [-0.38, -0.14, 0.14, 0.38]) star(m, tr(w, x, 6.95 + j * 0.28, -0.32), 0.06, SILVER, 6, 0.5); }); shell(m, tr(w, 0, 9.15, 0.1), 0.6, STUCCO); holes.push(o); }
    for (const e of [-1, 1]) {
      const d = e * AXES.door; holes.push(doors(m, w, d, 1.35, 0.3, 3.2, 0.45), opening(m, w, shift(slab(1.35, 3.75, 5.2), d, 0), 0.4, SAND, null, IRON, 7, 7, 0.016), small(w, d)); m.trim(w, jambs(shift(slab(1.35, 0.1, 5.2), d, 0)), [[0, 0], [0, 0.08], [0.22, 0.12], [0.26, 0]], SAND); block(m, w, d - 1, d + 1, 5.45, 5.72, 0, 0.2, OCHRE); block(m, w, d - 0.72, d + 0.72, 3.5, 3.75, -0.1, 0.06, SAND);
      for (const s of AXES.mid) { const x = e * s; holes.push(large(w, x), small(w, x)); for (const [y0, y1] of [[W.plinth, 2.95], [5.8, 7.6]]) m.panel(w, shift(slab(1.75, y0, y1), x, 0), 0.02, FIELD); for (const q of [-1, 1]) m.panel(w, shift(slab(0.3, 2.95, 5.4), x + q * 0.72, 0), 0.02, FIELD); }
      for (const s of [...AXES.mid, AXES.door]) { const o: P2[] = [[-0.5, 6.35], [0.5, 6.35], [0.5, 6.45], [0.58, 6.5], [0.58, 7.15], [0.5, 7.2], [0.5, 7.3], [-0.5, 7.3], [-0.5, 7.2], [-0.58, 7.15], [-0.58, 6.5], [-0.5, 6.45]], q = shift(o, e * s, 0); m.panel(w, q, 0.05, WHITE); m.fine(() => m.trim(w, q, [[0, 0.05], [0.02, 0.08], [0.06, 0.02]], WHITE, true)); }
      for (const s of AXES.midPilasters) capped(w, e * s, yellow);
      // světec na sloupu vedle bočního vchodu
      const p = tr(w, e * 5.35, 0, 0.75); block(m, p, -0.6, 0.6, low, 0.9, -0.55, 0.55, SAND); block(m, p, -0.4, 0.4, 0.9, 2.95, -0.4, 0.4, SAND); block(m, p, -0.55, 0.55, 2.95, 3.25, -0.5, 0.5, SAND); figure(m, st, e < 0 ? 'svetice' : 'kniha', scaled(tr(p, 0, 3.25), 1.12)); halo(m, scaled(tr(p, 0, 3.25), 1.12));
    }
    m.wall(w, [[-I, low], [I, low], [I, W.eaves], [-I, W.eaves]], holes, WHITE);
    for (const [a, b] of [[-I, -4.6], [4.6, I]]) block(m, w, a, b, low, W.plinth, 0, 0.09, PLINTH); }
  portal(m, st, w);
  // pavilony
  for (const e of [-1, 1]) {
    const x0 = Math.min(e * I, e * O), x1 = Math.max(e * I, e * O), f = at(cx, 0, W.front), holes: P2[][] = []; for (const s of AXES.pavilion) holes.push(large(f, e * s), small(f, e * s)); for (const s of AXES.pavilionPilasters) capped(f, e * s, white);
    m.wall(f, [[x0, low], [x1, low], [x1, W.eaves], [x0, W.eaves]], holes, FIELD); block(m, f, x0, x1, low, W.plinth, 0, 0.09, PLINTH); m.fine(() => { for (const s of AXES.pavilion) m.trim(f, shift(slab(1.7, 1.75, 2.7), e * s, 0), [[0, 0], [0.03, 0.04], [0.08, 0.04], [0.1, 0]], WHITE, true); });
    for (const [x, z0, out] of [[e * I, W.mid, -e], [e * O, W.side, e]] as const) { const A = V(cx + x, low, z0), B = V(cx + x, low, W.front), C = V(cx + x, W.eaves, W.front), D = V(cx + x, W.eaves, z0); if (out < 0) m.quad(A, B, C, D, WHITE); else m.quad(B, A, D, C, WHITE); }
    // atika s nárožními světci
    block(m, f, x0 - 0.05, x1 + 0.05, W.eaves + 0.1, W.attic - 0.12, -0.9, 0, WHITE); block(m, f, x0 - 0.15, x1 + 0.15, W.attic - 0.12, W.attic, -1, 0.12, OCHRE);
    aedicule(m, st, tr(f, e * AEDICULE.x, 0, -0.1), e);
    for (const [i, s] of SAINTS.entries()) { const mid = s < I, g = tr(mid ? w : f, e * s, 0, mid ? -0.2 : -0.4), y = W.attic + (mid ? 0.2 : 0.15); if (mid) { block(m, g, -0.55, 0.55, W.eaves, y - 0.12, -0.45, 0.35, WHITE); block(m, g, -0.62, 0.62, y - 0.12, y, -0.5, 0.42, OCHRE); } else block(m, g, -0.42, 0.42, W.attic, y, -0.4, 0.4, SAND); const q = scaled(tr(g, 0, y).multiply(at(0, 0, 0, e * (0.25 - i * 0.2))), 1.1); light(m, st, ['biskup', 'josef', 'kniha', 'svetice', 'biskup', 'josef'][i + (e > 0 ? 3 : 0)], q); halo(m, q); }
    // boční část s obloukovým výklenkem
    const sx0 = e < 0 ? OUTER.find((o) => o[1][0] === -27.8)![1][0] - cx : O, sx1 = e < 0 ? -O : 28.1 - cx, sf = at(cx, 0, W.side), mx = (sx0 + sx1) / 2, n = shift(roundArch(2.6, 4.6, 16), mx, 2.6); m.wall(sf, [[sx0, low], [sx1, low], [sx1, W.eaves], [sx0, W.eaves]], [n], WHITE); m.reveal(sf, n, 0, -0.5, WHITE); m.panel(sf, n, -0.48, WHITE); m.trim(sf, jambs(n), RIM, OCHRE); { const o = shift(roundArch(1.9, 0.1, 12), mx, 7.1); m.panel(sf, o, -0.44, GLASS); m.fine(() => m.trim(sf, o, [[0, -0.44], [0.02, -0.36], [0.1, -0.36], [0.12, -0.44]], OCHRE, true)); }
    block(m, tr(sf, mx, 0), -0.9, 0.9, low, 2.6, 0, 0.55, SAND); { const q = scaled(tr(sf, mx, 2.6, 0.12), 1.25); light(m, st, e < 0 ? 'josef' : 'salvator', q); light(m, st, 'andel', scaled(tr(sf, mx - 0.75, 2.6, 0.2), 0.6)); } for (const x of [sx0 + 0.6, sx1 - 0.6]) capped(sf, x, white); block(m, sf, sx0, sx1, low, W.plinth, 0, 0.08, PLINTH);
  }
  // hlavní římsa se zubořezem a okapem z tašek
  const path: P2[] = [xz(O, W.side - 0.6), xz(O, W.front), xz(I, W.front), xz(I, W.mid), xz(-I, W.mid), xz(-I, W.front), xz(-O, W.front), xz(-O, W.side - 0.6)], ends: P2[][] = [[[28.1, W.side - 3], [28.1, W.side], xz(O, W.side)], [xz(-O, W.side), [-27.8, W.side], [-27.8, W.side - 3]]], profile: Profile = [[0, 0], [0.06, 0.02], [0.08, 0.12], [0.02, 0.16], [0.02, 0.28], [0.2, 0.32], [0.22, 0.42], [0.42, 0.46], [0.46, 0.6], [0.55, 0.66], [0.58, 0.78], [0, 0.86]];
  for (const p of [path, ...ends]) m.course(p, profile, W.cornice, OCHRE, false);
  m.fine(() => { for (const [a, b, z] of [[-I, I, W.mid], [-O, -I, W.front], [I, O, W.front]]) { const n = Math.round((b - a) / 0.2), f = at(cx, 0, z); for (let i = 0; i < n; i++) { const x = a + (i + 0.5) / n * (b - a); block(m, f, x - 0.055, x + 0.055, W.cornice + 0.18, W.cornice + 0.31, 0.02, 0.17, OCHRE); } } for (const [a, b] of [[-I, I]]) for (let i = 0; i < 90; i++) { const x = cx + a + (i + 0.5) / 90 * (b - a); m.rod(V(x, W.eaves + 0.02, W.mid + 0.62), V(x, W.eaves + 0.36, W.mid - 0.2), 0.075, TILE, 5); } });
  m.quad(V(cx - I, W.eaves, W.mid + 0.58), V(cx + I, W.eaves, W.mid + 0.58), V(cx + I, W.eaves + 0.32, W.mid - 0.2), V(cx - I, W.eaves + 0.32, W.mid - 0.2), TILE);
  gable(m, tr(w, 0, 0, 0.05));
}

/** hlavní portál: sdružené sloupy, znak s anděly, prohnutý balkon a dva světci */
function portal(m: Mason, st: Statues, w: THREE.Matrix4): void {
  m.trim(w, jambs(slab(2, 0.35, 4.4)), [[0, 0], [0, 0.12], [0.16, 0.16], [0.3, 0.12], [0.34, 0]], SAND);
  for (let i = 0; i < 3; i++) block(m, w, -2.9 + i * 0.32, 2.9 - i * 0.32, -m.under, 0.08 + i * 0.12, 0, 2.1 - i * 0.36, SAND);
  for (const e of [-1, 1]) {
    for (const [x, z, r] of [[1.42, 0.35, 0.24], [1.92, 0.7, 0.3], [2.4, 0.3, 0.24]]) { const p = V(e * x, 0, z).applyMatrix4(w); m.box(p.x, p.z, r * 2.6, r * 2.6, -m.under, 1.35, SAND); m.loft(p.x, p.z, [[r * 1.3, 1.35], [r * 1.3, 1.5], [r * 1.05, 1.62], [r, 1.7], [r * 0.9, 4.75], [r * 1.05, 4.8], [r * 1.05, 4.88], [r * 0.92, 4.92], [r * 0.95, 5.1]], 14, SAND, 0, true); m.fine(() => { for (const q of [-1, 1]) volute(m, tr(w, e * x + q * r * 0.8, 5.02, z + r * 0.5), r * 0.55, r * 0.7, SAND, 1.5, q); leaf(m, tr(w, e * x, 4.75, z + r * 0.9), r * 1.1, 0.3, 0.1, SAND); }); m.box(p.x, p.z, r * 2.5, r * 2.5, 5.1, 5.3, SAND); m.box(p.x, p.z, r * 2.7, r * 2.7, 5.3, 5.72, SAND); }
    // podstavec světce na balkonu
    const p = tr(w, e * 1.92, 0, 0.75); block(m, p, -0.42, 0.42, 6.1, 6.95, -0.42, 0.42, SAND); block(m, p, -0.5, 0.5, 6.95, 7.12, -0.5, 0.5, SAND); const q = scaled(tr(p, 0, 7.12), 1.12); figure(m, st, e < 0 ? 'josef' : 'salvator', q); halo(m, q); if (e > 0) { const a = V(0.5, 0.4, 0.15).applyMatrix4(q); m.rod(a, V(a.x, a.y + 2.1, a.z), 0.03, GOLD, 5); m.rod(V(a.x - 0.25, a.y + 1.75, a.z), V(a.x + 0.25, a.y + 1.75, a.z), 0.03, GOLD, 5); }
  }
  // prohnutá deska balkonu
  const N = 20, edge = Array.from({ length: N + 1 }, (_, i): P2 => { const x = -2.65 + i / N * 5.3; return [x, 1.15 + 0.55 * Math.cos(Math.min(1, Math.abs(x) / 1.5) * Math.PI / 2) - (Math.abs(x) > 2.3 ? 0.35 : 0)]; }), P = (p: P2, y: number, k = 0): THREE.Vector3 => V(p[0] * (1 + k * 0.03), y, p[1] + k * 0.12).applyMatrix4(w), rings: [number, number][] = [[5.72, -2], [5.82, -1.4], [5.86, -0.6], [5.98, 0], [6.08, 0.6], [6.14, 0.5]];
  for (let j = 1; j < rings.length; j++) for (let i = 0; i < N; i++) m.quad(P(edge[i], ...rings[j - 1]), P(edge[i + 1], ...rings[j - 1]), P(edge[i + 1], ...rings[j]), P(edge[i], ...rings[j]), SAND);
  for (const [y, k, up] of [[6.14, 0.5, 1], [5.72, -2, 0]]) for (let i = 0; i < N; i++) { const a = P(edge[i], y, k), b = P(edge[i + 1], y, k), c = V(edge[i + 1][0], y, 0).applyMatrix4(w), d = V(edge[i][0], y, 0).applyMatrix4(w); if (up) m.quad(a, b, c, d, SAND); else m.quad(d, c, b, a, SAND); }
  // kovaná mříž
  const g = edge.filter(([x]) => Math.abs(x) < 1.5), at2 = (p: P2, y: number): THREE.Vector3 => V(p[0], y, p[1] - 0.05).applyMatrix4(w);
  for (const y of [6.24, 7.12]) for (let i = 1; i < g.length; i++) m.rod(at2(g[i - 1], y), at2(g[i], y), 0.028, IRON, 5);
  m.fine(() => { for (let i = 1; i < g.length; i++) { const x = (g[i][0] + g[i - 1][0]) / 2, z = (g[i][1] + g[i - 1][1]) / 2 - 0.05, f = tr(w, x, 0, z).multiply(at(0, 0, 0, Math.atan2(-(g[i][1] - g[i - 1][1]), g[i][0] - g[i - 1][0]))); m.rod(at2(g[i], 6.24), at2(g[i], 7.12), 0.016, IRON, 4); for (const [y, r, d] of [[6.42, 0.12, 1], [6.68, 0.12, -1], [6.93, 0.11, 1]]) { volute(m, tr(f, 0, y), r, 0.03, i % 3 ? IRON : GOLD, 1.5, d); volute(m, tr(f, 0, y).multiply(at(0, 0, 0, Math.PI)), r, 0.03, i % 3 ? IRON : GOLD, 1.5, -d); } } const c = tr(w, 0, 6.68, 1.72); m.panel(c, ellipse(0, 0, 0.27, 0.22, 16), 0.02, GOLD); star(m, tr(c, 0, 0, 0.04), 0.24, GOLD, 8, 0.6); });
  // knížecí znak s korunou a dvojicí andělů
  m.panel(w, [[-1.35, 4.42], [1.35, 4.42], [1.35, 5.72], [-1.35, 5.72]], 0.1, SAND);
  m.mesh(new THREE.SphereGeometry(1, 14, 10), tr(w, 0, 4.72, 0.18).multiply(new THREE.Matrix4().makeScale(0.42, 0.52, 0.2)), SAND, true); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, e * 0.42, 5.12, 0.2), 0.2, 0.16, SAND, 1.5, e); volute(m, tr(w, e * 0.38, 4.35, 0.2), 0.18, 0.14, SAND, 1.5, -e); leaf(m, tr(w, e * 0.5, 4.5, 0.18).multiply(turn(-e * 0.9)), 0.28, 0.6, 0.15, SAND); light(m, st, 'andel', flatten(tr(w, e * 0.95, 4.42, 0.24).multiply(turn(e * 0.35)), 0.6, 0.8), SAND); } for (let i = 0; i < 5; i++) m.ball(...(V((i - 2) * 0.15, 5.42 + 0.06 * Math.cos((i - 2) * 0.8), 0.24).applyMatrix4(w).toArray() as [number, number, number]), 0.085, SAND, 8); block(m, w, -0.38, 0.38, 5.24, 5.36, 0.1, 0.36, SAND); });
}

/** edikula nad pavilonem: okno, pilastry, rozeklaný štít s volutami a světcem, křídla s trofejemi */
function aedicule(m: Mason, st: Statues, f: THREE.Matrix4, e: number): void {
  const A = AEDICULE, W = WEST, h = A.half, o = opening(m, f, shift(roundArch(1.35, A.window - A.sill - 0.675, 14), 0, A.sill), 0.35, WHITE, OCHRE, FRAMES, 4, 6, 0.018), back = tr(f, 0, 0, -1.4).multiply(at(0, 0, 0, Math.PI));
  m.wall(f, [[-h, W.eaves], [h, W.eaves], [h, A.cornice], [-h, A.cornice]], [o], WHITE); m.panel(back, [[-h, W.eaves], [h, W.eaves], [h, A.cornice], [-h, A.cornice]], 0, WHITE); for (const q of [-1, 1]) { const P = (y: number, z: number): THREE.Vector3 => V(q * h, y, z).applyMatrix4(f), a = P(W.eaves, 0), b = P(W.eaves, -1.4), c = P(A.cornice, -1.4), d = P(A.cornice, 0); if (q > 0) m.quad(a, b, c, d, WHITE); else m.quad(b, a, d, c, WHITE); }
  block(m, f, -0.95, 0.95, W.attic, W.attic + 0.12, 0, 0.12, OCHRE); m.fine(() => { for (let i = 0; i < 6; i++) block(m, f, -0.68 + i * 0.25, -0.57 + i * 0.25, W.eaves + 0.25, W.attic - 0.15, 0.12, 0.2, OCHRE); });
  { const line = Array.from({ length: 13 }, (_, i): P2 => { const t = 1 - i / 6; return [1.05 * t, 13.45 + 0.55 * Math.sqrt(1 - t * t)]; }); m.trim(f, line, [[-0.06, 0], [0, 0.18], [0.08, 0.24], [0.12, 0]], OCHRE); }
  for (const q of [-1, 1]) {
    const p = tr(f, q * 1.72, 0); block(m, p, -0.42, 0.42, W.attic, A.cornice - 0.35, 0, 0.2, OCHRE); block(m, p, -0.52, 0.52, A.cornice - 0.35, A.cornice - 0.1, 0, 0.32, OCHRE); m.fine(() => { leaf(m, tr(p, 0, A.cornice - 0.9, 0.2), 0.5, 0.5, 0.14, STUCCO); });
    // odsazená římsa s mušlovou volutou
    block(m, p, -0.62, 0.62, A.cornice, A.cornice + 0.3, -1.3, 0.42, OCHRE); block(m, p, -0.72, 0.72, A.cornice + 0.3, A.cornice + 0.5, -1.4, 0.55, OCHRE); block(m, p, -0.5, 0.5, A.cornice + 0.5, A.top, -1.1, 0.3, OCHRE); m.fine(() => volute(m, tr(p, q * 0.18, A.top + 0.38, -0.2), 0.55, 0.45, STUCCO, 1.6, q)); m.far(() => block(m, p, -0.45, 0.45, A.top, A.scroll, -0.7, 0.2, STUCCO)); shell(m, tr(p, 0, A.top + 0.15, 0.3), 0.6, STUCCO);
    // křídlo: volutová silueta s hromadou trofejí a listoví
    const wing: P2[] = [[h, W.attic], [h + A.wing - 0.9, W.attic], [h + A.wing - 1.1, 11.5], [h + 1.7, 12], [h + 1.1, 12.5], [h + 0.7, 13.6], [h, 14]], z = -0.35, shape = q > 0 ? wing : wing.map(([x, y]): P2 => [-x, y]).reverse(); m.plate(f, shape, [], z - 0.35, z, OCHRE, true);
    m.fine(() => { for (let i = 0; i < 13; i++) { const t = i / 12, x = h + 0.3 + (A.wing - 1.6) * t, y = 11.25 + ((i * 7) % 5) / 5 * (2.1 * (1 - t) ** 1.6 + 0.2); leaf(m, tr(f, q * x, y - 0.2, z).multiply(turn(-q * (0.3 + 1.1 * t) + ((i * 5) % 7 - 3) * 0.22)), 0.42, 0.75, 0.3, OCHRE); if (i % 3 === 0) volute(m, tr(f, q * x, y, z + 0.05), 0.28, 0.22, OCHRE, 1.4, i % 2 ? 1 : -1); } });
  }
  block(m, f, -1.15, 1.15, A.cornice, A.cornice + 0.45, -1.3, 0.25, OCHRE); block(m, f, -0.62, 0.62, A.cornice + 0.45, A.statue + 0.1, -0.9, 0.1, SAND); const q = scaled(tr(f, 0, A.statue + 0.1, -0.4), 1.08); light(m, st, e > 0 ? 'andel' : 'svetice', q); halo(m, q);
}

/** volutový štít před patou věže */
function gable(m: Mason, w: THREE.Matrix4): void {
  const G = GABLE, y0 = WEST.eaves, half: P2[] = []; for (let i = 0; i <= 10; i++) { const t = i / 10; half.push([G.wing - 1.05 - (G.wing - 1.05 - G.half - 0.1) * Math.sin(t * Math.PI / 2), 11.7 + 2.1 * (1 - Math.cos(t * Math.PI / 2))]); }
  const right: P2[] = [[G.wing, y0], [G.wing, 10.95], ...half, [G.half + 0.1, G.cap], ...Array.from({ length: 7 }, (_, i): P2 => { const t = i / 6; return [G.half * (1 - t), G.cornice + (G.arch - G.cornice + 0.5) * Math.sin(t * Math.PI / 2)]; })], line = [...right, ...right.slice(0, -1).reverse().map(([x, y]): P2 => [-x, y])];
  m.plate(w, line, [], -1.1, 0, WHITE, true);
  const panel = shift([[-1.15, 0], [1.15, 0], [1.15, 2], [1, 2.15], [1, 2.55], [0.7, 2.95], [0.35, 3.1], [0, 3.35], [-0.35, 3.1], [-0.7, 2.95], [-1, 2.55], [-1, 2.15], [-1.15, 2]] as P2[], 0, 11.15); m.trim(w, panel, [[0, 0], [0, 0.07], [0.09, 0.12], [0.2, 0.1], [0.24, 0]], OCHRE, true);
  m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 9; i++) { const y = 12.2 + i * 0.25; m.ball(...(V(e * (1.38 - 0.02 * i), y, 0.1).applyMatrix4(w).toArray() as P3), i % 3 ? 0.07 : 0.1, STUCCO, 6); } });
  for (const e of [-1, 1]) {
    const p = tr(w, e * 1.95, 0); block(m, p, -0.36, 0.36, 10.95, G.cap - 0.35, 0, 0.18, OCHRE); block(m, p, -0.46, 0.46, 10.4, 10.95, 0, 0.26, OCHRE); block(m, p, -0.48, 0.48, G.cap - 0.35, G.cap - 0.1, 0, 0.3, STUCCO); m.fine(() => { for (const q of [-1, 1]) volute(m, tr(p, q * 0.3, G.cap - 0.2, 0.25), 0.18, 0.1, STUCCO, 1.4, q); });
    block(m, p, -0.6, 0.6, G.cap, G.cap + 0.28, -0.6, 0.45, OCHRE); block(m, p, -0.7, 0.7, G.cap + 0.28, G.cap + 0.42, -0.6, 0.6, OCHRE); // zalomená část segmentového štítu
    const arc = Array.from({ length: 7 }, (_, i): P2 => { const t = i / 6; return [e * (2.75 - 1.35 * t), G.cap + 0.42 + 0.75 * Math.sin(t * Math.PI / 2)]; }); m.trim(w, e > 0 ? arc : [...arc].reverse(), [[-0.12, 0], [-0.08, 0.4], [0.08, 0.52], [0.14, 0.5], [0.15, -0.5]], OCHRE);
    // velká voluta u paty křídla a její lem
    volute(m, tr(w, e * (G.wing - 0.78), 11.66, 0.02), 0.74, 0.12, OCHRE, 2.2, e); const edge = half.map(([x, y]): P2 => [e * x, y]); m.trim(w, e > 0 ? edge : [...edge].reverse(), [[-0.22, 0], [-0.18, 0.12], [0, 0.16], [0.06, 0.16], [0.07, -1.1]], OCHRE); block(m, w, Math.min(e * G.wing, e * 2.3), Math.max(e * G.wing, e * 2.3), y0 + 0.4, y0 + 0.58, 0, 0.12, OCHRE);
  }
  const top = Array.from({ length: 13 }, (_, i): P2 => { const t = 1 - i / 6; return [1.5 * t, G.cornice - 0.1 + 0.95 * Math.sqrt(1 - 0.92 * t * t)]; }); m.trim(w, top, [[-0.16, 0], [-0.12, 0.3], [0, 0.42], [0.1, 0.44], [0.12, -0.8]], OCHRE); shell(m, tr(w, 0, 14.5, 0.12), 0.75, STUCCO); shell(m, tr(w, 0, 10.62, 0.08), 0.6, STUCCO);
}

/** měděná báň s lucernou, špicí a koulí */
function crown(m: Mason, x: number, z: number, dome: readonly XZ[], lantern: P3 | null, cap: readonly XZ[], ball: number, tip: number, r: number): void {
  const ribs = (list: readonly XZ[], t: number): void => m.fine(() => { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, P = ([q, y]: XZ): THREE.Vector3 => V(x + q * Q * Math.sin(a), y, z + q * Q * Math.cos(a)); for (let j = 1; j < list.length; j++) m.rod(P(list[j - 1]), P(list[j]), t, COPPER, 4); } });
  const flat = (list: readonly XZ[]): P2[] => list.map(([q, y]): P2 => [q * Q, y]); m.loft(x, z, flat(dome), 8, COPPER); ribs(dome, 0.045);
  if (lantern) { const [q, y0, y1] = lantern; m.loft(x, z, [[q * Q * 0.72, y0 - 0.1], [q * Q * 0.72, y1 + 0.1]], 8, SHADE); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, p = q * Q, X = x + p * Math.sin(a), Z = z + p * Math.cos(a); m.box(X, Z, q * 0.26, q * 0.26, y0 - 0.1, y1 + 0.1, BLACK, a); } const p = octagon(x, z, q); for (const [y, o, h] of [[y0 - 0.12, 0.42, 0.22], [y1 - 0.08, 0.5, 0.24]]) m.course(p as P2[], [[-0.1, 0], [o * q * 0.5, h * 0.2], [o * q, h * 0.6], [o * q, h], [-0.1, h * 1.3]], y, BLACK); for (let i = 0; i < 8; i++) { const { f, m: w } = wallFrame(p[i], p[(i + 1) % 8]); m.plate(tr(w, -f.len / 2, 0, -0.1), slab(f.len, y0, y1), [shift(roundArch(f.len * 0.58, (y1 - y0) * 0.55, 8), 0, y0 + (y1 - y0) * 0.1)], -0.05, 0, COPPER); } m.loft(x, z, flat(cap), 8, COPPER); ribs(cap, 0.03); }
  m.ball(x, ball, z, r, GOLD, 14); m.rod(V(x, ball, z), V(x, tip - 0.3, z), 0.03, GOLD, 5);
}

function tower(m: Mason): void {
  const T = TOWER, h = T.half, body = rect4(T.x - h, T.x + h, T.z - h, T.z + h), p = octagon(T.x, T.z, T.r);
  for (let i = 0; i < 4; i++) { const { f, m: w } = wallFrame(body[i], body[(i + 1) % 4]), c = -f.len / 2, front = i === 2, o = shift(ellipse(0, 0, 0.62, 0.44, 20), c, 17.25);
    m.wall(w, [[-f.len, WEST.eaves], [0, WEST.eaves], [0, T.ledge], [-f.len, T.ledge]], front ? [] : [opening(m, w, o, 0.4, WHITE, OCHRE, FRAMES, 3, 3, 0.02)], WHITE);
    if (front) { const g = tr(w, c, 17.2); m.panel(g, ellipse(0, 0, 0.95, 0.52, 20), 0.08, STUCCO); m.trim(g, ellipse(0, 0, 0.95, 0.52, 20), [[-0.05, 0.05], [0, 0.16], [0.12, 0.14], [0.16, 0]], OCHRE, true); m.fine(() => { for (let j = 0; j < 4; j++) block(m, g, -0.72 + Math.abs(j - 1.5) * 0.12, 0.72 - Math.abs(j - 1.5) * 0.12, 0.25 - j * 0.18, 0.31 - j * 0.18, 0.08, 0.1, GOLD); for (const e of [-1, 1]) { volute(m, tr(g, e * 1.12, 0.12, 0.05), 0.26, 0.12, STUCCO, 1.4, e); leaf(m, tr(g, e * 0.9, -0.45, 0.05).multiply(turn(-e * 0.9)), 0.3, 0.6, 0.12, STUCCO); } }); } }
  m.course(body as P2[], [[0, -0.1], [0.12, -0.04], [0.16, 0.1], [0, 0.16]], 16.45, OCHRE); m.course(body as P2[], [[0, -0.3], [0.08, -0.26], [0.1, -0.12], [0.24, -0.04], [0.26, 0.08], [-1.2, 0.1]], T.ledge, OCHRE);
  // obelisky v nárožích
  for (const [x, z] of body) { const X = x - Math.sign(x - T.x) * 0.42, Z = z - Math.sign(z - T.z) * 0.42; m.box(X, Z, 0.72, 0.72, T.ledge, T.ledge + 0.22, OCHRE); m.loft(X, Z, [[0.42, T.ledge + 0.22], [0.12, T.ledge + 2.5]], 4, OCHRE); m.ball(X, T.ledge + 2.62, Z, 0.13, OCHRE, 8); m.fine(() => star(m, at(X, T.ledge + 2.95, Z), 0.22, GOLD, 8, 0.3)); }
  for (let i = 0; i < 8; i++) {
    const { f, m: w } = wallFrame(p[i], p[(i + 1) % 8]), c = -f.len / 2, axis = Math.abs(f.u) < 0.01 || Math.abs(f.v) < 0.01, o = shift(roundArch(1.12, T.spring - T.sill, 14), c, T.sill), g = tr(w, c, T.clock);
    m.wall(w, [[-f.len, T.ledge], [0, T.ledge], [0, T.eaves], [-f.len, T.eaves]], [o], WHITE); m.reveal(w, o, 0, -0.4, WHITE); m.trim(w, jambs(o), [[0, 0], [0, 0.05], [0.09, 0.06], [0.1, 0]], WHITE); block(m, w, c - 0.8, c + 0.8, T.sill - 0.2, T.sill - 0.04, 0, 0.16, OCHRE); block(m, w, c - 0.1, c + 0.1, T.spring + 0.5, T.spring + 0.85, 0, 0.14, OCHRE); for (const e of [-1, 1]) { block(m, w, c + e * 0.72 - 0.16, c + e * 0.72 + 0.16, T.spring - 0.12, T.spring + 0.04, 0, 0.1, OCHRE); block(m, w, c + e * 0.86 - 0.14, c + e * 0.86 + 0.14, T.ring + 0.15, T.eaves - 0.6, 0, 0.09, WHITE); }
    // zvony na trámech
    m.fine(() => { block(m, w, c - 0.6, c + 0.6, 23.35, 23.5, -0.75, -0.6, FRAMES); block(m, w, c - 0.6, c + 0.6, 24.0, 24.12, -0.75, -0.6, FRAMES); for (const [x, y, r] of [[0, 23.95, 0.3], [-0.3, 23.3, 0.2], [0.3, 23.3, 0.2]]) { const q = V(c + x, 0, -0.68).applyMatrix4(w); m.loft(q.x, q.z, [[r * 1.05, y - r * 1.9], [r, y - r * 1.75], [r * 0.7, y - r * 1.1], [r * 0.58, y - r * 0.4], [r * 0.3, y - 0.05], [0.02, y]], 12, BRONZE, 0, true); } });
    if (!axis) { const q = shift(ellipse(0, 0, 0.34, 0.6, 18), 0, 0.3); m.panel(g, q, 0.02, SHADE); m.trim(g, q, RIM, OCHRE, true); continue; }
    // ciferník s římskými číslicemi z tahů
    const R = T.clockR, disc = ellipse(0, 0, R, R, 40); m.panel(g, disc, 0.09, DIAL); m.trim(g, disc, [[-0.02, 0.09], [0, 0.16], [0.07, 0.14], [0.09, 0]], GOLD, true);
    for (const q of [0.62, 0.36]) m.trim(g, ellipse(0, 0, R * q, R * q, 32), [[0, 0.09], [0, 0.115], [0.025, 0.115], [0.025, 0.09]], GOLD, true);
    ['I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'].forEach((t, j) => lettering(m, g.clone().multiply(turn(-(j + 1) * Math.PI / 6)).multiply(at(0, R * 0.68, 0.095)).multiply(new THREE.Matrix4().makeScale(0.62, 1, 1)), t, R * 0.25, GOLD, 0.17, 0.004));
    m.fine(() => { for (let j = 0; j < 12; j++) star(m, g.clone().multiply(turn(-(j + 0.5) * Math.PI / 6)).multiply(at(0, R * 0.5, 0.095)), 0.045, GOLD, 5, 0.45); }); star(m, tr(g, 0, 0, 0.1), R * 0.24, GOLD, 12, 0.6); block(m, g.clone().multiply(turn(-0.9)), -0.028, 0.028, -0.15, R * 0.82, 0.13, 0.15, GOLD); block(m, g.clone().multiply(turn(-5.0)), -0.04, 0.04, -0.12, R * 0.52, 0.12, 0.14, GOLD);
    shell(m, tr(g, 0, R + 0.1, 0.06), 0.72, STUCCO); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(g, e * 0.85, 1.0, 0.05), 0.2, 0.12, STUCCO, 1.4, e); leaf(m, tr(g, e * 1.12, 0.25, 0.04), 0.16, 0.6, 0.08, STUCCO); } });
  }
  m.loft(T.x, T.z, [[1.2, T.sill - 0.2], [1.2, T.eaves]], 8, SHADE); m.prism(octagon(T.x, T.z, T.r - 0.35) as P2[], T.sill - 0.25, T.sill - 0.05, SHADE, true);
  m.course(p as P2[], [[0, -0.12], [0.12, -0.06], [0.16, 0.1], [0, 0.2]], T.ring, OCHRE); m.course(p as P2[], [[0, -0.6], [0.06, -0.56], [0.08, -0.42], [0.22, -0.36], [0.24, -0.24], [0.44, -0.14], [0.48, 0], [0.55, 0.03]], T.eaves, OCHRE); m.course(p as P2[], [[0.55, 0.02], [0.6, 0.04], [0.58, 0.12], [0.3, 0.14]], T.eaves, BLACK);
  crown(m, T.x, T.z, T.dome, T.lantern, T.cap, T.ball, T.star + 0.2, 0.36); star(m, at(T.x, T.star, T.z), 0.34, GOLD, 8, 0.25); star(m, at(T.x, T.star, T.z, Math.PI / 2), 0.34, GOLD, 8, 0.25);
  { const g = at(T.x, 30.7, T.z + 1.66); star(m, g, 1.02, GOLD, 9, 0.28); star(m, g.clone().multiply(turn(0.35)), 0.7, GOLD, 9, 0.4); m.mesh(new THREE.SphereGeometry(0.2, 10, 8), g, SILVER, true); }
}

/** arkády nádvoří: přízemí s chodbou, patro s velkými okny */
function arcades(m: Mason): void {
  const low = -m.under, red: Stone = FRAMES, belt = 5.15;
  for (const [a, b] of COURT) {
    const { f, m: w } = wallFrame(a, b), n = Math.max(3, Math.round(f.len / 3.5)), bay = f.len / n, holes: P2[][] = [];
    for (let i = 0; i < n; i++) {
      const x = -(i + 0.5) * bay, o = shift(roundArch(2.35, 2.75, 16), x, 0.05), u = shift(roundArch(2.3, 1.35, 16), x, 5.95); m.reveal(w, o, 0, -0.55, COURTWALL); m.trim(w, jambs(o).slice(1, -1), [[0, 0], [0, 0.05], [0.18, 0.08], [0.24, 0.08], [0.25, 0]], COURTWALL); block(m, w, x - 0.2, x + 0.2, 3.95, 4.55, 0, 0.18, COURTWALL); for (const e of [-1, 1]) block(m, w, x + e * 1.38 - 0.22, x + e * 1.38 + 0.22, 2.62, 2.8, 0, 0.13, COURTWALL);
      holes.push(o, opening(m, w, u, 0.4, COURTWALL, COURTWALL, red, 3, 3, 0.04)); block(m, w, x - 1.35, x + 1.35, 5.72, 5.92, 0, 0.16, COURTWALL); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, x + e * 0.3, 8.62, 0.08), 0.2, 0.12, COURTWALL, 1.5, e); } }); block(m, w, x - 0.13, x + 0.13, 8.45, 8.85, 0, 0.16, COURTWALL);
    }
    m.wall(w, [[-f.len, low], [0, low], [0, COURT_EAVES], [-f.len, COURT_EAVES]], holes, COURTWALL);
    // chodba za arkádami
    m.panel(w, [[-f.len - 3.2, low], [3.2, low], [3.2, 4.6], [-f.len - 3.2, 4.6]], -3.2, { color: '#b9a78a', soot: 0.3, ao: 0.42 }); { const P = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyMatrix4(w); m.quad(P(-f.len - 3.2, 4.6, -3.2), P(3.2, 4.6, -3.2), P(0, 4.6, -0.1), P(-f.len, 4.6, -0.1), { ...COURTWALL, ao: 0.5 }); m.quad(P(-f.len, 0.05, 0), P(0, 0.05, 0), P(3.2, 0.05, -3.2), P(-f.len - 3.2, 0.05, -3.2), { ...SAND, ao: 0.5 }); }
    for (let i = 0; i <= n; i++) { const s = Math.min(f.len - 0.36, Math.max(0.36, i * bay)); court.pilaster(m, w, s, 0, belt - 0.25, 0.62, 0.16, false); court.pilaster(m, w, s, belt + 0.35, 9.1, 0.62, 0.14, false); m.fine(() => { const g = tr(w, -s, 0, 0.14); m.trim(g, ellipse(0, 6.9, 0.13, 0.22, 14), [[0, 0], [0, 0.04], [0.05, 0.03], [0.06, 0]], COURTWALL, true); for (const e of [-1, 1]) volute(m, tr(g, e * 0.13, 8.4, 0), 0.12, 0.06, COURTWALL, 1.3, e); leaf(m, tr(g, 0, 8.1, 0), 0.22, 0.3, 0.06, COURTWALL); for (let j = 0; j < 3; j++) m.ball(...(V(0, 7.95 - j * 0.16, 0.03).applyMatrix4(g).toArray() as P3), 0.05 - j * 0.008, COURTWALL, 5); }); }
    block(m, w, -f.len, 0, belt - 0.25, belt, 0, 0.26, COURTWALL); m.quad(V(-f.len, belt, 0.42).applyMatrix4(w), V(0, belt, 0.42).applyMatrix4(w), V(0, belt + 0.28, 0).applyMatrix4(w), V(-f.len, belt + 0.28, 0).applyMatrix4(w), TILE); m.fine(() => { const k = Math.round(f.len / 0.24); for (let i = 0; i < k; i++) { const x = -(i + 0.5) / k * f.len; m.rod(V(x, belt + 0.02, 0.45).applyMatrix4(w), V(x, belt + 0.3, 0).applyMatrix4(w), 0.07, TILE, 4); } });
    block(m, w, -f.len, 0, 9.1, 9.3, 0, 0.18, COURTWALL); block(m, w, -f.len, 0, 9.3, COURT_EAVES, 0, 0.34, COURTWALL);
  }
}

/** Svatá chýše: řád polosloupů, výklenky s proroky, reliéfy, meandr a atika s kuželkami */
function holyHouse(m: Mason, st: Statues): void {
  const S = CASA, low = -m.under, p = rect4(S.x0, S.x1, S.z0, S.z1), base = 1.75, ids = ['kniha', 'biskup', 'josef', 'svetice', 'salvator'];
  let k = 0;
  for (let i = 0; i < 4; i++) {
    const { f, m: w } = wallFrame(p[i], p[(i + 1) % 4]), cols = i % 2 ? S.long : S.short, holes: P2[][] = [];
    for (let j = 0; j + 1 < cols.length; j++) {
      const a = cols[j], b = cols[j + 1], x = -(a + b) / 2, narrow = b - a < 2;
      if (narrow) for (const [y, id] of [[2.05, ids[k++ % 5]], [4.25, ids[(k + 1) % 5]]] as const) { const o = shift(roundArch(0.86, 1.4, 12), x, y); m.reveal(w, o, 0, -0.42, CASADARK); m.panel(w, o, -0.41, CASADARK); m.trim(w, jambs(o), [[0, 0], [0, 0.05], [0.09, 0.05], [0.1, 0]], CASASTONE); holes.push(o); block(m, w, x - 0.55, x + 0.55, y - 0.16, y - 0.02, -0.2, 0.1, CASASTONE); const q = scaled(tr(w, x, y, -0.16), 0.82); light(m, st, id, q, CASASTONE); }
      else {
        // reliéf v rámu nad portálem s trojúhelným štítem
        const g = tr(w, x, 0), hw = (b - a) / 2 - 0.42, o = slab(2 * hw, 4.2, 6.05); m.panel(g, o, 0.02, CASADARK); m.trim(g, o, [[0, 0], [0, 0.08], [0.1, 0.1], [0.14, 0]], CASASTONE, true);
        m.fine(() => { for (let q = 0; q < 5; q++) place(m, st, `${ids[(q + j + i) % 5]}~`, flatten(tr(g, (q - 2) * hw * 0.38, 4.25 + (q % 2) * 0.22, 0.04).multiply(at(0, 0, 0, (q - 2) * -0.3)), 0.68 + (q % 2) * 0.05, 0.55), CASASTONE); for (let q = 0; q < 6; q++) volute(m, tr(g, (q - 2.5) * hw * 0.32, 5.85, 0.02), 0.14, 0.06, CASASTONE, 1.4, q % 2 ? 1 : -1); });
        const door = i % 2 === 1; if (door) { const d = slab(1.05, 0.05, 2.3); m.reveal(g, d, 0, -0.3, CASASTONE); m.panel(g, d, -0.28, SHADE); holes.push(shift(d, x, 0)); m.trim(g, jambs(d), [[0, 0], [0, 0.14], [0.2, 0.18], [0.24, 0]], CASASTONE); } else m.trim(g, slab(1.5, 2.05, 2.75), [[0, 0], [0, 0.05], [0.08, 0.05], [0.1, 0]], CASASTONE, true);
        block(m, g, -0.95, 0.95, 2.72, 2.95, 0, 0.32, CASASTONE); m.panel(g, [[-0.95, 2.95], [0.95, 2.95], [0, 3.55]], 0.16, CASADARK); m.trim(g, [[1.05, 2.93], [0, 3.6], [-1.05, 2.93]], [[-0.04, 0.1], [0, 0.32], [0.1, 0.38], [0.12, 0]], CASASTONE); m.fine(() => { for (const e of [-1, 1]) place(m, st, 'andel~', flatten(tr(g, e * 0.55, 3.3, 0.2).multiply(turn(-e * 0.7)), 0.48, 0.9), CASASTONE); for (const e of [-1, 1]) { m.trim(g, shift(slab(0.5, 2.95, 3.9), e * (hw - 0.3), 0), [[0, 0], [0, 0.05], [0.05, 0.05], [0.06, 0]], CASASTONE, true); volute(m, tr(g, e * (hw - 0.3), 3.4, 0.02), 0.18, 0.06, CASASTONE, 1.4, e); } });
      }
      // sokl s kazetami a festony pod kladím
      const g = tr(w, x, 0), h = (b - a) / 2 - 0.3, door = !narrow && i % 2 === 1; m.fine(() => { for (const e of narrow ? [0] : [-0.62, 0.62]) { const u = door ? e * 1.15 : e, c = tr(g, u * h, 1.1, 0.12), q = narrow ? h * 0.8 : door ? h * 0.22 : h * 0.42; m.trim(c, slab(2 * q, -0.34, 0.34), [[0, 0], [0, 0.05], [0.05, 0.05], [0.06, 0]], CASASTONE, true); star(m, tr(c, 0, 0, 0.02), 0.22, CASASTONE, 4, 0.7); } for (const e of narrow ? [0] : [-0.5, 0.5]) { for (const q of [-1, 1]) { volute(m, tr(g, e * h + q * 0.3, 6.32, 0.05), 0.15, 0.08, CASASTONE, 1.4, q); leaf(m, tr(g, e * h + q * 0.12, 6.18, 0.05).multiply(turn(-q * 1.2)), 0.2, 0.42, 0.1, CASASTONE); } } });
      if (!door) block(m, w, -b, -a, 0.72, 1.5, 0, 0.12, CASASTONE); else for (const e of [-1, 1]) { const u = x + e * (0.8 + (b - a) / 2) / 2, q = ((b - a) / 2 - 0.8) / 2; block(m, w, u - q, u + q, 0.72, 1.5, 0, 0.12, CASASTONE); }
    }
    m.wall(w, [[-f.len, low], [0, low], [0, S.eaves], [-f.len, S.eaves]], holes, CASASTONE);
    for (const s of cols) {
      const g = tr(w, -s, 0); block(m, g, -0.38, 0.38, low, base, 0, 0.42, CASASTONE); const c = V(0, 0, 0.08).applyMatrix4(g), r = 0.27; m.loft(c.x, c.z, [[r * 1.35, base], [r * 1.35, base + 0.1], [r * 1.1, base + 0.2], [r, base + 0.25]], 16, CASASTONE, 0, true); const P = (q: number, y: number, a: number): THREE.Vector3 => { const t = (a / 28) * Math.PI * 2, u = r * q * (a % 2 ? 0.9 : 1); return V(Math.sin(t) * u, y, 0.08 + Math.cos(t) * u).applyMatrix4(g); };
      for (let a = -8; a < 8; a++) m.quad(P(1, base + 0.25, a), P(1, base + 0.25, a + 1), P(0.88, 6.05, a + 1), P(0.88, 6.05, a), CASASTONE); m.loft(c.x, c.z, [[r * 0.88, 6.05], [r * 0.95, 6.3], [r * 1.4, 6.55]], 10, CASASTONE, 0, true); m.fine(() => { for (const a of [-0.9, 0, 0.9]) leaf(m, tr(g, 0, 6.05, 0.08).multiply(at(0, 0, 0, a)).multiply(at(0, 0, r * 0.88)), 0.24, 0.34, 0.14, CASASTONE); for (const e of [-1, 1]) volute(m, tr(g, e * 0.24, 6.46, 0.3), 0.1, 0.08, CASASTONE, 1.4, e); }); block(m, g, -0.4, 0.4, 6.55, S.order + 0.04, 0, 0.5, CASASTONE);
      block(m, g, -0.4, 0.4, S.order + 0.04, 7.55, 0, 0.42, CASASTONE);
    }
    // meandr na vlysu
    m.fine(() => { const y = 7.12, n = Math.round(f.len / 0.42); for (let j = 0; j < n; j++) { const x = -(j + 0.5) / n * f.len, z = cols.some((s) => Math.abs(-s - x) < 0.42) ? 0.42 : 0.1, B = (x0: number, x1: number, y0: number, y1: number): void => block(m, w, x + x0, x + x1, y + y0, y + y1, z, z + 0.03, CASADARK); B(-0.2, 0.2, 0.16, 0.2); B(-0.2, -0.16, -0.2, 0.16); B(-0.2, 0.08, -0.2, -0.16); B(0.04, 0.08, -0.16, 0.04); B(-0.08, 0.04, 0, 0.04); } const k2 = Math.round(f.len / 0.2); for (let j = 0; j < k2; j++) { const x = -(j + 0.5) / k2 * f.len; block(m, w, x - 0.055, x + 0.055, 7.58, 7.72, 0.1, 0.52, CASASTONE); } });
    // atika: kuželky s postavami
    m.fine(() => { const n = Math.round(f.len / 0.3); for (let j = 1; j < n; j++) { const q = V(-(j / n) * f.len, 0, -0.16).applyMatrix4(w); m.loft(q.x, q.z, [[0.05, 8.2], [0.11, 8.38], [0.05, 8.62], [0.09, 8.8]], 5, CASASTONE, 0, true); } });
  }
  m.course(p as P2[], [[0.05, 0], [0.14, 0], [0.14, 0.55], [0.3, 0.62], [0.32, 0.74], [0.58, 0.82], [0.62, 1], [0.1, 1.06]], S.order + 0.12, CASASTONE); m.course(p as P2[], [[0.66, 1], [0.68, 1.06], [0.08, 1.32]], S.order + 0.12, TILE);
  m.course(p as P2[], [[0.3, 0], [0.3, 0.35 - low], [0.1, 0.42 - low]], low, SAND); m.course(p as P2[], [[0.05, 0], [0.2, 0.02], [0.2, 0.12], [0.06, 0.2]], 1.5, CASASTONE); m.course(p as P2[], [[0.05, 8.02], [0.05, 8.2], [-0.3, 8.2]], 0, CASASTONE);
  m.course(p as P2[], [[-0.3, 8.8], [0.06, 8.8], [0.1, 8.92], [0.02, 8.98], [0.02, 9.2], [0.2, 9.28], [0.36, 9.4], [0.42, 9.58], [0.3, 9.62]], 0, CASASTONE);
}

function church(m: Mason): void {
  const C = CHURCH, low = -m.under, p = C.plan;
  for (let i = 0; i < p.length; i++) {
    const { f, m: w } = wallFrame(p[i], p[(i + 1) % p.length]), holes: P2[][] = [], long = f.len > 10, front = i === 9, n = long && !front ? 2 : f.len > 5 ? 1 : 0;
    for (let j = 0; j < n; j++) { const x = -(j + 0.5) / n * f.len; if (long && Math.abs(V(x, 0, 0).applyMatrix4(w).z + 37.5) < 2.6) continue; holes.push(opening(m, w, shift(roundArch(1.6, 2.9, 14), x, front ? 5 : 5.4), 0.45, COURTWALL, COURTWALL, FRAMES, 4, 6, 0.025)); block(m, w, x - 1.15, x + 1.15, front ? 4.65 : 5.05, front ? 4.85 : 5.25, 0, 0.18, COURTWALL); }
    const h0 = C.drop[i], h1 = C.drop[(i + 1) % p.length]; m.wall(w, [[-f.len, low], [0, low], [0, h0], [-f.len, h1]], holes, COURTWALL); m.trim(w, [[0, h0], [-f.len, h1]], [[-1, 0], [-0.96, 0.08], [-0.75, 0.1], [-0.7, 0.04], [-0.5, 0.04], [-0.4, 0.2], [-0.25, 0.24], [-0.15, 0.42], [0, 0.46], [0.02, 0]], COURTWALL); for (const s of f.len > 5 ? [0.6, f.len - 0.6, ...(n > 1 ? [f.len / 2] : [])] : [f.len / 2]) court.pilaster(m, w, s, 1, h0 + (h1 - h0) * s / f.len - 1, 0.8, 0.18, f.len > 3); block(m, w, -f.len, 0, low, 1, 0, 0.12, SAND);
  }
  for (const [x, z] of TWINS.at) {
    const h = TWINS.half, q = rect4(x - h, x + h, z - h, z + h);
    for (let i = 0; i < 4; i++) { const { f, m: w } = wallFrame(q[i], q[(i + 1) % 4]), c = -f.len / 2, o = shift(roundArch(1.25, 1.7, 12), c, 15); m.reveal(w, o, 0, -0.35, WHITE); m.panel(w, o, -0.33, SHADE); m.trim(w, jambs(o), RIM, OCHRE); m.fine(() => { for (let j = 0; j < 9; j++) block(m, w, c - 0.62, c + 0.62, 15.1 + j * 0.2, 15.15 + j * 0.2, -0.33, -0.12, FRAMES); }); m.wall(w, [[-f.len, 6.5], [0, 6.5], [0, TWINS.eaves], [-f.len, TWINS.eaves]], [o], WHITE); for (const s of [0.42, f.len - 0.42]) white.pilaster(m, w, s, 13.9, TWINS.eaves - 0.6, 0.55, 0.12, false); }
    m.course(q as P2[], [[0, 0], [0.14, 0.05], [0.16, 0.2], [0, 0.28]], 13.6, OCHRE); m.course(q as P2[], [[0, -0.6], [0.08, -0.56], [0.1, -0.4], [0.3, -0.26], [0.4, -0.1], [0.42, 0.02], [-0.4, 0.14]], TWINS.eaves, OCHRE);
    crown(m, x, z, TWINS.dome, TWINS.lantern, TWINS.cap, TWINS.ball, TWINS.tip, 0.24); cross(m, x, z, TWINS.ball, TWINS.tip);
  }
}
const cross = (m: Mason, x: number, z: number, y0: number, y1: number): void => { m.rod(V(x, y0, z), V(x, y1, z), 0.03, GOLD, 5); m.rod(V(x - 0.24, y1 - 0.32, z), V(x + 0.24, y1 - 0.32, z), 0.028, GOLD, 5); };

/** kašna nádvoří se sousoším v oblacích */
function fountain(m: Mason, st: Statues, x: number, z: number, id: string): void {
  const y = m.ground(x, z); m.loft(x, z, [[2, y - 0.5], [2, y + 0.45], [2.1, y + 0.5], [2.1, y + 0.66], [1.75, y + 0.68], [1.7, y + 0.2], [0, y + 0.2]], 8, SAND); m.box(x, z, 1.5, 1.5, y, y + 1.9, SAND); m.box(x, z, 1.75, 1.75, y + 1.9, y + 2.1, SAND);
  m.loft(x, z, [[0.62, y + 2.1], [0.7, y + 2.5], [0.5, y + 3.2], [0.3, y + 3.7]], 12, PUTTO, 0, true);
  for (let i = 0; i < 30; i++) { const a = i * 2.4, t = i / 30, r = 0.8 * (1 - t * 0.55) * 0.8, k = 0.27 - 0.07 * t + 0.05 * Math.sin(i * 5); m.mesh(new THREE.SphereGeometry(k, 7, 5), at(x + r * Math.sin(a), y + 2.2 + t * 1.5, z + r * Math.cos(a), a).multiply(new THREE.Matrix4().makeScale(1.35, 0.75, 1)), PUTTO, true); }
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; light(m, st, 'andel', scaled(at(x + 0.75 * Math.sin(a), y + 2.15 + (i % 2) * 0.55, z + 0.75 * Math.cos(a), a), 0.55), PUTTO); }
  const f = scaled(at(x, y + 3.65, z, id === 'svetice' ? 0.3 : -0.3), 1.05); figure(m, st, id, f, PUTTO); halo(m, f);
}

export function loreta(m: Mason, st: Statues): void {
  const low = -m.under;
  // vnější stěny (západní strany boční části kreslí průčelí)
  for (const [a, b, h, e] of OUTER) { if (a[1] === WEST.side && b[1] === WEST.side) continue; const { f, m: w } = wallFrame(a, b); m.panel(w, [[-f.len, low], [0, low], [0, h], [-f.len, e ?? h]], 0, WHITE); if (f.len < 3) continue; block(m, w, -f.len, 0, low, 0.9, 0, 0.1, PLINTH); if (e === undefined) { block(m, w, -f.len, 0, h - 0.5, h - 0.28, 0, 0.14, OCHRE); block(m, w, -f.len, 0, h - 0.28, h - 0.02, 0, 0.3, OCHRE); } }
  for (const [a, b, h] of ANNEX) { const q = rect4(a[0], b[0], a[1], b[1]); m.prism(q as P2[], low, h, WHITE, true); m.course(q as P2[], [[0, -0.4], [0.1, -0.35], [0.14, -0.2], [0.3, -0.06], [0.32, 0.04], [-0.4, 0.2]], h, COURTWALL); if (Math.abs(a[0]) < 24 && Math.abs(b[0]) < 24) m.loft((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, [[3.2, h + 0.05], [0.05, h + 1.5]], 4, TILE); }
  const v = (p: P3): THREE.Vector3 => V(...p); for (const { p } of roofs()) { m.tri(v(p[0]), v(p[1]), v(p[2]), TILE); if (p.length > 3) m.tri(v(p[0]), v(p[2]), v(p[3]), TILE); }
  // hřebenáče
  const ridge = (...list: P3[]): void => { for (let i = 1; i < list.length; i++) m.rod(v(list[i - 1]), v(list[i]), 0.14, TILE, 6); }; ridge([-23.4, 13.4, -36], [-23.9, 12.7, -4.4], [-17.8, 15.15, -3.3], [18.1, 15.15, -2.9], [24.5, 12.5, -3.7], [24.6, 13.6, -35.5], [8.5, 13.7, -35.4]); ridge([-7, 13.6, -36], [-23.4, 13.4, -36]); ridge([0.9, 18.5, -34.5], [1, 18.5, -52.2]); ridge([0.4, CASA.ridge, CASA.z0 + 3.7], [0.4, CASA.ridge, CASA.z1 - 3.7]);
  // komíny a vikýře do nádvoří
  for (const x of [-14.5, -6.8, 7.4, 15]) { m.box(x, -3.8, 0.85, 0.6, 13.8, 16.6, WHITE); m.box(x, -3.8, 1.05, 0.8, 16.5, 16.7, OCHRE); m.mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.6, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), at(x, 16.7, -3.8), COPPER, true); }
  for (const x of [-11, 11.5]) { const f = at(x, 11.2, -7.7, Math.PI); block(m, f, -0.6, 0.6, 0, 0.75, -1.2, 0.1, BLACK); m.panel(f, slab(0.9, 0.12, 0.65), 0.11, SHADE); m.quad(V(-0.8, 0.77, 0.35).applyMatrix4(f), V(0.8, 0.77, 0.35).applyMatrix4(f), V(0.8, 1.3, -1.9).applyMatrix4(f), V(-0.8, 1.3, -1.9).applyMatrix4(f), TILE); }
  arcades(m); holyHouse(m, st); church(m);
  for (const [x, z] of TURRETS.at) { const p = octagon(x, z, TURRETS.r); for (let i = 0; i < 8; i++) { const { f, m: w } = wallFrame(p[i], p[(i + 1) % 8]), o = shift(roundArch(0.5, 0.75, 8), -f.len / 2, 12.1); m.reveal(w, o, 0, -0.2, OCHRE); m.panel(w, o, -0.19, SHADE); m.wall(w, [[-f.len, TURRETS.foot], [0, TURRETS.foot], [0, TURRETS.eaves], [-f.len, TURRETS.eaves]], [o], WHITE); m.trim(w, jambs(o), [[0, 0], [0, 0.04], [0.09, 0.04], [0.1, 0]], OCHRE); } m.course(p as P2[], [[0, -0.35], [0.06, -0.3], [0.1, -0.15], [0.26, -0.05], [0.3, 0.06]], TURRETS.eaves, OCHRE); crown(m, x, z, TURRETS.dome, null, [], TURRETS.ball, TURRETS.tip, 0.18); cross(m, x, z, TURRETS.ball, TURRETS.tip); }
  tower(m); facade(m, st); fountain(m, st, -12, -19.6, 'svetice'); fountain(m, st, 12.6, -19.4, 'salvator');
  // balustráda s andílky sleduje svah náměstí
  const Z = FENCE.z, post = (x: number, i: number): void => { const y = m.ground(x, Z); m.box(x, Z, 0.95, 0.95, y - 1, y + 0.3, RAIL); m.box(x, Z, 0.75, 0.75, y + 0.3, y + 1.2, RAIL); m.box(x, Z, 0.95, 0.95, y + 1.2, y + 1.36, RAIL); figure(m, st, i % 3 ? 'andel' : 'josef', scaled(at(x, y + 1.36, Z, (i % 5 - 2) * 0.2), 0.58), i % 4 === 1 ? { ...PUTTO, color: '#cbc3b2', soot: 0.3 } : FIGURE); };
  const cuts = [...FENCE.posts, FENCE.gate]; cuts.forEach((s, i) => { post(WEST.axis - s, i); post(WEST.axis + s, i + 3); });
  for (const [a, b] of FENCE.runs) { const xs = [...new Set([a, ...FENCE.posts.flatMap((s) => [WEST.axis - s, WEST.axis + s]).filter((x) => x > a + 0.6 && x < b - 0.6), b])].sort((p, q) => p - q); for (let i = 1; i < xs.length; i++) { const x0 = xs[i - 1], x1 = xs[i], y = (m.ground(x0, Z) + m.ground(x1, Z)) / 2; m.box((x0 + x1) / 2, Z, x1 - x0, 0.5, y - 1, y + 0.1, RAIL); openwork(m, x0, x1, y + 0.1, Z); } }
}
