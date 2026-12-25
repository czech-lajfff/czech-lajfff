// Vzácné střety chodců s auty a tramvajemi (#109): rozjezd MHD a jízdní dráha po koleji v rozhodnutí chodce
// (src/city/pedLogic.ts) a otočka auta ve slepé ulici (src/roads/trafficLogic.ts, simulace src/roads/Traffic.ts).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { Polyline } from '../../src/core/util';
import { tramThreat, transitReach, transitCrossing, transitBodyHit, TRANSIT_ACCEL, TRANSIT_VMAX } from '../../src/city/pedLogic';
import { isUturn, uturnPoint, UTURN_FRONT_GAP } from '../../src/roads/trafficLogic';

describe('rozjezd MHD (transitReach)', () => {
  it('ze stání zrychluje do nejvyšší rychlosti, jedoucí vůz jede dál; stání v zastávce dráhu odloží', () => {
    expect(transitReach(0, 2)).toBeCloseTo(0.5 * TRANSIT_ACCEL * 4);
    expect(transitReach(TRANSIT_VMAX, 5)).toBeCloseTo(TRANSIT_VMAX * 5);
    const tAcc = TRANSIT_VMAX / TRANSIT_ACCEL;
    expect(transitReach(0, tAcc + 2)).toBeCloseTo(0.5 * TRANSIT_ACCEL * tAcc * tAcc + TRANSIT_VMAX * 2);
    expect(transitReach(8, 3, 1)).toBeCloseTo(transitReach(0, 2));
    expect(transitReach(0, 3, 5)).toBe(0);
  });
});

describe('chodec a vůz MHD na přechodu (#109)', () => {
  // přechod napříč kolejí v x = 0: chodec od z = −6 k z = 6, 2 m od kraje, 1,3 m/s
  const threat = (t: Parameters<typeof tramThreat>[4]) => tramThreat(0, -6, 0, 6, t, 2, 1.3);
  const tram = { z: 0, h: Math.PI / 2, length: 31 };

  it('tramvaj stojí v zastávce 30 m před přechodem: rozjede se a chodce zastihne (dřív dosah jen 18 m)', () => {
    // čelo 30 m před přechodem
    expect(threat({ ...tram, x: -30 - 15.5, speed: 0 })).toBe(true);
    // ještě dlouho stojí (výstup a nástup): chodec přejde dřív
    expect(threat({ ...tram, x: -30 - 15.5, speed: 0, dwell: 14 })).toBe(false);
    // stání končí: ohrožuje
    expect(threat({ ...tram, x: -30 - 15.5, speed: 0, dwell: 1 })).toBe(true);
  });

  it('souprava v oblouku: dráha po koleji, ne po přímce ve směru tětivy', () => {
    // kolej ze severu na jih v x = −30, oblouk o poloměru 20 m k východu, pak po ose z = 0 přes přechod
    const pts = [-30, -80];
    for (let k = 0; k <= 8; k++) { const a = (k / 8) * (Math.PI / 2); pts.push(-10 - 20 * Math.cos(a), -20 + 20 * Math.sin(a)); }
    pts.push(60, 0);
    const track = new Polyline(pts);
    // čelo na začátku oblouku (s = 60), souprava 31 m jede na jih: tětiva míří na jih mimo přechod
    const front = 60, length = 31;
    const [x, z] = track.sample(front - length / 2);
    const [fx, fz] = track.sample(front), [bx, bz] = track.sample(front - length);
    const body = { x, z, h: Math.atan2(fx - bx, fz - bz), speed: 8, length };
    expect(threat(body)).toBe(false); // bez koleje (stará logika po přímce) hrozbu nevidí
    expect(threat({ ...body, track, front })).toBe(true);
    const hit = transitCrossing(0, -6, 0, 6, { ...body, track, front }, 200)!;
    expect(hit.u).toBeCloseTo(0.5, 1);
    // dráha po koleji: čtvrtkruh (π · 10) a 10 m k přechodu
    expect(hit.d).toBeCloseTo(Math.PI * 10 + 10, 0);
    // souprava už přechod projela (kolej za ní ho nekříží)
    expect(threat({ ...body, track, front: track.length })).toBe(false);
  });

  it('přechod pod soupravou v oblouku (obě strany, celá délka)', () => {
    const track = new Polyline([-60, 0, 60, 0]);
    for (const front of [65, 90, 60 + 31 - 1]) {
      const [x, z] = track.sample(front - 15.5);
      expect(threat({ x, z, h: Math.PI / 2, speed: 3, length: 31, track, front })).toBe(true);
    }
    // za koncem soupravy (s rezervou)
    expect(threat({ x: 50, z: 0, h: Math.PI / 2, speed: 3, length: 31, track, front: 60 + 31 + 5 })).toBe(false);
  });
});

