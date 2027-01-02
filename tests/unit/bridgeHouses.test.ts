// Zemní uzly u nájezdů mostů nesmějí pohnout domy vedle: střecha zůstane na výšce terénu před nimi a pata neuvisí.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import approach from '../../src/data/bridgeApproachGround.json';
import deckHeights from '../../src/data/bridgeDeckHeights.json';
import footbridge from '../../src/data/footbridgeGround.json';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { groundBeforeFit } from '../../src/world/canal';
import { fitStartTerrain, groundBeforeBridges } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';

const read = (file: string) => new Uint8Array(readFileSync(new URL('../../public/data/' + file, import.meta.url))).buffer;

describe('domy vedle nájezdů mostů', () => {
  it('ani jeden dům nezměnil výšku střechy a žádný neuvisí', { timeout: 120_000 }, () => {
    const base = decodeBase(read('world/base.bin'));
    const grid = () => { const data = decodeTerrain(unpackTerrainSync(read('terrain.bin'))); fitStartTerrain(data, base); levelStreetGround(data); return data; };
    const fitted = grid();
    // stejný terén bez zemních uzlů mostů
    const lists = [approach, footbridge, deckHeights.profiles.okruh] as unknown as Record<string, unknown[]>[];
    const kept = lists.map((list) => ({ ...list }));
    for (const list of lists) for (const key of ['nodes', 'exact', 'ground']) if (key in list) list[key] = [];
    const plain = grid();
    lists.forEach((list, i) => Object.assign(list, kept[i]));
    const before = groundBeforeFit(fitted, groundBeforeBridges.get(fitted)), now = groundBeforeFit(fitted, null), was = groundBeforeFit(plain, null);
    const moved: number[] = [];
    let near = 0;
    for (const file of readdirSync(new URL('../../public/data/world/', import.meta.url))) {
      if (!/^t_-?\d+_-?\d+\.bin$/.test(file)) continue;
      for (const house of decodeTile(read('world/' + file)).buildings) {
        let foot = Infinity, footWas = Infinity, roof = -Infinity, roofWas = -Infinity, changed = false;
        for (let k = 0; k < house.p.length; k += 2) {
          const x = house.p[k], z = house.p[k + 1];
          foot = Math.min(foot, now(x, z), before(x, z));
          footWas = Math.min(footWas, was(x, z));
          roof = Math.max(roof, before(x, z));
          roofWas = Math.max(roofWas, was(x, z));
          changed ||= Math.abs(now(x, z) - was(x, z)) > .05;
        }
        if (changed) near++;
        if (Math.abs(roof - roofWas) > .05 || foot > footWas + .05) moved.push(house.id);
      }
    }
    // uzly opravdu leží i pod domy, jinak by test nic nehlídal
    expect(near).toBeGreaterThan(5);
    expect(moved).toEqual([]);
  });
});
