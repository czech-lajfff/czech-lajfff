import { expect, it } from 'vitest';
import { closureCompanions, ONE_DIRECTION } from '../../src/attractions/marathonClosure';
import { EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { closureExit } from '../../src/roads/closureExit';
import { scene } from './support/marathonScene';

const { m, graph } = await scene(), { edges, ways, names } = graph.d;
const course = m['track']!.points, own = new Set(course.map((p) => p.edge));
const extra = closureCompanions(graph, course), closed = new Set([...own, ...extra.map((q) => q.edge)]);
const nameOf = (e: number) => names[ways.name[edges.way[e]]] ?? '';
const drivable = (e: number) => (ways.flags[edges.way[e]] & WAY.AI) !== 0 && (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0;

it('v Podolí zavře protější vozovku i příčnou ulici mezi pásy', () => {
  for (const e of [126273, 126251]) { expect(nameOf(e)).toBe('Podolské nábřeží'); expect(closed.has(e), `${e}`).toBe(true); }
  // auto v téhle křižovatce odstavovalo běžce 14 m od kamery
  for (const e of [126354, 126355]) expect(closed.has(e), `${e}`).toBe(true);
  expect(extra.filter((q) => q.edge === 126273).every((q) => q.km > 19 && q.km < 26)).toBe(true);
});

it('kde pořadatel zavírá jen jeden směr, druhý zůstane otevřený', () => {
  // výjimka: závod vede po stezce těsně vedle vozovky, zavřená je tedy právě ta jeho
  const beside = (e: number) => { const p = graph.pointAt(e, edges.len[e] / 2); return Math.min(...course.map((q) => Math.hypot(q.x - p.x, q.z - p.z))) < 7; };
  for (const { edge } of extra) expect(ONE_DIRECTION.has(nameOf(edge)) && !beside(edge), `${nameOf(edge)} ${edge}`).toBe(false);
});

it('po celé trase nevede otevřená spojka mezi dvěma zavřenými vozovkami', () => {
  const nodes = new Set([...closed].flatMap((e) => [edges.a[e], edges.b[e]])), open: string[] = [];
  for (let e = 0; e < graph.edgeCount; e++) if (!closed.has(e) && drivable(e) && !ONE_DIRECTION.has(nameOf(e)) && edges.len[e] <= 40 && edges.a[e] !== edges.b[e] && nodes.has(edges.a[e]) && nodes.has(edges.b[e])) open.push(`${nameOf(e)} ${e} ${edges.len[e].toFixed(0)} m`);
  expect(open).toEqual([]);
});

it('hrana se zavírá podle kilometru trati u ní, ne po celý závod', () => {
  for (const { edge, km } of extra) {
    const near = course.filter((q) => Math.abs(q.km - km) < 0.11);
    let d = Infinity;
    for (let s = 0; s <= edges.len[edge]; s += 5) { const p = graph.pointAt(edge, s); for (const q of near) d = Math.min(d, Math.hypot(q.x - p.x, q.z - p.z)); }
    expect(d, `${nameOf(edge)} ${edge} km ${km}`).toBeLessThan(60);
  }
});

it('nezavře nic daleko od trati', () => {
  let far = 0, length = 0;
  for (const e of new Set(extra.map((q) => q.edge))) {
    length += edges.len[e];
    const p = graph.pointAt(e, edges.len[e] / 2);
    far = Math.max(far, Math.min(...course.map((q) => Math.hypot(q.x - p.x, q.z - p.z))));
  }
  expect(far).toBeLessThan(45);
  expect(length).toBeLessThan(14_000);
});

it('kde trať vede po stezce těsně u vozovky, zavře se i vozovka', () => {
  expect(nameOf(57562)).toBe('nábřeží Edvarda Beneše');
  expect(own.has(57562)).toBe(false);
  expect(closed.has(57562)).toBe(true);
});

it('vůz zastižený uzavírkou najde z ulice cestu ven', () => {
  const usable = (e: number, leaving: boolean) => drivable(e) && (leaving || !closed.has(e));
  let trapped = 0, all = 0;
  for (const e of closed) if (drivable(e)) for (const f of [true, false]) if (edges.flags[e] & (f ? EDGE.CAR_F : EDGE.CAR_B)) {
    all++;
    const d = closureExit(graph, e, f, usable);
    if (d === Infinity) trapped++; else expect(d).toBeGreaterThanOrEqual(edges.len[e]);
  }
  expect(trapped / all, `${trapped} z ${all}`).toBeLessThan(0.02);
});

it('uzavírka se počítá po částech a do té doby platí na samotné trati', () => {
  m['buildClosureMap']();
  expect(m['edgePassages']).toHaveLength(course.length);
  let frames = 0;
  for (; m['companionSteps'] && frames < 5000; frames++) m['growClosureMap']();
  expect(frames).toBeGreaterThan(3);
  expect(m['edgePassages']!.slice(course.length)).toEqual(extra);
  // obnoví rozvrh hned, ne až s další minutou
  expect(m['scheduleKey']).toBe('');
});