describe('detekce střetu s vozem MHD (#109)', () => {
  it('souprava v oblouku: chodník vně oblouku u konce obdélníku není střet, bod na koleji ano', () => {
    // čtvrtkruh o poloměru 20 m se středem (0, 0) z (−20, 0) do (0, 20), souprava 31 m celá v oblouku
    const pts: number[] = [];
    for (let k = 0; k <= 32; k++) { const a = (k / 32) * (Math.PI / 2); pts.push(-20 * Math.cos(a), 20 * Math.sin(a)); }
    const track = new Polyline(pts);
    const front = track.length, length = 31;
    const [x, z] = track.sample(front - length / 2);
    const [fx, fz] = track.sample(front), [bx, bz] = track.sample(front - length);
    const body = { x, z, h: Math.atan2(fx - bx, fz - bz), speed: 5, length, track, front };
    // obdélník leží středem na koleji, ve směru tětivy: u konců je ~4 m vně oblouku (chodník)
    const px = x + Math.sin(body.h) * 12, pz = z + Math.cos(body.h) * 12;
    expect(Math.hypot(px, pz) - 20).toBeGreaterThan(2.5);
    expect(transitBodyHit(px, pz, { ...body, track: undefined, front: undefined })).toBe(true); // obdélník: falešný střet
    expect(transitBodyHit(px, pz, body)).toBe(false);
    const [mx, mz] = track.sample(front - 3);
    expect(transitBodyHit(mx + 0.5, mz, body)).toBe(true);
  });
});

// ---------- otočka ve slepé ulici ----------

const C = (name: string) => ROAD_CLASSES.indexOf(name);

function sim(input: RoadGraphInput): { traffic: Traffic; g: RoadGraph } {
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
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
  traffic.maxCars = 0;
  traffic.setGraph(g);
  return { traffic, g };
}

describe('otočka ve slepé ulici (#109)', () => {
  it('bod otočky: čelo 1 m před koncem hrany, na krátké hraně nejdřív v polovině', () => {
    expect(uturnPoint(64.5, 4.5) + 4.5 / 2).toBeCloseTo(64.5 - UTURN_FRONT_GAP);
    expect(uturnPoint(5, 4.5)).toBe(2.5);
    expect(isUturn({ edge: 3, forward: false }, 3, true)).toBe(true);
    expect(isUturn({ edge: 3, forward: true }, 3, true)).toBe(false);
    expect(isUturn({ edge: 4, forward: false }, 3, true)).toBe(false);
  });

  it('auto se otočí ve vozovce: předek nepřejede konec silnice ani obrubník (chodník a přechod za koncem)', () => {
    // obousměrná ulice 8 m (x = 0 … 200), oba konce slepé
    const { traffic } = sim({
      names: ['Slepá'],
      ways: [{ id: 1, cls: C('residential'), lanes: 2, speed: 30, w: 8, flags: WAY.AI, surf: 0, name: 0 }],
      nodes: [{ x: 0, z: 0, flags: 0 }, { x: 200, z: 0, flags: 0 }],
      edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }],
    });
    for (const kind of ['car', 'van'] as const) {
      traffic.cars.length = 0;
      const car = traffic.spawnAt(0, true, 150, 8, 0, kind)!;
      let maxX = -Infinity, maxSide = 0, turned = false;
      for (let i = 0; i < 60 * 30; i++) {
        traffic.update(1 / 60);
        // obrys vozu: kapsle (úsečka ± capsuleHalf, poloměr capsuleRadius)
        for (const k of [-1, 1]) {
          const ex = car.x + Math.sin(car.h) * k * car.spec.capsuleHalf, ez = car.z + Math.cos(car.h) * k * car.spec.capsuleHalf;
          maxX = Math.max(maxX, ex + car.spec.capsuleRadius);
          maxSide = Math.max(maxSide, Math.abs(ez) + car.spec.capsuleRadius);
        }
        if (!car.forward && car.x < 150) turned = true;
      }
      expect(turned).toBe(true);
      expect(maxX).toBeLessThan(200);
      expect(maxSide).toBeLessThan(4);
    }
  });
});
