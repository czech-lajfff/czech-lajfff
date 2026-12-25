// Jen diagnostika již indexované geometrie. Nikdy nemění vstup ani výstup workeru.
import { Ray, Vector3 } from 'three';

export function triangles({ position, index }) {
  const result = [];
  for (let i = 0; i < index.length; i += 3) {
    const ids = [index[i], index[i+1], index[i+2]];
    const points = ids.map(j => new Vector3().fromArray(position, j*3));
    const [a,b,c] = points;
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    result.push({ face: i/3, ids, points, normal });
  }
  return result;
}

// Štít přes celou přesně sdílenou hranu, vrchol právě v zaokrouhleném
// středu jako v blockRidge. Záleží na pořadí indexů, ne normálách shaderu.
export function gableSection(mesh, { from, to, towardB, exact }) {
  if (!exact) return null;
  const midX = (from[0]+to[0])/2, midZ = (from[1]+to[1])/2;
  const mid = [Math.fround(midX), Math.fround(midZ)];
  const at = (p, [x,z]) => p.x === x && p.z === z;
  const faces = triangles(mesh);
  const candidates = faces.filter(({ points: p }) =>
    [from, to, mid].every(q => p.some(v => at(v,q))));
  if (candidates.length !== 1) return null;
  const gable = candidates[0], p = gable.points;
  const a = p.find(v => at(v,from)), b = p.find(v => at(v,to)), peak = p.find(v => at(v,mid));
  const outward = new Vector3(towardB[0], 0, towardB[1]);
  if (a.y !== b.y || !(peak.y > a.y) || !(gable.normal.dot(outward) > 0)) return null;

  // Každou hranu musí uzavírat právě jedna protisměrná hrana:
  // dole fasáda, nahoře dva horní líce. Vrcholy se ve švech duplikují.
  for (const [i,u] of p.entries()) {
    const v = p[(i+1)%3];
    const others = faces.filter(t => t !== gable && [u,v].every(q => t.points.some(w => w.equals(q))));
    if (others.length !== 1) return null;
    const { points, normal } = others[0];
    if (!points.some((w,j) => w.equals(v) && points[(j+1)%3].equals(u))) return null;
    if (u === peak || v === peak) {
      if (!(normal.y > 0)) return null;
    } else if (normal.y !== 0 || !(normal.dot(outward) > 0)) return null;
  }

  // Rekonstrukce před Float32 výhradně v kopii pro partyWalls.
  const position = Float64Array.from(mesh.position);
  for (let i = 0; i < position.length; i += 3) {
    if (position[i] === peak.x && position[i+1] === peak.y && position[i+2] === peak.z) {
      position[i] = midX;
      position[i+2] = midZ;
    }
  }
  const offset = (peak.x-midX)*outward.x + (peak.z-midZ)*outward.z;
  return { projected: { ...mesh, position }, gable, peak, offset, eave: a.y };
}

// Krátké kolmice přes stěnu. Na rub nebereme zásah, ani když by zakryl díru.
// Výšky i vzdálenosti v metrech hry (bez Bpv).
export function cast(faces, { from, to, towardB }, t, y, side = 1) {
  const d = new Vector3(towardB[0], 0, towardB[1]).multiplyScalar(side);
  const origin = new Vector3(from[0]+(to[0]-from[0])*t, y, from[1]+(to[1]-from[1])*t);
  const ray = new Ray(origin.clone().addScaledVector(d, .01), d.clone().negate());
  const hit = new Vector3(), hits = [];
  for (const { face, points } of faces) {
    if (ray.intersectTriangle(...points, true, hit) && hit.distanceTo(ray.origin) <= .02) {
      hits.push({ face, offset: hit.clone().sub(origin).dot(d) });
    }
  }
  return hits;
}
