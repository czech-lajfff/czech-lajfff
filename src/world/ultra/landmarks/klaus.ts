// Klausová synagoga v Ultra (raně barokní síň z roku 1694, úpravy 1884): východní štít s nástavcem a deskami Desatera, vlys s terči,
// oblouková okna se štukovým rámem a klenákem, předsíň s dřevěnými vraty k ulici. Půdorys, střechy a výšky sdílí s běžným modelem
// (josefovPlan.ts), členění je z fotografií. Nápisy na deskách a pamětních tabulích model nenapodobuje.
import * as THREE from 'three';
import { edges, KLAUS, type Edge } from '../../josefovPlan';
import { GLASS, GOLD, IRON } from './gothic';
import { KIND, LAYER, ellipse, offset, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { METAL, both, edgeFrame, extrude, roofOf, wallOf } from './josefov';
import { V, block, tr } from './palace';
import { pipe } from './staronova';

const WALL: Stone = { color: '#ebe5d8', layer: LAYER.stucco, rough: 0.93, soot: 0.12 }, TRIM: Stone = { color: '#ded5c4', layer: LAYER.stucco, rough: 0.9, soot: 0.18 }, STONE: Stone = { color: '#857a69', rough: 0.9, soot: 0.3 };
const TILES: Stone = { color: '#9c553b', layer: LAYER.tile, rough: 0.86 }, WOOD: Stone = { color: '#6d3d25', layer: LAYER.wood, rough: 0.6 }, DARK: Stone = { color: '#231f1c', kind: KIND.paint }, GILT: Stone = { ...GOLD, color: '#b9954f', rough: 0.5 }, PLAQUE: Stone = { color: '#c4c9cc', rough: 0.6 };
const FOOT = -1.2, LOW = 3.4;
type M4 = THREE.Matrix4;

/** oblouková okna ve společném štukovém rámu: šambrána, patky, klenák, parapet, mříž; `us` osy, `round` = výška i s obloukem */
function arched(m: Mason, f: M4, us: readonly number[], y: number, w: number, h: number, dark = false): P2[][] {
  const hs = h - w / 2, o = roundArch(w, hs, 12), b = Math.min(0.24, w * 0.24), holes: P2[][] = [];
  for (const u of us) {
    const g = tr(f, u, y), P = (a: number, v: number) => V(a, v, -0.26).applyMatrix4(g); holes.push(shift(o, u, y));
    m.reveal(g, o, 0, -0.34, WALL, 0.03); m.panel(g, offset(o, -0.03), -0.33, dark ? DARK : GLASS);
    m.trim(g, o.slice(1), [[0, 0], [0, 0.045], [b * 0.3, 0.06], [b * 0.75, 0.06], [b, 0.035], [b, 0]], TRIM);
    block(m, g, -0.07 - b * 0.15, 0.07 + b * 0.15, hs + w / 2 - 0.03, hs + w / 2 + b + 0.12, 0, 0.12, TRIM); for (const e of [-1, 1]) block(m, g, e > 0 ? w / 2 - 0.01 : -w / 2 - b - 0.05, e > 0 ? w / 2 + b + 0.05 : -w / 2 + 0.01, hs - 0.09, hs + 0.05, 0, 0.1, TRIM);
    if (dark) m.fine(() => { for (let v = 0.1; v < hs; v += 0.13) block(m, g, -w / 2 + 0.04, w / 2 - 0.04, v, v + 0.04, -0.3, -0.18, WOOD); });
    else m.fine(() => {
      const n = Math.max(3, Math.round(w / 0.24)); for (let i = 1; i < n; i++) { const a = -w / 2 + w * i / n; m.rod(P(a, 0), P(a, hs + Math.sqrt(Math.max(0, (w / 2) ** 2 - a * a))), 0.011, IRON, 4); }
      for (let v = 0.35; v < hs + 0.05; v += 0.38) m.rod(P(-w / 2, v), P(w / 2, v), 0.013, IRON, 4); m.trim(g, roundArch(w * 0.5, 0.001, 8).slice(1).map(([a, v]): P2 => [a, v + hs]), [[0, -0.27], [0, -0.25], [0.02, -0.25]], IRON);
    });
  }
  const x0 = Math.min(...us) - w / 2 - b, x1 = Math.max(...us) + w / 2 + b; m.trim(tr(f, 0, y), [[x1 + 0.06, -0.2], [x0 - 0.06, -0.2]], [[0.02, 0], [-0.02, 0.07], [0.1, 0.13], [0.2, 0.15], [0.22, 0]], TRIM); return holes;
}
/** dvoukřídlá dřevěná vrata v plochém kamenném rámu */
function gate(m: Mason, f: M4, u: number, y0: number, y1: number, w: number): P2[] {
  const g = tr(f, u, y0), h = y1 - y0, o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]; m.reveal(g, o, 0, -0.2, STONE); m.trim(g, o.slice(1).concat([o[0]]), [[0, 0], [0, 0.03], [0.16, 0.03], [0.16, 0]], STONE); m.panel(g, o, -0.18, WOOD);
  for (const e of [-1, 1]) { const a = e > 0 ? 0.015 : -w / 2 + 0.03, b = e > 0 ? w / 2 - 0.03 : -0.015; block(m, g, a, b, 0.02, h - 0.02, -0.18, -0.1, WOOD); for (const [v0, v1] of [[0.14, 0.3], [0.36, 0.6], [0.66, 0.92]]) { const q: P2[] = [[a + 0.11, v0 * h], [b - 0.11, v0 * h], [b - 0.11, v1 * h], [a + 0.11, v1 * h]]; m.trim(g, q, [[-0.05, -0.1], [-0.03, -0.055], [0.02, -0.055], [0.03, -0.1]], WOOD, true); m.fine(() => block(m, g, a + 0.2, b - 0.2, v0 * h + 0.09, v1 * h - 0.09, -0.1, -0.07, WOOD)); } }
  m.fine(() => { for (const e of [-1, 1]) m.ball(...V(e * 0.09, 1.1, -0.06).applyMatrix4(g).toArray(), 0.035, METAL, 8); });
  return shift(o, u, y0);
}
/** obdélné okno s kamenným rámem a prutem uprostřed */
function pane(m: Mason, f: M4, u: number, y: number, w: number, h: number, frame = STONE, mullion = true): P2[] {
  const g = tr(f, u, y), o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]; m.reveal(g, o, 0, -0.24, frame); m.panel(g, o, -0.22, GLASS); m.trim(g, o, [[0, 0], [0, 0.035], [0.16, 0.035], [0.16, 0]], frame, true); if (mullion) block(m, g, -0.07, 0.07, 0, h, -0.22, -0.02, frame);
  m.fine(() => { const P = (a: number, v: number) => V(a, v, -0.15).applyMatrix4(g); for (let v = 0.25; v < h; v += 0.3) m.rod(P(-w / 2, v), P(w / 2, v), 0.011, IRON, 4); for (let a = -w / 2 + 0.18; a < w / 2; a += 0.19) m.rod(P(a, 0), P(a, h), 0.011, IRON, 4); });
  return shift(o, u, y);
}
/** korunní římsa pod okapem */
function cornice(m: Mason, e: Edge, y = Math.min(...e.top.map((t) => t[1]))): void {
  const { f } = edgeFrame(e), a = e.len / 2 + 0.02; m.trim(f, [[a, y - 0.7], [-a, y - 0.7]], [[0, 0], [0.02, 0.05], [0.12, 0.06], [0.2, 0.14], [0.3, 0.2], [0.42, 0.24], [0.46, 0.24], [0.46, 0]], TRIM);
}

