import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NightTraffic } from '../../src/roads/NightTraffic';
import { FAR_STRIDE, type FarGrid } from '../../src/roads/nightTrafficLogic';

describe('buffer nočního provozu', () => {
  it('ve dne se nealokuje, po setmění dostane místo pro celý graf', () => {
    let night = 0;
    const ctx = {
      camera: { position: new THREE.Vector3() },
      time: { hour: 22, minute: 0 },
      terrain: { heightAt: () => 0 },
      collision: { bridges: { deckAt: () => null } },
    } as unknown as ConstructorParameters<typeof NightTraffic>[0];
    const traffic = new NightTraffic(ctx, () => 'clear', () => night);
    const grid: FarGrid = { vertices: 1000, data: new Float32Array(1000 * FAR_STRIDE), cellStart: new Uint32Array(1), x0: 0, z0: 0, nx: 0, nz: 0,
      pieceStream: new Uint32Array(500), streams: 1, streamEnds: new Float32Array(4), streamBridge: new Uint8Array(1) };
    const size = () => (traffic.points.geometry.getAttribute('position') as THREE.InterleavedBufferAttribute).data.array.length;
    traffic.setGraph(grid);
    for (let i = 0; i < 3; i++) traffic.update(1 / 60);
    expect(traffic.ready).toBe(true);
    expect(size()).toBe(FAR_STRIDE * 2);
    night = 1;
    traffic.update(1 / 60);
    expect(traffic.points.visible).toBe(true);
    expect(size()).toBe(1000 * FAR_STRIDE);
  });
});
