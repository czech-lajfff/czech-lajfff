// Úseky Vltavy rozdělené podle zdroje: river.json (OSM) a river-levels.json (DMR 5G) dají po spojení původní data.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { joinRiver, splitRiver } from '../../src/world/riverPools.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const file = (name: string) => readFileSync(`public/data/${name}`, 'utf8');

it('spojená data jsou bajt po bajtu původní společný river.json (kromě poznámky, kterou test doplní)', () => {
  const note = 'Úseky hladiny Vltavy mezi jezy (tools/build-terrain.mjs, katalog tools/data/vltava.json). level = hladina v m nad y = 0 (datum m n. m.). Data © OpenStreetMap (ODbL), DMR 5G © ČÚZK (CC BY 4.0).';
  const joined = JSON.stringify({ note, ...readRiver() }) + '\n';
  // otisk vydaného souboru před rozdělením (3 077 B); po nové přestavbě dat ho zruš nebo přepočítej
  expect(createHash('sha256').update(joined).digest('hex')).toBe('299af510640baf87ed1397c91b62fef107ad8c3c2cdb5de8b02aed1077828178');
});

it('výšky jsou jen v river-levels.json a rozdělení je zpětně shodné', () => {
  expect(file('river.json')).not.toMatch(/"(datum|level|asl|dem)"|ČÚZK/);
  expect(file('river-levels.json')).not.toMatch(/"(seeds|cuts|bbox|p)"|OpenStreetMap/);
  const { river, levels } = splitRiver(readRiver());
  expect(JSON.stringify(river) + '\n').toBe(file('river.json'));
  expect(JSON.stringify(levels) + '\n').toBe(file('river-levels.json'));
});

it('úsek bez výšky nebo navíc spojení odmítne', () => {
  const { river, levels } = splitRiver(readRiver());
  expect(joinRiver(river, { ...levels, pools: levels.pools.slice(1) })).toBeNull();
  expect(joinRiver({ ...river, pools: river.pools.slice(1) }, levels)).toBeNull();
});