/** východní štít síně */
function gable(m: Mason, e: Edge): void {
  const { f, top } = edgeFrame(e), a = e.len / 2;
  const holes = [...arched(m, f, [-2.6], 7.4, 1.5, 4.1), ...arched(m, f, [2.6], 7.4, 1.5, 4.1)], oval = ellipse(0, 14.2, 0.78, 0.6, 24);
  m.reveal(f, oval, 0, -0.35, WALL); m.panel(f, oval, -0.33, GLASS); m.trim(f, oval, [[0, 0], [0, 0.05], [0.06, 0.08], [0.18, 0.06], [0.2, 0]], TRIM, true); m.fine(() => { const P = (x: number, y: number) => V(x, y, -0.25).applyMatrix4(f); for (const x of [-0.39, 0, 0.39]) { const h = 0.6 * Math.sqrt(1 - (x / 0.78) ** 2); m.rod(P(x, 14.2 - h), P(x, 14.2 + h), 0.012, IRON, 4); } for (const y of [-0.22, 0.22]) { const w = 0.78 * Math.sqrt(1 - (y / 0.6) ** 2); m.rod(P(-w, 14.2 + y), P(w, 14.2 + y), 0.012, IRON, 4); } });
  wallOf(m, e, WALL, FOOT, () => [...holes, oval]);
  // pamětní deska bez textu v profilovaném rámu
  m.panel(f, [[-0.5, 11.5], [0.5, 11.5], [0.5, 12.75], [-0.5, 12.75]], 0.03, PLAQUE); m.trim(f, [[-0.5, 11.5], [0.5, 11.5], [0.5, 12.75], [-0.5, 12.75]], [[-0.02, 0], [-0.02, 0.06], [0.06, 0.08], [0.12, 0]], TRIM, true);
  // bosované nárožní lizény, kordon a pultová stříška
  for (const s of [-1, 1]) for (let i = 0; i < 26; i++) { const y = LOW + i * 0.5, x0 = s > 0 ? a - 1.15 : -a, x1 = s > 0 ? a : -a + 1.15; if (y < 16.3) block(m, f, x0, x1, y, y + 0.44, 0, 0.07, WALL); }
  m.trim(f, [[a, 16.45], [-a, 16.45]], [[0, 0], [0.02, 0.09], [0.1, 0.1], [0.1, 0]], TRIM); m.trim(f, [[a, 16.85], [-a, 16.85]], [[0, 0], [0.06, 0.12], [0.2, 0.3], [0.3, 0.36], [0.36, 0.36], [0.36, 0]], TRIM);
  { const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), q = a + 0.35; m.quad(P(-q, 17.18, 0.62), P(q, 17.18, 0.62), P(q, 17.62, -0.02), P(-q, 17.62, -0.02), TILES); m.quad(P(-q, 17.1, 0.62), P(q, 17.1, 0.62), P(q, 17.18, 0.62), P(-q, 17.18, 0.62), TILES); m.quad(P(-q, 17.1, 0), P(q, 17.1, 0), P(q, 17.1, 0.62), P(-q, 17.1, 0.62), METAL); m.rod(P(-q, 17.08, 0.68), P(q, 17.08, 0.68), 0.075, METAL, 7);
    m.fine(() => { const n = Math.round(2 * q / 0.23); for (let i = 0; i < n; i++) { const x = -q + (i + 0.5) * 2 * q / n; m.rod(P(x, 17.2, 0.65), P(x, 17.63, 0), 0.075, TILES, 6); } }); }
  // nástavec: dvě okna mezi lizénami, římsa a trojúhelný štít
  const B = 2, z = 0.22; extrude(m, f, both([[B, 17.4], [B, 21]]), arched(m, tr(f, 0, 0, z), [-0.75, 0.75], 18.45, 0.85, 1.75, true), -0.3, z, WALL);
  block(m, f, -B - 0.12, B + 0.12, 17.55, 18.05, 0, z + 0.12, TRIM); block(m, f, -B - 0.2, B + 0.2, 18.05, 18.2, 0, z + 0.2, TRIM);
  for (const x of [-1.78, 0, 1.78]) { const w = x ? 0.2 : 0.13; block(m, f, x - w, x + w, 18.2, 20.7, 0, z + 0.07, TRIM); block(m, f, x - w - 0.05, x + w + 0.05, 20.5, 20.7, 0, z + 0.12, TRIM); block(m, f, x - w - 0.04, x + w + 0.04, 18.2, 18.36, 0, z + 0.11, TRIM); }
  m.course([[-B, -0.3], [-B, z], [B, z], [B, -0.3]].map(([x, d]): P2 => { const v = V(x, 0, d).applyMatrix4(f); return [v.x, v.z]; }), [[0, 0], [0.05, 0.06], [0.08, 0.16], [0.22, 0.26], [0.28, 0.32], [0.28, 0.38], [0, 0.4]], 20.72, TRIM);
  extrude(m, f, both([[B + 0.1, 21.1], [0.01, 22.35]]), [], -0.3, z - 0.02, WALL); m.trim(f, [[B + 0.3, 21.1], [0, 22.46], [-B - 0.3, 21.1]], [[-0.2, z - 0.02], [-0.12, z + 0.08], [0, z + 0.22], [0.09, z + 0.24], [0.09, -0.35], [-0.05, -0.35]], TRIM);
  // desky Desatera na podstavci, písmo jen naznačené řádky
  block(m, f, -0.62, 0.62, 22.05, 22.62, -0.22, 0.2, TRIM); for (const s of [-1, 1]) { const o: P2[] = [[s * 0.28 - 0.25, 22.6], [s * 0.28 + 0.25, 22.6], [s * 0.28 + 0.25, 23.25]]; for (let i = 1; i <= 8; i++) o.push([s * 0.28 + 0.25 * Math.cos(i * Math.PI / 8), 23.25 + 0.2 * Math.sin(i * Math.PI / 8)]); extrude(m, f, o, [], -0.12, 0.1, GILT); m.fine(() => { for (let i = 0; i < 5; i++) block(m, f, s * 0.28 - 0.16, s * 0.28 + 0.16, 22.7 + i * 0.13, 22.745 + i * 0.13, 0.1, 0.115, DARK); }); }
  // šikmé krytí štítu a pilířky s kopulkou na nárožích
  const slope = [...top].sort((p, q) => p[0] - q[0]), peak = slope.reduce((p, q) => (q[1] > p[1] ? q : p)); for (const s of [-1, 1]) { const end = s > 0 ? slope[slope.length - 1] : slope[0], p: P2[] = s > 0 ? [end, peak] : [peak, end]; m.trim(f, p, [[-0.1, 0], [-0.08, 0.1], [0.12, 0.12], [0.12, -0.4], [-0.05, -0.4]], TRIM);
    const d = V(s * (a - 0.35), 0, -0.3).applyMatrix4(f), yaw = Math.atan2(e.n[0], e.n[1]); m.box(d.x, d.z, 0.72, 0.72, 17.3, 18.85, WALL, yaw); m.box(d.x, d.z, 0.9, 0.9, 18.85, 19, TRIM, yaw); m.box(d.x, d.z, 0.82, 0.82, 17.5, 17.7, TRIM, yaw); m.loft(d.x, d.z, [[0.36, 19], [0.35, 19.14], [0.27, 19.32], [0.13, 19.43], [0.01, 19.47]], 16, TRIM, 0, true); }
}

