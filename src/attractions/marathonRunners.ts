import { marathonPaceMinPerKm, marathonRunnerMinute } from './marathonLogic';
import { BODIES } from '../people/archetypes';
import { bodyOf, generatePerson, type DressWeather, type PersonLook } from '../people/generator';
import { PART } from '../people/rig';
import type { RoadGraph } from '../roads/RoadGraph';
import { carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT } from '../roads/surfaceLevels';

// Barvy závodního oblečení. Každý vzhled má jinou dvojici svršku a spodního dílu, takže se liší i jednoduché postavy,
// které vzor látky neukážou. Krátké tmavé kalhoty jsou v poli nejčastější, proto jsou odstíny spodního dílu tlumené.
const TOPS = [0x2f6fb0, 0xc8352e, 0xd2dc46, 0x1c1c1e, 0xe07a3a, 0x7a4a8c, 0xf2f2f0, 0x3a8a4a, 0xd0588a, 0x5a6470, 0x2aa198, 0x9cc3e6, 0x1f3566, 0xf0b63a];
const BOTTOMS = [0x1c1c1c, 0x26355c, 0x66666c, 0x2f6fb0, 0x7c2b32];
export const RUNNER_SHIRTS = TOPS.length;
export const RUNNER_LOOKS = TOPS.length * BOTTOMS.length;

// RunCzech stanoví pro individuální maraton 18 let. V roce 2026 doběhlo 2 302 žen a 6 754 mužů (25,4 % žen).
// https://www.runczech.com/cs/pro-bezce2/pro-zavodniky/pravidla-a-vseobecne-informace-1
// Poslední v obou kategoriích na https://www.runczech.com/cs/vysledky-zavodu/vodafone-maraton-praha-2026?current_page=604
// https://www.runczech.com/cs/detail-vysledku?result_id=1834769 a https://www.runczech.com/cs/detail-vysledku?result_id=1834808
export function marathonRunnerLooks(dress: DressWeather): PersonLook[] {
  return Array.from({ length: RUNNER_LOOKS }, (_, i) => {
    const female = i % 4 === 3;
    const seed = 203000 + i * 701;
    // Výběr těla nezávisí na počasí. Vzhled a oblečení vygenerujeme až pro vybraného dospělého.
    for (let j = 0; j < 32; j++) {
      const body = BODIES[bodyOf(seed + j)];
      if (body.kind === 'adult' && body.female === female) return runningKit(generatePerson(seed + j, dress, undefined, 'local', 'run'), i);
    }
    return runningKit(generatePerson(seed, dress, 'adult', 'local', 'run'), i);
  });
}

/** Barvy podle čísla vzhledu; kůže, vlasy, tělo a střih podle počasí zůstanou z generátoru. */
function runningKit(look: PersonLook, i: number): PersonLook {
  const top = TOPS[i % TOPS.length], bottom = BOTTOMS[Math.floor(i / TOPS.length)], old = look.palette, palette = old.slice();
  palette[PART.TOP] = top;
  // dlouhý rukáv i límec bundy mají barvu svršku, holá paže a noha zůstanou
  if (old[PART.SLEEVE] !== old[PART.SKIN]) palette[PART.SLEEVE] = top;
  if (old[PART.SPARE] === old[PART.TOP]) palette[PART.SPARE] = top;
  palette[PART.BOTTOM] = bottom;
  if (old[PART.SHIN] === old[PART.BOTTOM]) palette[PART.SHIN] = bottom;
  const wear = look.wear;
  // číslo se připíná na zapnutou bundu; kostkované tričko patří na ulici
  return { ...look, palette, wear: wear && { ...wear, topColor: top, closed: true, pattern: wear.pattern === 'check' ? 'plain' : wear.pattern, ...(wear.head === 'hood' && { headColor: top }) } };
}

/** Číslo podle pořadí. Startuje se po tisícovkách od nejrychlejších, uvnitř jsou čísla promíchaná, aby vedle sebe neběžela řada. */
export function startNumber(rank: number, field: number): number {
  const block = Math.floor(rank / 1000) * 1000, size = Math.min(1000, field - block);
  // 367 je prvočíslo a velikost nedělí, takže se žádné číslo neopakuje
  return block + ((rank - block) * 367) % size + 1;
}
/** Tentýž vzhled se startovním číslem. */
export function withStartNumber(look: PersonLook, bib: number): PersonLook {
  return look.wear ? { ...look, wear: { ...look.wear, bib } } : look;
}

// Pás v dlážděné nebo asfaltové ulici podle roadGeometry.ts. Worker s celou geometrií
// do simulace netaháme, shodu s TRAM_LIFT hlídá test. V křížení může být výš zebra.
const TRAM_HALF_WIDTH = 1.45, TRAM_SURFACE = 0.07;
export function runnerSurfaceLift(cls: string, bridge: boolean, railDistance = Infinity): number {
  if (bridge) return 0;
  if (cls === 'crossing') return CROSSING_LIFT;
  if (railDistance <= TRAM_HALF_WIDTH) return TRAM_SURFACE;
  if (cls === 'pedestrian') return PEDESTRIAN_LIFT;
  if (cls === 'footway' || cls === 'path' || cls === 'cycleway') return FOOTWAY_LIFT;
  return carriageLift(cls);
}

