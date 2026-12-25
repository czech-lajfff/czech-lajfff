// Samostatný život bez prohlížeče (#259): npx vite-node tests/dev/auto-sim.ts [--days=7] [--nature=worker] [--print]
// Skutečný silniční graf, MHD a podniky; kontroluje shodu děleného běhu, peníze, spánek a rychlost výpočtu.
import { readFileSync } from 'node:fs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { autoFacts, readFoodPlaces } from '../../src/auto/autoWorld';
import { DEFAULT_PREFS, NATURES, newAutoDay, RESERVE_CENTS, runAuto, type AutoEntry, type Nature } from '../../src/auto/autoDay';
import { pragueInstant } from '../../src/auto/autoClock';
import { calendarDay } from '../../src/activities/lodgingLogic';
import { readAlcohol } from '../../src/player/alcohol';

const opt = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const days = Number(opt('days', '7')), only = opt('nature', ''), print = process.argv.includes('--print');
const world = { graph: new RoadGraph(readRoads('public/data/roads.bin')), transit: json('public/data/transit.json'), food: readFoodPlaces(json('public/data/food-places.json')) };
const start = pragueInstant(calendarDay(2027, 4, 12), 20 * 3600);
const flat = { x: 2348.1, z: 721.5 };
const time = (ms: number) => new Date(ms).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', weekday: 'short', hour: '2-digit', minute: '2-digit' });
let bad = 0;
const check = (ok: boolean, text: string) => { if (!ok) { bad++; console.log('CHYBA', text); } };

for (const nature of NATURES.filter((n) => !only || n === only)) {
  const job = nature === 'worker' ? { kind: 'inspector' as const, since: start - 1, place: { x: 1056, z: 479 } } : null;
  const facts = () => autoFacts(world, { employment: job, alcohol: readAlcohol(), flat });
  const prefs = { ...DEFAULT_PREFS, nature: nature as Nature };
  const begin = () => ({ checkpoint: { atMs: start, energy: { level: 40, at: start, rest: 'awake' as const }, fitnessPoints: 0, moneyCents: 500_000,
    spentCents: 0, seed: 11, decision: 0, usedOpportunityIds: [], active: null }, day: newAutoDay({ x: 0, z: 0 }) });
  const until = start + days * 86_400_000, t0 = performance.now();
  const whole = runAuto(begin(), until, facts(), prefs), ms = performance.now() - t0;
  const f = facts();
  let part = runAuto(begin(), start + 1, f, prefs), entries = [...part.entries];
  for (let at = start + 47 * 60_000; part.checkpoint.atMs < until; at += 47 * 60_000) { part = runAuto(part, Math.min(at, until), f, prefs); entries.push(...part.entries); }
  const joined: AutoEntry[] = [];
  for (const e of entries) {
    const last = joined[joined.length - 1];
    if (last && last.what === e.what && last.place === e.place && last.toMs === e.fromMs && (!last.complete || e.what === 'rest')) { last.toMs = e.toMs; last.complete = e.complete; last.moneyCents = (last.moneyCents ?? 0) + (e.moneyCents ?? 0); }
    else joined.push({ ...e });
  }
  const key = (l: AutoEntry[]) => l.map((e) => [e.what, e.place, e.fromMs, e.toMs, e.moneyCents ?? 0].join()).join('\n');
  check(key(whole.entries) === key(joined), `${nature}: dělený běh se liší`);
  check(whole.checkpoint.moneyCents === part.checkpoint.moneyCents, `${nature}: jiné peníze`);
  check(!whole.limited && whole.checkpoint.moneyCents >= RESERVE_CENTS, `${nature}: limit nebo rezerva`);
  check(ms < 2000 * days / 7, `${nature}: výpočet ${ms.toFixed(0)} ms`);
  const sum = (w: string) => whole.entries.filter((e) => e.what === w).reduce((n, e) => n + e.toMs - e.fromMs, 0) / 3_600_000 / days;
  const count = (w: string) => whole.entries.filter((e) => e.what === w).length;
  console.log(`${nature}: ${ms.toFixed(0)} ms, bloků ${whole.entries.length}, spánek ${sum('sleep').toFixed(1)} h/den, práce ${sum('work').toFixed(1)}, jídel ${count('meal')}, výletů ${count('visit')}, ` +
    `cest ${count('trip')}, jízd ${whole.entries.reduce((n, e) => n + (e.lines?.length ?? 0), 0)}, ušlo ${(whole.entries.reduce((n, e) => n + (e.meters ?? 0), 0) / 1000).toFixed(1)} km, ` +
    `peníze ${whole.checkpoint.moneyCents / 100}, energie ${whole.checkpoint.energy.level.toFixed(0)}`);
  if (print) for (const e of whole.entries) console.log(`  ${time(e.fromMs)}–${time(e.toMs).slice(-5)} ${e.what} ${e.place} ${e.lines?.join('+') ?? ''} ${e.stops?.join(' → ') ?? ''} ${e.meters ?? ''} ${e.dish ?? ''} ${e.moneyCents ? e.moneyCents / 100 + ' Kč' : ''}`);
}
process.exitCode = bad ? 1 : 0;
