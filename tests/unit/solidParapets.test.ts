import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { builtSolidParapets, solidParapetFile } from '../lib/solid-parapets';

it('předpočítané pevné zábrany parapetů odpovídají mostům a terénu', async () => {
  const { bridges, spans } = await builtSolidParapets();
  const rebuild = 'src/data/solidParapets.json neodpovídá mostům nebo terénu. Přegeneruj ho: npm run data:parapets';
  const stored = readFileSync(new URL('../../src/data/solidParapets.json', import.meta.url), 'utf8');
  expect(stored === solidParapetFile(spans), rebuild).toBe(true);
  // Úsečky, které Bridges ze souboru přidal do kolizí, po bajtech. Otisk se mění jen s mosty.
  // noGrip mají i díly zábradlí lávek a ramp (walkRailGuards.ts), ty sem nepatří.
  const walk = new Set(bridges.walkGuards);
  const guards = bridges.deckGuards.filter(s => s.noGrip && !walk.has(s));
  const values = new Float64Array(guards.flatMap(s => [s.ax, s.az, s.bx, s.bz, s.base, s.endBase!, s.top, s.topB!]));
  expect(guards.length, rebuild).toBe(Object.values(spans).flat().length);
  console.log(guards.length, createHash('sha256').update(Buffer.from(values.buffer)).digest('hex'));
}, 60_000);
