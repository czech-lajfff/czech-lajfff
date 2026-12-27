import { inStages } from '../lib/inStages';
import { areaOf, worldNear } from '../lib/worldNear';
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { deckRibbon } from '../../src/world/panelRail';

/** Objem tělesa se znaménkem: kladný jen tehdy, když všechny stěny míří ven. */
const volume = (g: THREE.BufferGeometry): number => {
  const p = g.getAttribute('position'), idx = g.getIndex()!.array, [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) v += a.fromBufferAttribute(p, idx[t]).dot(b.fromBufferAttribute(p, idx[t + 1]).cross(c.fromBufferAttribute(p, idx[t + 2]))) / 6;
  return v;
};

it.each([['rovná', [0, 0, 10, 0], 5.5], ['zalomená', [0, 0, 10, 0, 18, 6], 5.5], ['opačným směrem', [18, 6, 10, 0, 0, 0], 6.25]] as [string, number[], number][])('mostovka %s má stěny lícem ven a vršek ve své výšce', (_, p, top) => {
  const heights = p.length === 4 ? [5, 6] : [5, 6, 6.5], g = deckRibbon(p, heights, 1.5, 0.6);
  const length = p.length === 4 ? 10 : 20;
  // v zalomení se průřezy sbíhají, objem se tam o pár procent liší
  expect(volume(g) / (length * 3 * 0.6)).toBeGreaterThan(0.95);
  expect(volume(g) / (length * 3 * 0.6)).toBeLessThan(1.05);
  // jednostranný materiál: paprsek shora se smí zastavit jen o horní líc
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
  const down = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y;
  expect(down(5, 1)).toBeCloseTo(top, 1);
  expect(down(5, -1)).toBeCloseTo(top, 1);
});

const loadBridges = () => Promise.all([
  import('node:fs'),
  import('../../src/data/worldCodec.mjs'),
  import('../../src/roads/ringPortals'),
  import('../../src/world/Bridges'),
  import('../../src/world/river'),
  import('../../src/world/Terrain'),
  import('../../tools/lib/river-files.mjs'),
]);
let modules: Awaited<ReturnType<typeof loadBridges>>;
beforeAll(async () => { modules = await loadBridges(); }, 5000);

const MALOVANKA = [30029792, 30029794, 135746862, 902428618, 913425026, 867873146, 52069165, 60808017, 39869547, 179961758];

inStages('mostovky na Malovance jsou shora vidět ve výšce, po které se chodí', 3, function* () {
  const [
    { readFileSync },
    { decodeBase, decodeTerrain, unpackTerrainSync },
    { fitRingUnderpass },
    { Bridges },
    { RiverMask },
    { Terrain },
    { readRiver },
  ] = modules;
  const world = decodeBase(readFileSync('public/data/world/base.bin')), grid = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
  fitRingUnderpass(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  yield;
  const area = areaOf(world.bridges.filter(b => MALOVANKA.includes(b.id)).flatMap(b => [...b.p]));
  const bridges = new Bridges(worldNear(world, area), terrain);
  yield;
  bridges.group.updateMatrixWorld(true);
  yield;
  const missing: string[] = [];
  let checked = 0;
  const spans = world.bridges as { id: number; p: ArrayLike<number> }[];
  for (const [i, b] of spans.entries()) {
    if (i === Math.floor(spans.length / 2)) yield;
    if (!MALOVANKA.includes(b.id)) continue;
    const x = (b.p[0] + b.p[2]) / 2, z = (b.p[1] + b.p[3]) / 2, deck = bridges.deckAt(x, z);
    if (deck === null) continue;
    checked++;
    const hit = new THREE.Raycaster(new THREE.Vector3(x, deck + 1.5, z), new THREE.Vector3(0, -1, 0)).intersectObject(bridges.group, true)[0]?.point.y;
    if (hit === undefined || Math.abs(hit - deck) > 0.1) missing.push(`${b.id}: ${hit === undefined ? 'nic' : (hit - deck).toFixed(2)}`);
  }
  expect(checked).toBeGreaterThan(5);
  expect(missing).toEqual([]);
}, { setupSteps: 2 });
