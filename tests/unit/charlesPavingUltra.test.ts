// Podrobné těleso Karlova mostu v Ultra nahrazuje jen jeho vlastní dlažbu: můstek přes Čertovku ani rampy
// na severu Kampy svoji podlahu neztratí.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { CERTOVKA_BRIDGE } from '../../src/world/certovkaBridge';
import { KAMPA_NORTH } from '../../src/world/kampaNorth';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);

it('v Ultra zmizí jen dlažba Karlova mostu', () => {
  const base = decodeBase(read('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const keep = base.bridges.filter((r) => r.name === 'Karlův most' || r.id === CERTOVKA_BRIDGE || r.id === KAMPA_NORTH);
  const bridges = new Bridges({ ...base, bridges: keep, bridgeRails: [] }, terrain);
  const mesh = bridges.group.getObjectByName('bridges') as THREE.BatchedMesh;
  const floor = (x: number, z: number): number | undefined => {
    const y = bridges.deckAt(x, z);
    expect(y, `mostovka v ${x}, ${z}`).not.toBeNull();
    const from = new THREE.Vector3(x, y! + 0.5, z);
    bridges.updateVisibility(from);
    const hit = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0), 0, 0.8).intersectObject(mesh, false)[0];
    return hit && hit.point.y - y!;
  };
  const north = keep.find((r) => r.id === KAMPA_NORTH)!.p;
  const others = [[-978.9, 148.59], [-990, 148.35], [(north[0] + north[2]) / 2, (north[1] + north[3]) / 2]];
  const axis = bridges.charlesBody!.p, mid = Math.floor(axis.length / 4) * 2, charles = [axis[mid], axis[mid + 1]];

  for (const [x, z] of [...others, charles]) expect(floor(x, z)).toBeDefined();
  // Ve směru od Starého Města byl kousek pod dlažbou po osmi metrech svislý líc.
  // Při pohledu z výšky očí se jeho horní hrana kreslila přes zasněžený povrch.
  const inside = new THREE.Vector3(-694, bridges.deckAt(-694, 117)! - 0.1, 117);
  bridges.updateVisibility(inside);
  const along = new THREE.Vector3(-166, 0, -33).normalize();
  expect(new THREE.Raycaster(inside, along, 0, 20).intersectObject(mesh, false)).toHaveLength(0);
  bridges.showBody('charles', false);
  for (const [x, z] of others) expect(floor(x, z), `podlaha v ${x}, ${z}`).toBeCloseTo(0, 0);
  expect(floor(charles[0], charles[1])).toBeUndefined();
  bridges.showBody('charles', true);
  expect(floor(charles[0], charles[1])).toBeDefined();
});
