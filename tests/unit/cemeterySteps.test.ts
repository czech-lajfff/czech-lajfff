import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { ColorBatch } from '../../src/world/colorBatch';
import { cemeteryLayout, cemeteryWalls, CEMETERY_CENTER } from '../../src/world/josefovCemeteryLayout';
import { createLandmarks } from '../../src/world/Landmarks';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin'));
const terrain = new Terrain(decodeTerrain(data('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);
const tile = decodeTile(data('world/' + tileFile(-1, -1)));
const layout = cemeteryLayout(tile)!;

/** jen hřbitov: ostatní památky na své dlaždice čekají */
function setup() {
  const collision = new Collision(terrain, bridges);
  const scene = new THREE.Scene();
  const landmarks = createLandmarks(scene, collision, { infosNear: () => [] } as never, bridges, false);
  const [x, z] = CEMETERY_CENTER, loaded = { data: tile };
  landmarks.placePending({ isAreaLoaded: (px: number, pz: number) => px === x && pz === z, tilesNear: () => [loaded] } as never, false);
  const stones = () => scene.getObjectByName('josefov:nahrobky');
  const instances = () => landmarks.batches.all.map((b) => b.mesh.instanceCount);
  return { scene, collision, landmarks, x, z, stones, instances };
}

/** počet volání, než je hřbitov zveřejněný */
function publish(s: ReturnType<typeof setup>) {
  let calls = 0;
  while (!s.stones() && calls < 20) { s.landmarks.placeReady(0); calls++; }
  return calls;
}

// Počet kroků je pro všechny testy stejný; zjišťuje se jednou mimo jejich časovou mez.
const total = publish(setup());

describe('stavba Starého židovského hřbitova po krocích', () => {
  afterEach(() => vi.restoreAllMocks());

  it('do posledního kroku nic nezveřejní, pak naráz kolize, dávky i náhrobky', () => {
    const s = setup();
    const before = { segs: s.collision.segmentCount, instances: s.instances(), lod: s.landmarks.batches.withLod.length };
    let calls = 0;
    for (;;) {
      s.landmarks.placeReady(0);
      calls++;
      if (s.stones()) break;
      expect({ segs: s.collision.segmentCount, instances: s.instances(), lod: s.landmarks.batches.withLod.length }).toEqual(before);
    }
    expect(calls).toBeGreaterThanOrEqual(4);
    expect(calls).toBeLessThanOrEqual(6);
    expect(s.collision.segmentCount).toBeGreaterThan(before.segs);
    expect(s.instances()).not.toEqual(before.instances);
    expect(s.stones()!.children).toHaveLength(32);
    // viditelnost určí až updateView ve stejném snímku jako kolize (Landmarks.update → updateLod)
    expect(s.stones()!.visible).toBe(false);
    s.landmarks.updateLod(new THREE.Vector3(s.x, 6, s.z), 1);
    expect(s.stones()!.visible).toBe(true);
  });

  it.each([1, 2, 3, 4, 5])('zahození po %i krocích uvolní geometrie a hřbitov se postaví znovu', (done) => {
    if (done >= total) return;
    const s = setup();
    for (let i = 0; i < done; i++) s.landmarks.placeReady(0);
    const dispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    s.landmarks.dropPartial();
    expect(dispose.mock.calls.length).toBeGreaterThan(100);
    expect(s.stones()).toBeUndefined();
    expect(publish(s)).toBe(total);
  });

  it('přesun po rozpracovaném kroku ho zveřejní hned celý', () => {
    const s = setup();
    s.landmarks.placeReady(0);
    s.landmarks.placeReady(0);
    expect(s.stones()).toBeUndefined();
    s.landmarks.placeNear(s.x, s.z);
    expect(s.stones()!.children).toHaveLength(32);
  });

  it('chyba dávek při zveřejnění nenechá nic ve scéně ani v kolizích', () => {
    const s = setup();
    for (let i = 1; i < total; i++) s.landmarks.placeReady(0);
    const segs = s.collision.segmentCount, instances = s.instances();
    vi.spyOn(ColorBatch.prototype, 'addInstance').mockImplementation(() => { throw new Error('dávka plná'); });
    expect(() => s.landmarks.placeReady(0)).toThrow('dávka plná');
    expect(s.stones()).toBeUndefined();
    expect(s.collision.segmentCount).toBe(segs);
    expect(s.instances()).toEqual(instances);
  });

  it('výjimka posluchače kolizí po registraci zdí vrátí celé zveřejnění', () => {
    const s = setup();
    for (let i = 1; i < total; i++) s.landmarks.placeReady(0);
    const counts = () => s.landmarks.batches.all.map((b) => {
      const c = b as unknown as { instances: number; geometries: number };
      return [b.mesh.instanceCount, c.instances, c.geometries];
    });
    const state = () => ({ segs: s.collision.segmentCount, near: s.collision.segmentsNear(s.x, s.z, 120).length, counts: counts(), lod: s.landmarks.batches.withLod.length });
    const before = state(), seen: number[] = [];
    s.collision.onAdded.push(() => seen.push(s.collision.segmentCount), () => { throw new Error('posluchač'); });
    expect(() => s.landmarks.placeReady(0)).toThrow('posluchač');
    expect(state()).toEqual(before);
    expect(s.stones()).toBeUndefined();
    // posluchač před tím, který spadl, se o zdech dozví i o jejich zmizení
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeGreaterThan(before.segs);
    expect(seen[1]).toBe(before.segs);
  });

  it('kdo stojí uvnitř u zdi, když se zdi objeví, vytlačí se dovnitř a neuvízne', () => {
    const s = setup();
    publish(s);
    let pushed = 0;
    for (const w of cemeteryWalls(layout)) {
      const dx = w.bx - w.ax, dz = w.bz - w.az, len = Math.hypot(dx, dz);
      for (let at = 0.25; at < len; at += 0.5) for (const off of [-0.3, -0.05, 0.05, 0.3]) {
        const x = w.ax + (dx * at) / len - (dz / len) * off, z = w.az + (dz * at) / len + (dx / len) * off;
        if (!pointInRing(x, z, layout.ring)) continue;
        const y = s.collision.groundAt(x, z).y;
        const out = s.collision.resolve(x, z, 0.35, y);
        const again = s.collision.resolve(out.x, out.z, 0.34, y);
        expect([again.hit, pointInRing(out.x, out.z, layout.ring)], `${x.toFixed(2)} ${z.toFixed(2)}`).toEqual([false, true]);
        pushed++;
      }
    }
    expect(pushed).toBeGreaterThan(500);
  });
});
