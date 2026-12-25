// Uzavírka maratonské trati pro chodce: pásy po úsecích a mezera mezi běžci na vyznačeném přechodu (bez three.js).
import { EDGE } from '../data/roadCodec.mjs';
import type { ClosedStrip } from '../city/closures';
import type { RoadGraph } from '../roads/RoadGraph';
import { MARATHON_OFFICIAL_KM, marathonPaceMinPerKm, marathonRoadClosedAtMinute, marathonRunnerMinute, marathonRunnerPercentileAt } from './marathonLogic';

export interface CoursePoint { x: number; z: number; edge: number; s: number; km: number }
export interface CourseBlock { id: string; from: number; to: number; strips: ClosedStrip[]; start: number[] }

/** délka úseku, který se zavírá a otevírá najednou (m) */
const BLOCK = 300;
/** nejužší a nejširší polovina trati */
const HALF: readonly [number, number] = [2.4, 9];

/** kolik metrů před čárou se řadí a rozbíhají startovní vlny (Marathon.ts) */
const BEFORE_START = 45;

/** Polovina šířky pásu, který se zavírá. */
export const courseHalf = (width: number): number => Math.max(HALF[0], Math.min(HALF[1], width / 2 + 0.4));

/** Rozdělí trať na úseky i s řazením před startem; šířka je celá vozovka nebo pěší ulice, u úzkých aspoň místo pro běžce. */
export function courseBlocks(points: readonly CoursePoint[], graph: RoadGraph): CourseBlock[] {
  const out: CourseBlock[] = [], d = graph.d;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], k = Math.floor(a.s / BLOCK);
    let block = out[out.length - 1];
    if (!block || block.id !== `maraton:${k}`) out.push(block = { id: `maraton:${k}`, from: a.km, to: b.km, strips: [], start: [] });
    const r = courseHalf(d.ways.w[d.edges.way[a.edge]] || 6);
    block.to = b.km;
    if (!i) {
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, x = a.x - ((b.x - a.x) / l) * BEFORE_START, z = a.z - ((b.z - a.z) / l) * BEFORE_START;
      block.start.push(-BEFORE_START);
      block.strips.push({ ax: x, az: z, bx: a.x, bz: a.z, r, bridge: false });
    }
    block.start.push(a.s);
    block.strips.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r, bridge: (d.edges.flags[a.edge] & EDGE.BRIDGE) !== 0 });
  }
  return out;
}

/** Úsek je zavřený od první uzavírky na svém začátku do poslední na svém konci. */
export const blockClosed = (block: CourseBlock, minute: number): boolean =>
  marathonRoadClosedAtMinute(minute, block.from) || marathonRoadClosedAtMinute(minute, block.to);

/** Staničení místa, kde přechod protíná úsek trati (nejbližší bod osy ke středu přechodu). */
export function crossingChainage(block: CourseBlock, x: number, z: number): number {
  let best = 0, bd = Infinity;
  block.strips.forEach((t, i) => {
    const ex = t.bx - t.ax, ez = t.bz - t.az, l = Math.hypot(ex, ez) || 1, u = Math.max(0, Math.min(1, ((x - t.ax) * ex + (z - t.az) * ez) / (l * l)));
    const dist = Math.hypot(t.ax + ex * u - x, t.az + ez * u - z);
    if (dist < bd) { bd = dist; best = block.start[i] + l * u; }
  });
  return best;
}

/**
 * Doběhne na místo `s` za `seconds` někdo z běžců? `runners` jsou staničení vykreslených běžců a `view` kolik
 * metrů od přechodu jsou ještě vidět všichni; když je to blíž, než odkud se stihne doběhnout, mezera se nepozná a nepřechází se.
 */
export function courseClear(s: number, length: number, minute: number, seconds: number, runners: readonly number[], view: number): boolean {
  // řazení před čárou: kdo ještě nevyběhl, má staničení 0, ať stojí kdekoli
  if (s < 0) return minute > marathonRunnerMinute(0, 1) + 0.05 || (view > 0 && !runners.some((r) => r <= 0));
  const km = (s / length) * MARATHON_OFFICIAL_KM;
  if (minute + (seconds + 5) / 60 < marathonRunnerMinute(km, 0) || minute > marathonRunnerMinute(km, 1) + 0.05) return true;
  const reach = (1000 / 60 / marathonPaceMinPerKm(km, marathonRunnerPercentileAt(km, minute) ?? 0)) * (seconds + 1);
  if (reach > view) return false;
  return !runners.some((r) => r > s - reach && r < s + 2);
}
