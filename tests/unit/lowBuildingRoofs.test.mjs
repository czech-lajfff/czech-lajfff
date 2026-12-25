import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { raise, roofAsl } from '../lib/roof-heights';

it('auditované uliční domy mají ověřené kóty v detailu i LOD; skutečně nízké domy zůstávají beze změny (#1419)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pl-nizke-domy-'));
  try {
    execFileSync(process.execPath, ['tools/build-world.mjs', '--osm=tests/fixtures/pipeline/osm-nizke-domy.json', `--out=${dir}`]);
    const read = f => readFileSync(path.join(dir, 'world', f));
    const { list } = JSON.parse(read('index.json'));
    const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
    for (const buildings of [
      list.flatMap(([x, z]) => decodeTile(read(tileFile(x, z))).buildings),
      decodeLod(read('lod.bin')).tiles.flatMap(t => t.buildings),
    ]) {
      // Kóta IPR v dlaždicích být nesmí (jiná licence), doplní ji až hra.
      expect(buildings.find(b => b.id === 173673292)?.h).toBe(4.3);
      raise(buildings, terrain);
      for (const [id, asl] of [[34686220, 296.6], [32119688, 226.4], [27852564, 220.7], [173673243, 210], [173673292, 216],
        [30787747, 199.9], [30765450, 212.5], [182671142, 242.7],
        // dříve odložené domy: kóta převládající střechy z rastru
        [182671141, 245.8], [173673303, 221.5], [30825358, 217.4], [30825367, 217.9],
      ]) {
        expect(Math.abs(roofAsl(buildings.find(b => b.id === id), terrain) - asl), `${id}`).toBeLessThan(0.06);
      }
      for (const id of [216401235, 216401260, 30286193]) expect(buildings.find(b => b.id === id)?.h, `${id}`).toBe(4.3);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
