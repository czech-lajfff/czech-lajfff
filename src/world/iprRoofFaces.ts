import { triangulateBuildingShape } from './buildingTriangulation';
import { roofNormal } from './iprPanelCut';
import type { IprFace, RoofPoint } from '../data/ipr3d';

type Triangle = IprFace['points'];
/** Jedna rovná plocha krytiny se společnými vrcholy. `source` je trojúhelník, ze kterého plocha vznikla. */
export interface RoofFace { points: RoofPoint[]; tris: number[][]; source: Triangle; joined: boolean }

/** o kolik (m) smí vrchol sousedního trojúhelníku minout rovinu plochy svisle; stará i nová síť se vejdou do pásu ±5 mm, krytina se tak pohne nejvýš o 1 cm */
const PLANE = 0.005;
/** o kolik (m) smí vynechaný vrchol obvodu ležet mimo spojnici sousedů */
const LINE = 0.001;
/** strmější plochy (štíty kreslené jako krytina) se nespojují: v půdorysu nemají spolehlivý obrys */
const MIN_UP = 0.2;

/**
 * Domy, u kterých spojení neplatí: střecha se dělí mezi dva díly nebo dvě dlaždice a obě strany řezu musejí mít
 * shodné vrcholy (30475393 + 581974956, 28787686), nebo je její síť ověřená po trojúhelnících (30761523).
 */
export const EXACT_ROOFS: ReadonlySet<number> = new Set([30475393, 581974956, 28787686, 30761523]);

const key = (p: RoofPoint) => `${Math.round(p[0] * 200)},${Math.round(p[1] * 200)},${Math.round(p[2] * 200)}`;

/**
 * Model IPR má rovné plochy rozsekané na úlomky podle společných hran sousedů. Pro kreslení se úlomky téže roviny spojí
 * a rozdělí znovu jen podle vlastního obvodu: tvar střechy zůstane, ubydou trojúhelníky a zmizí vnitřní hrany, podél
 * kterých by podrobná krytina kreslila lem. `keep` = trojúhelník, který se má kreslit beze změny.
 */
export function joinRoofFaces(mesh: readonly Triangle[], keep?: (t: Triangle) => boolean): RoofFace[] {
  const single = (t: Triangle): RoofFace => ({ points: t, tris: [[0, 1, 2]], source: t, joined: false });
  const keys = mesh.map(t => t.map(key)), sizes = mesh.map(t => Math.hypot(...roofNormal(t)));
  const around = new Map<string, number[]>(), side = (a: string, b: string) => a < b ? `${a};${b}` : `${b};${a}`;
  const free = mesh.map((t, i) => sizes[i] > 1e-6 && roofNormal(t)[1] / sizes[i] > MIN_UP && !keep?.(t) && new Set(keys[i]).size === 3);
  for (let i = 0; i < mesh.length; i++) {
    if (!free[i]) continue;
    for (let k = 0; k < 3; k++) {
      const s = side(keys[i][k], keys[i][(k + 1) % 3]), list = around.get(s);
      if (list) list.push(i); else around.set(s, [i]);
    }
  }
  const out: RoofFace[] = [];
  for (let i = 0; i < mesh.length; i++) if (!free[i]) out.push(single(mesh[i]));
  const order = mesh.map((_, i) => i).filter(i => free[i]).sort((a, b) => sizes[b] - sizes[a] || a - b);
  for (const seed of order) {
    if (!free[seed]) continue;
    free[seed] = false;
    const [nx, ny, nz] = roofNormal(mesh[seed]).map(v => v / sizes[seed]), [ox, oy, oz] = mesh[seed][0], group = [seed];
    for (let g = 0; g < group.length; g++) for (let k = 0; k < 3; k++) {
      for (const j of around.get(side(keys[group[g]][k], keys[group[g]][(k + 1) % 3]))!) {
        if (!free[j] || !mesh[j].every(([x, y, z]) => Math.abs((x - ox) * nx + (y - oy) * ny + (z - oz) * nz) < PLANE * ny)) continue;
        free[j] = false;
        group.push(j);
      }
    }
    const face = group.length > 1 ? outline(group.map(i => mesh[i]), group.map(i => keys[i])) : null;
    if (face && face.tris.length <= group.length) out.push({ ...face, source: mesh[seed], joined: true });
    else for (const i of group) out.push(single(mesh[i]));
  }
  return out;
}

