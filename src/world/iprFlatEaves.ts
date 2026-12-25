import type { RoofPoint } from '../data/ipr3d';
import type { IprRoof } from './iprRoof';
import type { IprWallEdges } from './iprWallMesh';

type Face = IprRoof['near'][number];
const key = (p: RoofPoint) => p.map(Math.fround).join();
const up = ([a, b, c]: Face, f = (x: number) => x) =>
  (f(b[2]) - f(a[2])) * (f(c[0]) - f(a[0])) - (f(b[0]) - f(a[0])) * (f(c[2]) - f(a[2]));

// Stejná mez jako pro vykreslení líce v addIprRoof. Pod ní by se
// původní nebo nová část vějíře při zápisu přeskočila.
const valid = (t: Face) => up(t) >= 1e-6 && up(t, Math.fround) > 0;

function replaceFan(star: Face[], a: RoofPoint, m: RoofPoint, b: RoofPoint) {
  // Jeden materiál uvnitř jedné střechy. Na vodorovné ploše je normála
  // (0,1,0) a UV = (x, konst. − |z|). Přes zlom v nule nespojujeme.
  const k = key(m), links = new Map<string, string>();
  for (const t of star) {
    if (!valid(t) || t.some(p => p[1] !== m[1] || p[2] * m[2] <= 0)) return;
    const i = t.findIndex(p => key(p) === k);
    links.set(key(t[(i + 1) % 3]), key(t[(i + 2) % 3]));
  }

  // Protilehlé hrany musejí tvořit jedinou otevřenou cestu mezi
  // oběma konci. Odmítneme odbočku, cyklus i další list v témže bodě.
  const ka = key(a), kb = key(b);
  if (links.size !== star.length || links.has(ka) === links.has(kb)) return;
  let end = links.has(ka) ? ka : kb;
  const goal = end === ka ? kb : ka;
  while (links.has(end)) {
    const next = links.get(end)!;
    links.delete(end);
    end = next;
  }
  if (links.size || end !== goal) return;

  for (const pivot of [a, b]) {
    const rest = star.filter(t => !t.some(p => key(p) === key(pivot)));
    if (rest.length !== star.length - 1 || !rest.length) continue;
    const patch = rest.map(t => t.map(p => key(p) === k ? pivot : p) as Face);
    if (patch.every(valid)) return patch;
  }
}

/** Jen při kreslení v LOD0 a při společném řezu i v LOD1. Průsečíky uvnitř rovného horního okraje štítu
 * vynecháme současně z čela i krytiny. Vstupní síť osazení se nemění. */
export function flatEaves(roof: IprRoof, edges: IprWallEdges, overview = false): IprRoof {
  if (roof.wing || roof.internalEdge !== undefined) return roof;
  const fixed = new Set<string>();
  for (const t of roof.details) for (const p of t) fixed.add(key(p));
  for (const { a, b, lowA, lowB } of roof.risers) {
    fixed.add(key(a)); fixed.add(key(b));
    fixed.add(key([a[0], lowA, a[2]])); fixed.add(key([b[0], lowB, b[2]]));
  }

  const joins = roof.joins.slice(), near = new Set<Face>();
  const incident = new Map<string, Set<Face>>();
  function add(t: Face) {
    near.add(t);
    for (const p of t) {
      const k = key(p);
      if (!incident.has(k)) incident.set(k, new Set());
      incident.get(k)!.add(t);
    }
  }
  for (const t of roof.near) add(t);
  for (let i = 0; i + 1 < joins.length; i++) {
    const l = joins[i], r = joins[i + 1], a = l.a, m = l.b, b = r.b;
    // V přehledu není na okapu římsa ani členění fasády. V přesné
    // výšce okapu není žádná výplň, kterou by bylo třeba zachovat.
    const atEave = overview && m[1] === roof.eave;
    if ((!atEave && m[1] - roof.eave < .001) || l.nx !== r.nx || l.nz !== r.nz || l.exactFill !== r.exactFill ||
        a[1] !== m[1] || m[1] !== r.a[1] || b[1] !== m[1] || !edges.canJoin(l)) continue;
    const k = key(m);
    if (k !== key(r.a) || fixed.has(k)) continue;
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const along = dx * (m[0] - a[0]) + dz * (m[2] - a[2]);
    // Kolinearita před zápisem, jen chyba výpočtu průsečíku v double.
    const roundoff = 64 * Number.EPSILON * Math.max(1, Math.abs(a[0]), Math.abs(a[2])) * Math.hypot(dx, dz);
    if (along <= 0 || along >= dx * dx + dz * dz || Math.abs(up([a, m, b])) > roundoff) continue;

    const star = [...incident.get(k) ?? []];
    const patch = replaceFan(star, a, m, b);
    if (!patch) continue;
    for (const t of star) {
      near.delete(t);
      for (const p of t) incident.get(key(p))!.delete(t);
    }
    for (const t of patch) add(t);
    joins.splice(i, 2, { ...l, b });
    i--;
  }
  return { ...roof, near: [...near], joins };
}