/** V zatáčce neleží spojnice vzorků vždy na ose. Nech po straně prostor na došlap. */
export function keepRunnerOnRoad(graph: RoadGraph, p: { x: number; z: number; edge: number }): void {
  const half = graph.d.ways.w[graph.wayOf(p.edge)] / 2;
  const limit = Math.max(0, half - 0.55);
  let nearest = Infinity, x = p.x, z = p.z;
  graph.forEachSeg(p.edge, (ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
    const t = length2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / length2)) : 0;
    const sx = ax + t * dx, sz = az + t * dz;
    const d = (p.x - sx) ** 2 + (p.z - sz) ** 2;
    if (d < nearest) { nearest = d; x = sx; z = sz; }
  });
  if (nearest <= limit * limit) return;
  const scale = limit / Math.sqrt(nearest);
  p.x = x + (p.x - x) * scale;
  p.z = z + (p.z - z) * scale;
}

/** Vzorky kilometru tam i zpět odkazují na stejnou hranu, ale vzdálenost na ní klesá místo růstu. */
export function returnEdges(samples: readonly number[][]): Set<number> {
  const signs = new Map<number, number>();
  const both = new Set<number>();
  const transitions = new Map<number, Set<number>>();
  const single = new Set<number>();
  const reversed = new Set<number>();
  for (let i = 1; i < samples.length; i++) {
    const [edge, s] = samples[i], [previous, t] = samples[i - 1];
    // I hrana s jediným vzorkem může být obousměrná. Při opačném průchodu
    // se obrátí také pořadí sousedních hran.
    if (edge !== previous) {
      if (edge !== samples[i + 1]?.[0]) single.add(edge);
      if (i === 1) single.add(previous);
      if (transitions.get(edge)?.has(previous)) { reversed.add(edge); reversed.add(previous); }
      if (!transitions.has(previous)) transitions.set(previous, new Set());
      transitions.get(previous)!.add(edge);
      continue;
    }
    if (s === t) continue;
    const sign = Math.sign(s - t);
    if (signs.get(edge) === -sign) both.add(edge);
    signs.set(edge, sign);
  }
  for (const edge of reversed) if (single.has(edge)) both.add(edge);
  return both;
}

/** Kolmice (cos h, −sin h) směřuje vlevo. Na vratném úseku se oba směry drží vpravo. */
export function runnerOffset(rank: number, width: number, twoWay: boolean): number {
  const limit = Math.max(0, Math.min(2.2, width / 2 - 0.55));
  const fraction = (Math.imul(rank ^ (rank >>> 4), 0x85ebca6b) >>> 0) / 0x100000000;
  if (!twoWay) return (2 * fraction - 1) * limit;
  const inner = Math.min(0.85, limit);
  return -inner - fraction * (limit - inner);
}

/** Dlouhá osa zábrany i patka jsou podél trati. U brány je sloup 6 m od středu. */
export function marathonBarrierOffset(width: number, start: boolean): number {
  return Math.min(7.5, Math.max(start ? 7.5 : 3.6, width * 0.5 + 0.8));
}

/** Pevná pořadí reprezentantů startovní vlny. Podle tempa vychází podélný odstup
 * přibližně 1,45 m u brány. Různé tempo jej přirozeně zvětší na 1,64 m po
 * 300 m a 3,36 m na třetím kilometru. Zaokrouhlujeme až celé pořadí,
 * jinak se u čela ztrácí jeden běžec z osmi. */
export function waveRanks(count: number): number[] {
  const ranks: number[] = [];
  const span = (marathonRunnerMinute(0, 1) - marathonRunnerMinute(0, 0)) * 1000;
  for (let rank = 0; Math.round(rank) < count;) {
    ranks.push(Math.round(rank));
    const pace = marathonPaceMinPerKm(0, rank / (count - 1));
    rank += Math.max(1, 1.45 * pace * (count - 1) / span);
  }
  return ranks;
}

/** S rostoucím rozpětím časů na trati doplníme mezi každé dvě čísla další.
 * Výběr závisí na stanovišti, ne na hodinách. Původní čísla zůstanou v poli. */
export function waveWindow(ranks: readonly number[], count: number, center: number, km: number): number[] {
  let lo = 0, hi = ranks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ranks[mid] < center * (count - 1)) lo = mid + 1; else hi = mid;
  }
  const span = (k: number) => marathonRunnerMinute(k, 1) - marathonRunnerMinute(k, 0);
  // Do roztaženého pole doplňujeme další čísla až při rozestupech nad 5,7 m.
  const parts = 2 ** Math.max(0, Math.round(Math.log2(1.45 * span(km) / (4 * span(0)))));
  const radius = Math.ceil(160 * span(0) / (1.45 * span(km))) + 2;
  const result: number[] = [];
  for (let i = Math.max(0, lo - radius); i < Math.min(ranks.length, lo + radius); i++) {
    const a = ranks[i], n = (ranks[i + 1] ?? count) - a;
    for (let j = 0; j < Math.min(n, parts); j++) result.push(a + Math.round(j * n / Math.min(n, parts)));
  }
  return result;
}
