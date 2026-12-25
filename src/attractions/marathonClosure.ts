// Které další vozovky zavřít k trati maratonu: druhý směr rozdělených ulic, příčné spojky mezi zavřenými vozovkami a krátká ústí ulic u trati.
import { EDGE, WAY } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';

/**
 * Ulice, které pořadatel zavírá jen v jednom směru („pouze směr …“, „ve směru …“); ostatní na trati jsou zavřené úplně.
 * Bubenské nábřeží je u tržnice zavřené v obou směrech, zbytek jen z centra; místo úseku tu platí mírnější varianta.
 * https://www.runczech.com/en/events/vodafone-prague-marathon-2026/traffic-info-vodafone-prague-marathon-2026 (24. 12. 2026)
 */
export const ONE_DIRECTION: ReadonlySet<string> = new Set([
  'nábřeží Kapitána Jaroše', 'Bubenské nábřeží', 'Libeňský most', 'Štorchova', 'Voctářova', 'Rohanské nábřeží',
]);
/** nejdál od osy trati vede druhý směr téže ulice (m; mezi nimi bývá tramvajový pás) */
const APART = 24;
/** nejdelší příčná spojka mezi dvěma zavřenými vozovkami (m) */
const LINK = 45;
/** kratší ústí vedlejší ulice se zavře také: auto by v něm stálo až u běžců (m) */
const MOUTH = 14;
/** trať vedená po stezce těsně podél vozovky (m od osy): závod běží po ní, zavře se i bez shody jména */
const ALONG = 7;
const STEP = 6, CELL = 24;

interface CoursePoint { x: number; z: number; h: number; km: number; edge: number }

/**
 * Hrany mimo trať, které se zavírají s ní, a kilometr trati, podle kterého se zavřou. Jedna hrana může mít víc průběhů.
 * Počítá se po malých krocích, celé najednou by to zastavilo snímek na desetiny sekundy.
 */
