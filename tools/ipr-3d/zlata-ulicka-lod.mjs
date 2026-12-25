// Jen pokus nad kopií dekódovaného světa. Obrysy © přispěvatelé OpenStreetMap (ODbL).
import { Ray, Vector3 } from 'three';
import { coverage } from './roof-overlap.mjs';
import { asPolygon, cross } from './geometry.mjs';
import { inspectSurface } from './fragment-seams.mjs';
import { partyWalls } from './party-walls.mjs';

export const targets = [1568419085, 1568419086, 1568419089, 1568419081, 26426910];
// Přímí sousedé v obou řadách a protějšky přes z = −500. Žádné další šíření po řadě.
export const keep = [...targets, 26426920, 26426919, 26426918, 26426917, 1568419087,
  1568419088, 26426921, 1568419078, 1568419079];

export function retain(lod, tiles, hidden, ids = keep) {
  const pending = new Set(ids);
  if (pending.size !== ids.length) throw new Error('Opakovaný požadavek.');
  const result = lod.tiles.map(t => {
    const source = tiles.find(s => s.tx === t.tx && s.tz === t.tz);
    if (!source) return t;
    const added = source.buildings.filter(b => ids.includes(b.id));
    for (const b of added) {
      if (!pending.delete(b.id) || t.buildings.some(r => r.id === b.id) || hidden(b) || b.minH || b.holes?.length) {
        throw new Error('Nevhodný obrys ' + b.id);
      }
    }
    // Nezjednodušovat: udržet i mezilehlé body na hraně souseda.
    return { ...t, buildings: [...t.buildings, ...added] };
  });
  if (pending.size) throw new Error('Chybí obrys ' + [...pending]);
  return { tiles: result };
}

const footprint = p => asPolygon(Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]));

// Hotové indexy a pozice Float32, bez příslušenství fasády.
function triangles(mesh) {
  const out = [];
  if (!mesh) return out;
  const { position, index } = mesh;
  for (let i = 0; i < index.length; i += 3) {
    const tri = [0, 1, 2].map(j => {
      const k = index[i + j] * 3;
      return [position[k], position[k + 1], position[k + 2]];
    });
    out.push(tri);
  }
  return out;
}

const upper = t => cross(t)[1] > 0;

export function inspect(mesh, rec) {
  const all = triangles(mesh), tris = all.filter(upper);
  const { union, gap, overlap, outside } = coverage(tris, footprint(rec.p));
  const { edges, defects, openArea } = inspectSurface(tris);
  // inspectSurface řeže jen krytinu. U stupně může být ještě svislá výplň.
  const openings = defects.filter(d => d.state === 'otevřený').map(({ from, to }) => {
    const [x, z] = from.xz.map((v, i) => (v + to.xz[i]) / 2);
    const y = [...from.y, ...to.y].reduce((a, b) => a + b) / 4;
    const dx = to.xz[0] - from.xz[0], dz = to.xz[1] - from.xz[1];
    const n = new Vector3(dz, 0, -dx).normalize();
    const ray = new Ray(new Vector3(x, y, z).addScaledVector(n, -0.002), n);
    const blocked = all.some(t => {
      const hit = ray.intersectTriangle(...t.map(p => new Vector3(...p)), false, new Vector3());
      return hit && hit.distanceTo(ray.origin) <= 0.004;
    });
    return { x, y, z, height: Math.max(from.open, to.open), blocked };
  });
  return {
    triangles: (mesh?.index.length ?? 0) / 3, roof: tris.length,
    area: union, missing: gap, overlap, outside,
    edges: edges.length, unknown: defects.filter(d => d.state === 'neznámý').length, openings, openArea,
  };
}

// Řez průmětem uprostřed blízkých hran. Průsečíky s hranami
// trojúhelníků počítáme na kolmici od A k B. Kladné číslo = mezera.
function gapAtMiddle({ from, to, towardB: [nx, nz] }, left, right) {
  const x = (from[0] + to[0]) / 2, z = (from[1] + to[1]) / 2;
  const hits = tris => tris.flatMap(t => t.flatMap(([a, , b], i) => {
    const [c, , d] = t[(i + 1) % 3];
    const s = (a - x) * nz - (b - z) * nx, u = (c - x) * nz - (d - z) * nx;
    if ((s > 0) === (u > 0)) return [];
    const f = s / (s - u);
    return [(a - x + f * (c - a)) * nx + (b - z + f * (d - b)) * nz];
  }));
  const gap = Math.min(...hits(right)) - Math.max(...hits(left));
  return Number.isFinite(gap) ? gap : null;
}

// 01 znamená LOD0 první budovy a LOD1 druhé. U dvojic uvnitř jedné
// dlaždice jde u smíšených řezů o zátěžovou zkoušku, ne o stav workeru.
export function contacts(rows) {
  const result = [];
  const projections = new Map();
  for (const { lod0, lod1 } of rows) for (const mesh of [lod0, lod1]) {
    if (!mesh) continue;
    const tris = triangles(mesh).filter(upper);
    projections.set(mesh, { tris, shape: coverage(tris).shape });
  }
  for (const [j, b] of rows.entries()) for (const a of rows.slice(0, j)) {
    const id = [a.rec.id, b.rec.id];
    if (!id.some(n => keep.includes(n))) continue;
    const cuts = (left, right) => partyWalls([{ rec: a.rec, lod0: left }, { rec: b.rec, lod0: right }]);
    const walls = cuts(a.lod0, b.lod0);
    const modes = {};
    for (const mode of ['00', '01', '10', '11']) {
      const left = a['lod' + mode[0]], right = b['lod' + mode[1]];
      if (!left || !right) { modes[mode] = null; continue; }
      const parts = (mode === '00' ? walls : cuts(left, right)).filter(w => w.exact).flatMap(w => w.lod0);
      const points = parts.flatMap(p => [p.from, p.to]);
      const l = projections.get(left), r = projections.get(right);
      // Sjednocení vlevo bez části mimo pravou krytinu. Překryvy uvnitř
      // každé střechy se tím podruhé nepřičtou.
      const { union, outside } = coverage(l.tris, r.shape);
      const overlap = Math.max(0, union - outside);
      const gaps = walls.filter(w => !w.exact).map(w => gapAtMiddle(w, l.tris, r.tris));
      const known = points.filter(p => p.step !== undefined);
      modes[mode] = {
        overlap, gaps, states: [...new Set(parts.map(p => p.state))],
        openLength: parts.filter(p => p.state === 'otevřený').reduce((s, p) => s + p.length, 0),
        unknown: parts.filter(p => p.state === 'neznámý').reduce((s, p) => s + p.length, 0),
        step: known.length ? Math.max(...known.map(p => p.step)) : null,
        open: known.length ? Math.max(...known.map(p => p.open)) : null,
      };
    }
    if (walls.length || Object.values(modes).some(m => m?.overlap > 1e-8)) {
      result.push({ id, crossTile: a.tile !== b.tile,
        walls: walls.map(({ exact, length, offset }) => ({ exact, length, offset })), modes });
    }
  }
  return result;
}
