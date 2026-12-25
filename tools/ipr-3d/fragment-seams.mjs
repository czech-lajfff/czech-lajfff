// Offline řez jednoduchou krytinou bez stupňů. Vstupem jsou horní
// trojúhelníky, nikoli výplně stěn. Nevytváří soubory ani vazby IPR3.
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { asPolygon, clipTriangle, multiArea } from './geometry.mjs';
import { partyWalls } from './party-walls.mjs';

// Jediný řez hotové krytiny včetně doplněného pásu. Znovu nekvantovat.
export function splitSurface(surface, z) {
  return [[-Infinity, -Infinity, Infinity, z], [-Infinity, z, Infinity, Infinity]]
    .map(rect => surface.flatMap(t => clipTriangle(t, rect)));
}

export function areas(surface, footprint) {
  const tiles = surface.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
  const union = tiles.length ? polygon.union(...tiles) : [];
  const area = multiArea(union);
  return {
    area,
    overlap: Math.max(0, tiles.reduce((sum, p) => sum + multiArea(p), 0) - area),
    missing: multiArea(polygon.difference(footprint, union)),
    outside: multiArea(polygon.difference(union, footprint)),
  };
}

function raycast(surface, origin, direction, frontOnly) {
  const ray = new Ray(origin, direction);
  let nearest = Infinity;
  for (const tri of surface) {
    const hit = ray.intersectTriangle(...tri.map(p => new Vector3(...p)), frontOnly, new Vector3());
    if (hit) nearest = Math.min(nearest, hit.distanceTo(origin));
  }
  return nearest;
}

// Každá deska má jen vlastní síť: cizí trojúhelník nesmí dodat chybějící profil.
export function inspectSurface(surface, datum = 0) {
  const plates = surface.map((t, id) => ({
    rec: { id, p: Float32Array.from(t.flatMap(([x, , z]) => [x, z])) },
    lod0: { position: Float32Array.from(t.flat()), index: [0, 1, 2] },
  }));
  const edges = partyWalls(plates, datum).filter(w => w.exact);
  const defects = [];
  for (const w of edges) {
    for (const { state, from, to, length } of w.lod0) {
      if (state === 'shoda') continue;
      const defect = { state, edge: [w.from, w.to], from, to, length };
      if (state === 'otevřený') {
        // V polovině otevřeného úseku napříč spárou, 2 mm na každou stranu.
        const [x, z] = from.xz.map((v, i) => (v + to.xz[i]) / 2);
        const y = [...from.y, ...to.y].reduce((a, b) => a + b) / 4 - datum;
        const n = new Vector3(w.towardB[0], 0, w.towardB[1]);
        const start = new Vector3(x, y, z).addScaledVector(n, -0.002);
        defect.clear = raycast(surface, start, n, false) > 0.004;
      }
      defects.push(defect);
    }
  }
  // Výška je mezi řezy lineární. Započteme i část pod rozlišovací mezí.
  const sections = edges.flatMap(w => w.lod0);
  const openArea = sections.some(s => s.state === 'neznámý') ? null :
    sections.reduce((sum, s) => sum + s.length * (s.from.open + s.to.open) / 2, 0);
  return { edges, defects, openArea };
}

// Pro oba díly smí být zvoleny různé LOD. Chybějící protějšek není
// úspěšný řez: vedle délky párových profilů měříme i nepokrytou plochu.
export function inspectSeam(north, south, footprint, z, datum = 0) {
  const surface = [...north, ...south];
  const { edges, defects, openArea } = inspectSurface(surface, datum);
  const boundary = edges.filter(w => w.pair[0].id < north.length && w.pair[1].id >= north.length &&
    w.from[1] === z && w.to[1] === z).flatMap(w => w.lod0).sort((a, b) => a.from.xz[0] - b.from.xz[0]);
  const top = Math.max(...surface.flat().map(p => p[1])) + 1;
  const rays = boundary.map(({ from, to }) => {
    const x = (from.xz[0] + to.xz[0]) / 2;
    return [north, south].map((half, i) => {
      const start = new Vector3(x, top, z + (i ? 0.002 : -0.002));
      const d = raycast(half, start, new Vector3(0, -1, 0), true);
      return Number.isFinite(d) ? datum + top - d : null;
    });
  });
  return { ...areas(surface, footprint), boundary, rays, defects, openArea };
}
