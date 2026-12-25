import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Vynechaný nebo dvakrát spuštěný oddíl by jinak potichu ubral část vydaných dlaždic.
it.each(['iprBatches', 'iprLodReserve', 'iprPublishedParts'])('%s – každý oddíl má právě jeden soubor', family => {
  const files = readdirSync('tests/unit').filter(f => new RegExp(`^${family}(-\\d+)?\\.test\\.mjs$`).test(f));
  const calls = files.map(f => {
    const found = [...readFileSync('tests/unit/' + f, 'utf8').matchAll(/^register\w+Shard\((\d+), (\d+)\);$/gm)];
    expect(found, f).toHaveLength(1);
    return found[0].slice(1).map(Number);
  });
  expect(new Set(calls.map(([, count]) => count)), 'stejný počet oddílů').toEqual(new Set([files.length]));
  expect(calls.map(([shard]) => shard).sort((a, b) => a - b)).toEqual(files.map((_, i) => i));
});
