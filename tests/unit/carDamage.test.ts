import { describe, expect, it } from 'vitest';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { carLampBroken, createCarDamage, recordCarImpact } from '../../src/vehicles/carDamage';
import { CarBatch } from '../../src/vehicles/carBatch';
import { carBodyGeometry } from '../../src/vehicles/carGeometry';
import { Color, Matrix4, ShaderLib, type MeshStandardMaterial } from 'three';

describe('car collision damage', () => {
  it('ignores a gentle touch, then dents the struck end and breaks a nearby lamp on a hard impact', () => {
    const damage = createCarDamage(), spec = BODY_SPECS.hatchback;
    expect(recordCarImpact(damage, spec, 3.9, 0, 1, 0)).toBeNull();
    expect(damage.depth).toBe(0);

    const impact = recordCarImpact(damage, spec, 12, 0, 1, 0)!;
    expect(impact.severity).toBeCloseTo(9 / 13);
    expect(damage.z).toBeGreaterThan(spec.length / 2 - 0.1);
    expect(damage.depth).toBeGreaterThan(0.1);
    expect(damage.radius).toBeGreaterThan(1);
    expect(damage.hazards).toBe(true);
    expect(carLampBroken(damage, 0) || carLampBroken(damage, 1)).toBe(true);
    expect(carLampBroken(damage, 2) || carLampBroken(damage, 3)).toBe(false);
  });

  it('maps a side hit into car space, leaves distant lamps intact, and accumulates separate impacts', () => {
    const damage = createCarDamage(), spec = BODY_SPECS.estate;
    const first = recordCarImpact(damage, spec, 7, 1, 0, 0)!;
    expect(first.x).toBeCloseTo(spec.width / 2 - 0.035);
    expect(first.z).toBeCloseTo(0);
    expect(damage.hazards).toBe(false);
    expect(damage.brokenMask).toBe(0);

    const oldDepth = damage.depth;
    recordCarImpact(damage, spec, 10, 0, 1, 0);
    expect(damage.hazards).toBe(true);
    expect(damage.depth).toBeGreaterThan(oldDepth);
    expect(damage.z).toBeGreaterThan(0);
  });

  it('marks only the actual four lens surfaces in the shared geometry', () => {
    const geometry = carBodyGeometry(BODY_SPECS.hatchback, 0, '#d6d6d2', false);
    const lamps = geometry.getAttribute('aLamp');
    const counts = [1, 2, 3, 4].map(kind => Array.from({ length: lamps.count }, (_, i) => lamps.getX(i)).filter(v => v === kind).length);
    expect(counts.every(n => n > 0)).toBe(true);
    expect(Array.from({ length: lamps.count }, (_, i) => lamps.getX(i)).some(v => v > 4)).toBe(false);
    geometry.dispose();
  });

  it('keeps the paint mask, glass reflection and wheels when the batch material gets damage', () => {
    for (const animate of [false, true]) {
      const batch = new CarBatch('test', 1, animate, [], ['hatchback']);
      const mat = batch.mesh.material as MeshStandardMaterial;
      const [glassMat, frontGlass] = batch.glassMesh.material as unknown as MeshStandardMaterial[];
      const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      const glassShader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      mat.onBeforeCompile(shader as never, null as never);
      glassMat.onBeforeCompile(glassShader as never, null as never);
      const frontShader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      frontGlass.onBeforeCompile(frontShader as never, null as never);
      expect(frontShader).toEqual(glassShader);
      expect(frontGlass.customProgramCacheKey()).toBe(glassMat.customProgramCacheKey());
      expect(shader.vertexShader).toContain('attribute float aPaint');
      expect(shader.vertexShader).toContain('uniform sampler2D uCarDamage');
      expect(shader.fragmentShader).toContain('vCarReflection');
      expect(shader.vertexShader.includes('wheelRotate')).toBe(animate);
      expect(shader.vertexShader).toContain('attribute float aWindow');
      expect(glassShader.vertexShader).toContain('attribute float aWindow');
      expect(glassShader.fragmentShader).toContain('brokenWindow');
      expect(glassShader.fragmentShader).toContain('discard;');
      const bodyDamage = (shader.uniforms as { uCarDamage: { value: unknown } }).uCarDamage.value;
      const glassDamage = (glassShader.uniforms as { uCarDamage: { value: unknown } }).uCarDamage.value;
      expect(bodyDamage).toBe(glassDamage);
      const damage = createCarDamage();
      damage.depth = 0.18; damage.strength = 0.7; damage.brokenMask = 1;
      batch.begin();
      expect(batch.add('hatchback', 0, new Matrix4(), new Color('#fff'), 0, 0, damage, true)).toBe(true);
      batch.end();
      expect(batch.mesh.getVisibleAt(0)).toBe(true);
      expect(batch.glassMesh.getVisibleAt(0)).toBe(true);
    }
  });
});
