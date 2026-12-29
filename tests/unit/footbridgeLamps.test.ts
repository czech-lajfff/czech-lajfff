import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { layoutLamps } from '../../src/city/lampLayout';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin'));
const HANDRAIL_LIT = [
  1020334254, 1020334256, 1094085137, 1109599005, // Štvanická lávka (HolKa)
  12221515, // Trojská lávka (2020)
];

it('Štvanická a Trojská lávka nemají uvnitř mostovky vysoké pouliční stožáry (osvětlení je v madle zábradlí)', () => {
  const counts: string[] = [];
  for (const id of HANDRAIL_LIT) {
    const b = base.bridges.find((x) => x.id === id);
    expect(b, `chybí most ${id}`).toBeDefined();
    const lamps = layoutLamps([{ ...b!, bridge: 1, tunnel: 0 } as never], [], { deck: () => true });
    counts.push(`${id}:${lamps.length}`);
    expect(lamps, `lávka ${id} (${b!.name || 'Trojská lávka'}) má ${lamps.length} stožárů`).toHaveLength(0);
  }
  console.log('Lamps on handrail-lit footbridges:', counts.join(', '));
});

it('Štvanická a Trojská lávka mají noční zdroje světla bez stožáru a bez svítící koule', () => {
  const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const terrain = new Terrain(data, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  const lamps = bridges.footbridgeLamps;
  const stvanicka = lamps.filter((l) => l.x > 1680 && l.x < 1800 && l.z > -1200 && l.z < -880);
  const trojska = lamps.filter((l) => l.x > -350 && l.x < -315 && l.z > -3130 && l.z < -2850);
  expect(stvanicka.length, 'zdroje světla Štvanická lávka').toBeGreaterThanOrEqual(20);
  expect(trojska.length, 'zdroje světla Trojská lávka').toBeGreaterThanOrEqual(20);
  for (const l of lamps) {
    expect(l.h).toBeGreaterThan(0);
    expect(l.power).toBeGreaterThan(0);
    expect(l.power).toBeLessThanOrEqual(0.45);
    expect(l.fan).toBeInstanceOf(Float32Array);
    expect('halo' in l).toBe(false);
  }
  console.log(`Footbridge night lights: stvanicka=${stvanicka.length}, trojska=${trojska.length}, total=${lamps.length}`);
});
