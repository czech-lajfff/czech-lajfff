import { lightApproach } from '../../src/city/lampApproach';
import { RAYS, type LightSource } from '../../src/world/lampLight';
import { expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import { applyLampLight, bridgeLampUniforms, lampUniforms } from '../../src/world/lampLight';
import { MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';

it('rozdělí lampy podle výšky paty i u pevné lampy a svítidla bez sloupu', () => {
  const lamps = new StreetLamps({
    terrain: { heightAt: () => 0 },
    bridges: { deckAt: (x: number) => x < 5 ? 7 : 0.4 },
    addVehicleObstacles() {},
  } as unknown as Collision);
  lamps.addFixed('most', [{ x: 1, z: 0, y: 7 }, { x: 2, z: 0, y: 0 }, { x: 6, z: 0, y: 0.4 }]);
  lamps.addPassageLights('madlo', [{ x: 3, z: 0, y: 7 }]);
  const sources = lamps['index'].query(0, 0, 12).sort((a, b) => a.x - b.x);
  expect(sources.map(l => l.light.layer)).toEqual(['bridge', undefined, 'bridge', 'both']);
});

it('třídí lampu na soklu podle paty a zachová výšku svítidla i lampu pod mostem', () => {
  const lamps = new StreetLamps({
    terrain: { heightAt: () => 0 },
    bridges: { deckAt: () => 7 },
    addVehicleObstacles() {},
  } as unknown as Collision);
  lamps.addFixed('sokl', [
    { x: 1, z: 0, y: 8.24, head: 8.65, layerBaseY: 7 },
    { x: 2, z: 0, y: 0 },
  ]);
  const [upper, lower] = lamps['index'].query(0, 0, 12).sort((a, b) => a.x - b.x);
  expect(upper.light.layer).toBe('bridge');
  expect(upper.y).toBe(8.24);
  expect(upper.light.h).toBe(8.65);
  expect(lower.light.layer).toBeUndefined();
});

it('most a sochy mají jinou texturu, shodný kód shaderu jako ostatní desky a předměty', () => {
  function compile(surface: Parameters<typeof applyLampLight>[1]) {
    const m = new MeshStandardMaterial();
    applyLampLight(m, surface);
    const sh = { ...ShaderLib.standard, uniforms: {} } as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(sh, null as never);
    return sh;
  }
  for (const [upper, lower] of [['bridge', 'deck'], ['statue', 'object']] as const) {
    const a = compile(upper), b = compile(lower);
    expect(a.uniforms.uLampNear).toBe(bridgeLampUniforms.uLampNear);
    expect(b.uniforms.uLampNear).toBe(lampUniforms.uLampNear);
    expect(a.fragmentShader).toBe(b.fragmentShader);
    expect(a.vertexShader).toBe(b.vertexShader);
  }
});

it('u paty nájezdu sdílí světlo, ale zkrátí dolní vějíř před podjezdem', () => {
  const c = {
    bridges: { deckAt: (x: number) => x > 0 ? null : Math.min(5, -x * 0.12) },
    terrain: { heightAt: () => 0, isWater: () => false },
  } as unknown as Collision;
  const lamp = (x: number, layer?: LightSource['layer']): LightSource =>
    ({ x, z: 0, h: 8, power: 1, color: [1, 1, 1], fan: new Float32Array(RAYS).fill(32), layer });
  const upper = lamp(-20, 'bridge'), lower = lamp(18), under = lamp(-20);
  lightApproach(upper, 2.4, c);
  lightApproach(lower, 0, c);
  lightApproach(under, 0, c);
  expect(lower.layer).toBe('both');
  expect(under.layer).toBeUndefined();
  expect(upper.layer).toBe('bridge');
  const a = upper.approach!;
  expect(a.x + a.fan[RAYS / 4]).toBeGreaterThan(0);
  expect(a.x - a.fan[3 * RAYS / 4]).toBeGreaterThan(-13);
  expect(upper.fan![RAYS / 4]).toBe(32);
});

it('nesdílí světlo přes vodu ani ze vzdálenosti za zdí', () => {
  const c = {
    bridges: { deckAt: (x: number) => x < 0 ? null : 0 },
    terrain: { heightAt: () => 0, isWater: () => true },
  } as unknown as Collision;
  const s: LightSource = { x: -10, z: 0, h: 7, power: 1, color: [1, 1, 1], fan: new Float32Array(RAYS).fill(24) };
  lightApproach(s, 0, c);
  expect(s.layer).toBeUndefined();
  c.terrain.isWater = () => false;
  s.fan!.fill(8);
  lightApproach(s, 0, c);
  expect(s.layer).toBeUndefined();
});
