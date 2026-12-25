import { describe, expect, it } from 'vitest';
import type { ShaderMaterial } from 'three';
import { VehicleBeams } from '../../src/vehicles/beams';
import { nightTrafficMaterial } from '../../src/roads/NightTraffic';
import { FAR_RANGE } from '../../src/roads/nightTrafficLogic';
import { farDim, lightMaterial } from '../../src/airport/regionMaterials';
import { beaconInFog, beaconInFogGLSL, lightInFog, lightInFogGLSL } from '../../src/world/fogLight';

describe('světla v mlze', () => {
  it('jsou vidět dál než domy, za dvojnásobkem dohledu nesvítí', () => {
    for (const keep of [0.15, 0.5]) {
      expect(lightInFog(400, 3, 400, keep)).toBeCloseTo(keep);
      expect(lightInFog(600, 3, 400, keep)).toBeCloseTo(keep / 2);
      expect(lightInFog(800, 3, 400, keep)).toBe(0);
      expect(lightInFog(3000, 3, 400, keep)).toBe(0);
    }
  });
  it('za jasné noci se nemění ani nejvzdálenější provoz z ulice a z výšky', () => {
    for (const alt of [0, 150, 600]) { // dohled jako v Game.ts
      const near = 300 + alt * 2, far = Math.min(10000, 3200 + alt * 14), d = Math.hypot(FAR_RANGE, alt), t = (Math.min(d, far) - near) / (far - near);
      expect(lightInFog(d - 1e-6, near, far, 0.5)).toBeCloseTo(1 - 0.5 * t * t * (3 - 2 * t), 4);
    }
  });
  it('letiště: pojezdové dráhy mizí v dvojnásobku dohledu, dráha a přiblížení v trojnásobku, za jasna se nemění', () => {
    expect(beaconInFog(400, 435, 3)).toBe(1);
    expect(beaconInFog(870, 435, 2)).toBe(0);
    expect(beaconInFog(870, 435, 3)).toBeGreaterThan(0.4);
    expect(beaconInFog(1305, 435, 3)).toBe(0);
    for (const far of [3200, 6500, 14200, 30000]) for (const reach of [2, 3]) expect(beaconInFog(far + 1000, far, reach)).toBe(1);
    const fog = lightMaterial();
    expect(fog.fog).toBe(true);
    expect(fog.vertexShader).toContain(beaconInFogGLSL('dist', 'aPapi < 0.0 ? 2.0 : 3.0'));
  });
  it('letiště: body zvětšené na nejmenší velikost slábnou s plochou, dráha i PAPI zůstanou vidět', () => {
    const scale = 720 / (2 * Math.tan(Math.PI / 6)), px = (size: number, d: number) => size * scale / d;
    expect(farDim(px(5.4, 1500), false)).toBe(1); // zblízka beze změny
    // stovky prahových světel z centra Prahy nesečtou víc než z 2 km
    expect(farDim(px(5.4, 11000), false)).toBeLessThan(0.03);
    // přiblížení z 5 km: jeden bod (jas 2,2 převedený na scénu ^2,2) je pořád víc než noční zem
    expect(farDim(px(3.24, 5000), false) * 2.2 ** 2.2).toBeGreaterThan(0.15);
    expect(farDim(px(9, 5000), true) * 2.2 ** 2.2).toBeGreaterThan(1);
    const { fragmentShader: f, vertexShader: v } = lightMaterial();
    expect(v).toContain('vDim = max(k * k, aPapi > 0.0 ? 0.05 : 0.02)');
    // až po převodu do scény a jen v něm: nižší kvality se nemění
    expect(f.indexOf('gl_FragColor.rgb *= vDim')).toBeGreaterThan(f.indexOf('#ifndef TONE_MAPPING')); expect(f.indexOf('#ifndef TONE_MAPPING')).toBeGreaterThan(f.indexOf('#include <display_color>'));
  });
  it('platí pro auta i vzdálený provoz', () => {
    expect((new VehicleBeams().mesh.material as ShaderMaterial).fragmentShader).toContain(lightInFogGLSL('vDepth', 0.15));
    expect(nightTrafficMaterial().fragmentShader).toContain(lightInFogGLSL('vFogDepth', 0.5));
  });
});