export function* closureSteps(graph: RoadGraph, course: readonly CoursePoint[]): Generator<void, { edge: number; km: number }[], void> {
  const { edges, ways } = graph.d, names = graph.d.names;
  const own = new Set(course.map((p) => p.edge)), cells = new Map<number, CoursePoint[]>();
  const cellKey = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;
  for (const p of course) {
    const key = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)), cell = cells.get(key);
    if (cell) cell.push(p); else cells.set(key, [p]);
  }
  yield;
  const drivable = (e: number) => !graph.d.tunnels?.has(e) && (ways.flags[edges.way[e]] & WAY.AI) !== 0 && (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0;
  const nameOf = (e: number) => names[ways.name[edges.way[e]]] ?? '';
  const out = new Map<number, Set<number>>(), at = { x: 0, z: 0, h: 0 };
  // druhý směr: stejné jméno, jednosměrná hrana souběžně s tratí
  const names2 = new Set([...own].map(nameOf).filter((n) => n && !ONE_DIRECTION.has(n)));
  const onPath = new Set([...own].filter((e) => !drivable(e)));
  yield;
  const seen = new Set<number>(), near: number[] = [];
  for (let i = 0; i < course.length; i++) {
    if (i % 32 === 0) yield;
    for (const e of graph.edgesNear(course[i].x, course[i].z, APART, undefined, near)) {
      if (seen.has(e)) continue;
      seen.add(e);
      const flags = edges.flags[e], name = nameOf(e);
      if (own.has(e) || !drivable(e)) continue;
      const other = names2.has(name) && ((flags & EDGE.CAR_F) === 0 || (flags & EDGE.CAR_B) === 0);
      const kms = new Set<number>();
      let n = 0, along = 0;
      for (let s = Math.min(STEP, edges.len[e]) / 2; s < edges.len[e]; s += STEP) {
        n++; graph.pointAt(e, s, at);
        const cx = Math.floor(at.x / CELL), cz = Math.floor(at.z / CELL);
        let hit = false;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cells.get(cellKey(cx + i, cz + j)) ?? []) {
          const d = Math.hypot(p.x - at.x, p.z - at.z);
          if (d > APART || Math.abs(Math.sin(p.h - at.h)) > 0.35 || !((other && nameOf(p.edge) === name) || (d < ALONG && onPath.has(p.edge)))) continue;
          hit = true; kms.add(Math.round(p.km * 10) / 10);
        }
        if (hit) along++;
      }
      if (n && along / n >= 0.6) out.set(e, kms);
      yield;
    }
  }
  // spojky: cesta po otevřených hranách do `LINK` m, která začíná i končí v uzlu zavřené vozovky
  const nodeKm = new Map<number, Set<number>>();
  // jen kilometry trati v okolí uzlu, ne z druhého konce dlouhé hrany
  for (const e of [...own, ...out.keys()]) for (const n of [edges.a[e], edges.b[e]]) {
    if (nodeKm.has(n)) continue;
    const x = graph.d.nodes.x[n], z = graph.d.nodes.z[n], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), kms = new Set<number>();
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of cells.get(cellKey(cx + i, cz + j)) ?? []) if (Math.hypot(p.x - x, p.z - z) < 40) kms.add(Math.round(p.km * 10) / 10);
    if (kms.size) nodeKm.set(n, kms);
    yield;
  }
  const links = new Map<number, Set<number>>();
  const walk = (node: number, start: number, path: number[], left: number): void => {
    for (let k = graph.adjStart[node]; k < graph.adjStart[node + 1]; k++) {
      const e = graph.adjEdge[k];
      if (own.has(e) || out.has(e) || path.includes(e) || !drivable(e) || edges.len[e] > left || ONE_DIRECTION.has(nameOf(e))) continue;
      const next = edges.a[e] === node ? edges.b[e] : edges.a[e], end = nodeKm.get(next);
      if (!end) { walk(next, start, [...path, e], left - edges.len[e]); continue; }
      if (next === start) continue;
      for (const q of [...path, e]) { let s = links.get(q); if (!s) links.set(q, s = new Set()); for (const km of [...nodeKm.get(start)!, ...end]) s.add(km); }
    }
  };
  for (const n of nodeKm.keys()) { walk(n, n, [], LINK); yield; }
  const ends = new Set(course.flatMap((p) => [edges.a[p.edge], edges.b[p.edge]]));
  yield;
  for (const n of ends) for (let k = graph.adjStart[n]; k < graph.adjStart[n + 1]; k++) {
    const e = graph.adjEdge[k];
    if (own.has(e) || out.has(e) || links.has(e) || !drivable(e) || edges.len[e] > MOUTH || ONE_DIRECTION.has(nameOf(e))) continue;
    links.set(e, new Set(nodeKm.get(n) ?? []));
  }
  for (const [e, kms] of links) out.set(e, kms);
  yield;
  // co po zavření ústí zbylo otevřené mezi dvěma zavřenými uzly (krátké spojky křižovatek)
  const touch = new Map<number, Set<number>>();
  for (const e of [...own, ...out.keys()]) for (const n of [edges.a[e], edges.b[e]]) {
    let t = touch.get(n);
    if (!t) touch.set(n, t = new Set());
    for (const km of nodeKm.get(n) ?? links.get(e) ?? []) t.add(km);
  }
  yield;
  for (const n of touch.keys()) for (let k = graph.adjStart[n]; k < graph.adjStart[n + 1]; k++) {
    const e = graph.adjEdge[k], end = touch.get(edges.a[e] === n ? edges.b[e] : edges.a[e]);
    if (!end || own.has(e) || out.has(e) || edges.a[e] === edges.b[e] || !drivable(e) || edges.len[e] > LINK || ONE_DIRECTION.has(nameOf(e))) continue;
    out.set(e, new Set([...touch.get(n)!, ...end]));
  }
  yield;
  return [...out].flatMap(([edge, kms]) => [...kms].map((km) => ({ edge, km })));
}

/** Totéž najednou (testy a skripty bez snímků). */
export function closureCompanions(graph: RoadGraph, course: readonly CoursePoint[]): { edge: number; km: number }[] {
  const steps = closureSteps(graph, course);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}
