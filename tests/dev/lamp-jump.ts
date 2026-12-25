// npx vite-node tests/dev/lamp-jump.ts [--ms=6] [--kazdy=2] [--pridel=2]
// Skok do nenačtené čtvrti bez prohlížeče: dlaždice do 850 m přicházejí od nejbližší po jedné za N snímků a lampy se
// rozmisťují v rozpočtu snímku. Vypíše, po kolika snímcích (60 Hz) stojí poslední lampa do 100 m od hráče, celkový čas CPU,
// nejdelší volání a zda je výsledné rozmístění stejné. Srovnává dřívější způsob (`pridel` ms jednou za 12 snímků,
// bez přednosti) s plynulým návratem (týž příděl, u hráče první) a se skokem (navíc každý snímek).
import { performance } from 'node:perf_hooks';
import { LampRush, rushBudget } from '../../src/city/lampRush';
import { cityRig } from '../lib/cityLamps';
import { toLocal } from '../../src/geo/proj';

const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const RUSH = arg('ms', 6), EVERY = arg('kazdy', 2), SHARE = arg('pridel', 2), T = 500;
const { tiles, make } = cityRig();
const places: [string, [number, number]][] = [
  ['Staroměstské náměstí', toLocal(50.0875, 14.4213)], ['Václavské náměstí', toLocal(50.0815, 14.4270)],
  ['Vinohrady', toLocal(50.0755, 14.4500)], ['Smíchov', toLocal(50.0710, 14.4030)], ['Dejvice', toLocal(50.1005, 14.3950)],
];
const at = (l: { x: number; z: number }, x: number, z: number) => Math.hypot(l.x - x, l.z - z) <= 100;
const id = (l: { x: number; z: number; style: number }) => `${l.x},${l.z},${l.style}`;

function run(x: number, z: number, mode: 'dřív' | 'návrat' | 'skok') {
  const lamps = make(), dist = ([key]: [string, unknown]) => { const [a, b] = key.split(',').map(Number); return Math.hypot(Math.max(a * T - x, 0, x - (a + 1) * T), Math.max(b * T - z, 0, z - (b + 1) * T)); };
  const wait = [...tiles].filter((t) => dist(t) <= 850).sort((a, b) => dist(a) - dist(b)), count = wait.length;
  const near = () => [...lamps['lampsById'].values()].filter((l) => at(l, x, z)).map(id).sort();
  const seen: string[][] = [];
  const jump = new LampRush();
  let cpu = 0, longest = 0;
  for (let f = 0; (wait.length || lamps.pending) && f < 5000; f++) {
    if (f % EVERY === 0 && wait.length) { const [key, t] = wait.shift()!; lamps.addChunk(key, t.roads, t.areas); }
    const t0 = performance.now();
    const rush = mode === 'skok' ? jump.update({ x, z }, f * 1000 / 60, lamps) : null;
    if (rush) lamps.pump(rushBudget(rush, RUSH, false), { x, z });
    else if (f % 12 === 0) lamps.pump(SHARE, mode === 'dřív' ? undefined : { x, z });
    const d = performance.now() - t0;
    cpu += d; longest = Math.max(longest, d);
    seen.push(near());
  }
  const last = seen[seen.length - 1], full = new Set(last), key = last.join(';');
  const share = (n: number) => seen.findIndex((s) => s.filter((l) => full.has(l)).length >= n * last.length);
  return { count, lamps: last.length, all: [...lamps['lampsById'].keys()].sort().join(';'), first: share(0.9), done: seen.findIndex((_, i) => seen.slice(i).every((s) => s.join(';') === key)), frames: seen.length, cpu, longest };
}
run(...places[0][1], 'skok'); // zahřátí
let failed = 0;
for (const [name, [x, z]] of places) {
  const runs = (['dřív', 'návrat', 'skok'] as const).map((mode) => run(x, z, mode)), s = (pick: (r: typeof runs[0]) => number) => runs.map((r) => (pick(r) / 60).toFixed(2)).join(' → ');
  const same = runs.every((r) => r.all === runs[0].all);
  if (!same) failed++;
  console.log(`${same ? '✓' : '✗ jiné rozmístění'} ${name}: ${runs[0].count} dlaždic, ${runs[0].lamps} lamp do 100 m; dřív → plynulý návrat → skok: 90 % lamp za ${s((r) => r.first)} s, poslední změna ${s((r) => r.done)} s, celé okolí ${s((r) => r.frames)} s, CPU ${runs.map((r) => r.cpu.toFixed(0)).join(' → ')} ms, nejdelší volání ${runs.map((r) => r.longest.toFixed(1)).join(' → ')} ms`);
}
process.exitCode = failed ? 1 : 0;
