import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { TrojaSlalom } from '../../src/attractions/TrojaSlalom';
import type { GameCtx } from '../../src/core/ctx';
import { RAPIDS, rapidAt, ultraFoam } from '../../src/world/ultra/water/rapids';

describe('peřeje slalomu v Ultra', () => {
  it('uprostřed zůstává hladký jazyk, u stěn pěna začíná dřív a po proudu dojíždí', () => {
    for (const s of RAPIDS) {
      expect(rapidAt(s, 1)).toBeGreaterThan(0.6);
      expect(rapidAt(s, 0)).toBeLessThan(0.05);
      expect(rapidAt(s + 5, 0)).toBeGreaterThan(0.6);
      expect(rapidAt(s + 25, 0)).toBeLessThan(0.1);
    }
  });

  it('tyrkysový materiál se vymění, jen dokud řeku kreslí Ultra, a oba se uvolní právě jednou', () => {
    const plain = new THREE.ShaderMaterial(), foam = new THREE.Texture();
    const ultra = new THREE.ShaderMaterial({ name: 'ultra:voda', uniforms: { uFoamMap: { value: foam } } });
    const river = new THREE.Mesh(new THREE.BufferGeometry(), plain), scene = new THREE.Scene();
    river.name = 'water';
    scene.add(river);
    expect(ultraFoam(river)).toBeNull();
    const ctx = { scene, simTime: 7, rig: {}, terrain: { waterLevelAt: () => 0, water: { isWater: () => true } } } as unknown as GameCtx;
    const slalom = new TrojaSlalom(ctx, {} as never) as unknown as {
      sceneGroup: THREE.Group | null; foamMesh: THREE.Mesh | null; foamMaterial: THREE.ShaderMaterial; rapids: THREE.ShaderMaterial;
      updateFoam(): void; disposeVisuals(): void;
    };
    const geometry = new THREE.BufferGeometry(), old = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } } });
    const mesh = new THREE.Mesh(geometry, old);
    slalom.sceneGroup = new THREE.Group().add(mesh) as THREE.Group;
    scene.add(slalom.sceneGroup);
    slalom.foamMesh = mesh;
    slalom.foamMaterial = old;
    slalom.updateFoam();
    expect(mesh.material).toBe(old);
    river.material = ultra;
    slalom.updateFoam();
    const rapids = slalom.rapids;
    expect(mesh.material).toBe(rapids);
    expect(rapids.uniforms.uFoamMap.value).toBe(foam);
    expect(rapids.uniforms.uTime.value).toBe(7);
    river.material = plain;
    slalom.updateFoam();
    expect(mesh.material).toBe(old);
    river.material = ultra;
    slalom.updateFoam();
    expect(slalom.rapids).toBe(rapids);
    const spies = [old, rapids, foam].map((o) => vi.spyOn(o as THREE.Material, 'dispose'));
    slalom.disposeVisuals();
    // pěna patří řece, slalom ji uvolnit nesmí
    expect(spies.map((s) => s.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it('shader počítá peřej ze stejných míst jako rapidAt', async () => {
    const { rapidsMaterial } = await import('../../src/world/ultra/water/rapids');
    const m = rapidsMaterial(new THREE.Texture(), 'WAVES', { value: 0 }, 24, 410, 11.76);
    for (const s of RAPIDS) expect(m.fragmentShader).toContain(`RAPID(${s.toFixed(1)})`);
    expect(m.fragmentShader).not.toMatch(/EDGE\d/);
    expect(m.vertexShader).toContain('WAVES');
  });
});
