import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { Buildings } from '../../src/world/Buildings';
import { buildLodGeometry } from '../../src/world/buildingGeometry';

const house = (tx: number) => buildLodGeometry([{ b: { id: 1, h: 12, p: Float32Array.of(tx * 500 + 10, 10, tx * 500 + 20, 10, tx * 500 + 20, 18, tx * 500 + 10, 18) }, base: 100, tx, tz: 0 }])!;

it('úsporný dohled zhrubí bloky dřív, siluety nechá až k mlze a po vypnutí se vrátí', () => {
  const b = new Buildings({ tileSize: 500 } as WorldManifest);
  const size = { vertices: 200, indices: 300 };
  b.initLod(2, [size, size, size]);
  const add = (tx: number) => b.addLodTile(tx, 0, house(tx), [house(tx), house(tx)]);
  // počty viditelných bloků po úrovních LOD1/LOD2/LOD3
  const levels = () => { b.updateLod(new THREE.Vector3(-100, 2, 0), 3500, 500, 1000); return b.lodRegions.replace(/.*\((.*)\)/, '$1'); };
  add(1);
  b.economy = true;
  expect(levels(), 'dokud bloky nejsou všechny, nic se neubírá').toBe('1/0/0');
  b.economy = false;
  add(5);
  expect(levels()).toBe('1/1/0');
  b.economy = true;
  expect(levels(), 'blok v 600 m zhrubne, silueta ve 2,6 km zůstane').toBe('0/2/0');
  b.economy = false;
  expect(levels()).toBe('1/1/0');
});
