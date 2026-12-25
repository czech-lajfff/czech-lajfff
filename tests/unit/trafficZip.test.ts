// Zip u zúžení (#219): uvolnění po 10 s držení nesmí zrušit krátké popojetí (reset počítadla `wait`).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { MERGE_ZIP_WAIT, mergeZipStep, type MergeZipState } from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);

describe('zip u zúžení (čistá logika)', () => {
  const fresh = (): MergeZipState => ({ wait: 0, released: false });
  const step = (s: MergeZipState, dt = 0.5) => mergeZipStep(s, true, true, dt);

  it('po 10 s držení uvolní a krátké popojetí ani nové zastavení uvolnění nezruší', () => {
    const s = fresh();
    for (let i = 0; i < Math.round(MERGE_ZIP_WAIT / 0.5) - 1; i++) expect(step(s)).toBe(true);
    expect(s.released).toBe(false);
    expect(step(s)).toBe(false); // překročení limitu
    expect(s.released).toBe(true);
    // dalších 10 s v zúžení (po krátkém popojetí a novém zastavení) už zip znovu neaktivuje
    for (let i = 0; i < 150; i++) expect(step(s, 0.1)).toBe(false);
  });

  it('opuštění zúžení nebo dokončení manévru stav vynuluje a příště se čeká znovu', () => {
    const s = fresh();
    expect(mergeZipStep(s, true, true, 0.1)).toBe(true);
    expect(s.wait).toBeCloseTo(0.1);
    expect(mergeZipStep(s, true, true, MERGE_ZIP_WAIT)).toBe(false);
    expect(s.released).toBe(true);
    expect(mergeZipStep(s, false, true, 0.1)).toBe(false);
    expect(s).toEqual({ wait: 0, released: false });
    expect(mergeZipStep(s, true, false, 0.1)).toBe(false);
    expect(s).toEqual({ wait: 0, released: false });
    expect(step(s)).toBe(true);
  });
});

function sim(input: RoadGraphInput) {
  const g = new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) tiles.set(`${x},${z}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    player: { pos: new THREE.Vector3(150, 0, 250), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 } },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge };
}

type Car = Traffic['cars'][number];
/** nejmenší vzdálenost kapslí dvou aut minus součet poloměrů (záporná = překrytí) */
function clearance(a: Car, b: Car): number {
  let best = Infinity;
  for (const ta of [-1, 0, 1]) for (const tb of [-1, 0, 1]) {
    const ax = a.x + Math.sin(a.h) * ta * a.spec.capsuleHalf, az = a.z + Math.cos(a.h) * ta * a.spec.capsuleHalf;
    const bx = b.x + Math.sin(b.h) * tb * b.spec.capsuleHalf, bz = b.z + Math.cos(b.h) * tb * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

describe('zip u zúžení (simulace)', () => {
  it('uvolnění po 10 s držení zůstane i přes krátké popojetí a vůz se zařadí místo opakované smyčky', () => {
    // jednosměrka 0 → 1 (120 m, dva pruhy) a 1 → 2 (180 m, jeden pruh)
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 120, z: 0, flags: 0 }, { x: 300, z: 0, flags: 0 }];
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
      { id: 2, cls: C('secondary'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
    ];
    const edges = [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F, shape: [] }, { a: 1, b: 2, way: 1, flags: EDGE.CAR_F, shape: [] }];
    const { traffic, edge } = sim({ names: ['Úzká'], ways, nodes, edges });
    const e01 = edge(0, 1), e12 = edge(1, 2);
    const merging = traffic.spawnAt(e01, true, 114, 0, 1)!; // levý pruh u zúžení
    const blocker = traffic.spawnAt(e01, true, 109.5, 0, 0)!; // v cílovém pruhu těsně za ním: mezera 0,4 m < 3 m
    blocker.stunned = 1e9;
    let minClear = Infinity;
    for (let i = 0; i < 60 * 25 && merging.edge === e01; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(merging, blocker));
    }
    expect(merging.edge).toBe(e12);
    expect(merging.lane).toBe(0);
    expect(minClear).toBeGreaterThan(0);
  });
});
