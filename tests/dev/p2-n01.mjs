// P2-01 (N01): pevné denní pohledy, dálka, přechod LOD a hranice dlaždice 1/3.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cases = new Map([
  ['1,3', {
    views: [
      ['ulice', [780, null, 1650], [800, 24, 1680]],
      ['strechy', [790, 88, 1680], [800, 20, 1760]],
      ['dalky', [1350, 90, 1750], [800, 24, 1760]],
      ['hranice', [985, 52, 1750], [1015, 20, 1750]],
    ], routes: [], entrances: undefined,
  }],
]);
const tileArg = process.argv.find(a => a.startsWith('--tile='))?.slice(7) ?? '1,3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? `test-results/p2-n01/${tileArg.replace(',', '_')}`;
const mode = process.argv.find(a => a.startsWith('--mode='))?.slice(7) ?? 'davka';
const baseline = process.argv.find(a => a.startsWith('--srovnat='))?.slice(10);
await checkIprBuildingBatch({
  label: 'p2-n01',
  // Izolovat výsledky jednotlivých dlaždic, aby se daly porovnat vůči téže základní scéně.
  tile,
  out,
  previous: [],
  ...test,
});
if (mode === 'davka' && baseline) {
  const now = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const before = JSON.parse(readFileSync(baseline, 'utf8'));
  for (const [view, value] of Object.entries(now.counts)) {
    const deltaCalls = value.calls - before.counts[view].calls;
    const deltaTris = value.tris - before.counts[view].tris;
    const deltaTileCalls = value.tileCalls - before.counts[view].tileCalls;
    assert.equal(deltaTileCalls, 0, `IPR dlaždice ${tileArg}, ${view}: +${deltaTileCalls} draw callů.`);
    assert.ok(deltaTris <= 2_000, `Celá scéna ${view}: +${deltaTris} tris.`);
    console.log(`✓ Celá scéna ${view}: ${deltaCalls >= 0 ? '+' : ''}${deltaCalls} draw callů (IPR dlaždice ${deltaTileCalls >= 0 ? '+' : ''}${deltaTileCalls}), ${deltaTris >= 0 ? '+' : ''}${deltaTris} tris.`);
  }
}