export function klaus(m: Mason): void {
  const hall = edges(KLAUS.hall), west = edges(KLAUS.west), porch = edges(KLAUS.porch), four = (e: Edge): number[] => Array.from({ length: 4 }, (_, i) => 0.8 + (e.len - 1.6) * (i + 0.5) / 4);
  roofOf(m, KLAUS.hall, TILES, -Infinity, 0.32, 10.35); roofOf(m, KLAUS.west, TILES); roofOf(m, KLAUS.porch, TILES);
  // severní stěna síně nad předsíní: vlys s triglyfy a terči
  { const e = hall[0], { f, at: u } = edgeFrame(e), n = 14; wallOf(m, e, WALL, 10); cornice(m, e); m.trim(f, [[e.len / 2, 15.62], [-e.len / 2, 15.62]], [[0, 0], [0.03, 0.08], [0.12, 0.1], [0.12, 0]], TRIM);
    for (let i = 0; i <= n; i++) { const x = u(e.len * i / n); if (i < n) { const c = u(e.len * (i + 0.5) / n); m.fine(() => { m.trim(f, ellipse(c, 16.28, 0.2, 0.2, 14), [[-0.05, 0], [-0.03, 0.07], [0.04, 0.07], [0.06, 0]], TRIM, true); m.ball(...V(c, 16.28, 0.01).applyMatrix4(f).toArray(), 0.09, TRIM, 8); }); } if (i && i < n) for (const d of [-0.12, 0, 0.12]) block(m, f, x + d - 0.045, x + d + 0.045, 15.8, 16.72, 0, 0.06, TRIM); } }
  // jižní strana ke hřbitovu
  { const e = hall[2], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => four(e).flatMap((v) => [...arched(m, f, [u(v)], 7.2, 1.5, 3.5), ...arched(m, f, [u(v)], 12.7, 1.5, 2.4)])); cornice(m, e); for (const v of [0.3, e.len - 0.3]) block(m, f, u(v) - 0.3, u(v) + 0.3, LOW, 16.6, 0, 0.1, TRIM); m.trim(f, [[e.len / 2, 11.75], [-e.len / 2, 11.75]], [[0, 0], [0.02, 0.05], [0.12, 0.06], [0.12, 0]], TRIM); }
  wallOf(m, hall[1], WALL, FOOT); gable(m, hall[3]);
  // západní křídlo
  { const e = west[3], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => [...[3.4, 5.9, 8.4].flatMap((v) => arched(m, f, [u(v)], 10.3, 0.95, 3.2)), ...arched(m, f, [u(12.2)], 9.6, 0.9, 2.2), pane(m, f, u(12.2), 6.3, 0.8, 1.2, TRIM, false), pane(m, f, u(12.2), 14.8, 0.8, 1.2, TRIM, false)]); cornice(m, e); }
  { const e = west[2], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => arched(m, f, [u(2.5)], 10.6, 1.9, 3.8)); }
  for (const i of [0, 1]) wallOf(m, west[i], WALL, FOOT);
  // předsíň k ulici: sdružená okna, vrata a kamenná okna
  { const e = porch[1], { f, at: u } = edgeFrame(e), x = (v: number) => u(e.len - v); wallOf(m, e, WALL, FOOT, () => [...[1.8, 19.9].flatMap((v) => arched(m, f, [x(v)], 8.7, 0.8, 2.0)), ...[6.2, 10.7, 15.2].flatMap((v) => arched(m, f, [x(v) - 0.5, x(v) + 0.5], 8.7, 0.7, 2.0)), ...[1.8, 6.3, 19.7].map((v) => gate(m, f, x(v), 4.35, 7.35, 1.65)), ...[11.2, 15.7].map((v) => pane(m, f, x(v), 5.5, 1.5, 1.75))]);
    cornice(m, e); for (const v of [1.8, 6.3, 19.7]) block(m, f, x(v) - 0.95, x(v) + 0.95, FOOT, 4.36, 0, 0.12, STONE);
    const p = V(x(0.25), 0, 0.13).applyMatrix4(f); pipe(m, p.x, p.z, LOW, 11.3, 0.07); const g = tr(f, x(13.45), 5.6); block(m, g, -0.22, 0.22, 0, 1.5, 0, 0.05, { ...METAL, color: '#4a3d2c' }); m.trim(g, [[-0.22, 0], [0.22, 0], [0.22, 1.5], [-0.22, 1.5]], [[-0.03, 0.05], [-0.02, 0.08], [0.03, 0.08], [0.03, 0]], { ...METAL, color: '#4a3d2c' }, true); }
  { const e = porch[2], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => arched(m, f, [u(2.6)], 8.5, 1.15, 2.4)); } wallOf(m, porch[0], WALL, FOOT); if (porch[3]) wallOf(m, porch[3], WALL, FOOT);
}