const plan = (a: RoofPoint, b: RoofPoint, c: RoofPoint) => ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) / 2;

/** nová síť plochy z jejího obvodu; `null`, když se obvod dotýká sám sebe nebo plocha nesouhlasí */
function outline(group: Triangle[], keys: string[][]): { points: RoofPoint[]; tris: number[][] } | null {
  const at = new Map<string, RoofPoint>(), sides = new Map<string, [string, string]>();
  let whole = 0;
  for (let i = 0; i < group.length; i++) {
    whole += plan(...group[i]);
    for (let k = 0; k < 3; k++) {
      const a = keys[i][k], b = keys[i][(k + 1) % 3];
      if (!at.has(a)) at.set(a, group[i][k]);
      if (sides.has(`${a};${b}`)) return null;
      if (!sides.delete(`${b};${a}`)) sides.set(`${a};${b}`, [a, b]);
    }
  }
  const next = new Map<string, string>();
  for (const [a, b] of sides.values()) {
    if (next.has(a)) return null;
    next.set(a, b);
  }
  const loops: RoofPoint[][] = [];
  while (next.size) {
    const loop: RoofPoint[] = [], start = next.keys().next().value as string;
    for (let a: string | undefined = start; a !== undefined && next.has(a);) {
      const b: string = next.get(a)!;
      loop.push(at.get(a)!);
      next.delete(a);
      a = b;
    }
    loops.push(straight(loop));
  }
  const size = (l: RoofPoint[]) => l.reduce((s, p, i) => s + plan(l[0], p, l[(i + 1) % l.length]), 0);
  loops.sort((a, b) => size(b) - size(a));
  if (loops.some((l, i) => l.length < 3 || size(l) > 0 !== (i === 0))) return null;
  const points = loops.flat();
  const tris = triangulateBuildingShape(loops[0].map(p => ({ x: p[0], y: p[2] })), loops.slice(1).map(l => l.map(p => ({ x: p[0], y: p[2] }))));
  let covered = 0;
  for (const t of tris) {
    const s = plan(points[t[0]], points[t[1]], points[t[2]]);
    if (s < 0) [t[1], t[2]] = [t[2], t[1]];
    covered += Math.abs(s);
  }
  return tris.length && Math.abs(covered - whole) < 0.01 + whole * 1e-4 ? { points, tris } : null;
}

/** obvod bez vrcholů, které leží na spojnici sousedů; každý vynechaný vrchol se měří ke konečné spojnici, odchylky se nesčítají */
function straight(loop: RoofPoint[]): RoofPoint[] {
  const out = loop.map(p => ({ p, gone: [] as RoofPoint[] })); // gone = vynechané vrcholy za bodem p
  const on = (q: RoofPoint, a: RoofPoint, b: RoofPoint): boolean => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = dx * dx + dy * dy + dz * dz;
    const t = len > 0 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy + (q[2] - a[2]) * dz) / len : -1;
    return t > 0 && t < 1 && Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy, q[2] - a[2] - t * dz) < LINE;
  };
  for (let i = 0; i < out.length && out.length > 3;) {
    const at = out[i], from = out[(i + out.length - 1) % out.length], to = out[(i + 1) % out.length], gone = [...from.gone, at.p, ...at.gone];
    if (gone.every(q => on(q, from.p, to.p))) { from.gone = gone; out.splice(i, 1); } else i++;
  }
  return out.map(o => o.p);
}
