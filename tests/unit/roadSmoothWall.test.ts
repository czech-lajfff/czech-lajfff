import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { applyGroundWeather } from '../../src/city/Weather';
import { ultraMode } from '../../src/render/ultraMode';
import { roadMaterial } from '../../src/roads/RoadMeshes';
import { KIND, SMOOTH_WALL } from '../../src/roads/roadGeometry';
import { setNightVariant } from '../../src/world/nightVariant';
import { ultraGround } from '../../src/world/ultra/groundPatch';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => new THREE.Texture() }));
vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceStack: async () => new THREE.DataArrayTexture() }));

afterEach(() => {
  setNightVariant(false);
  ultraMode.set(false);
});

it('hladký beton zachová barvu vrcholů v běžném i v Ultra shaderu silnic', async () => {
  const materials = [false, true].map(snow => {
    const material = roadMaterial();
    ultraGround(material, () => undefined, () => null);
    applyGroundWeather(material, {
      uWet: { value: 0 },
      uSnowCover: { value: snow ? 0.6 : 0 },
      uWetSky: { value: new THREE.Color() },
      uWetNight: { value: 0 },
      uRoof: { value: null },
      uRoofAt: { value: new THREE.Vector3() },
      uRoofBase: { value: new THREE.Vector2() },
    }, snow);
    return material;
  });

  try {
    for (const ultra of [false, true]) {
      ultraMode.set(ultra);
      if (ultra) {
        await ultraMode.settled();
        await vi.waitFor(() => expect(materials[0].customProgramCacheKey()).toContain('|ultra-zeme'));
      }
      for (const night of [false, true]) {
        setNightVariant(night);
        for (const [snow, material] of materials.entries()) {
          const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
          material.onBeforeCompile(shader as never, null as never);
          const source = shader.fragmentShader;
          const main = source.slice(source.indexOf('void main() {'));
          const variant = `Ultra ${ultra}, noc ${night}, sníh ${!!snow}`;
          const defines = (material as THREE.MeshStandardMaterial & { defines: Record<string, string> }).defines;
          expect('NIGHT_ON' in defines, variant).toBe(night);
          expect(main.includes('GROUND_SNOW(diffuseColor.rgb, snowMask, snowHere)'), variant).toBe(!!snow);
          expect(source.includes('#define ULTRA_GROUND'), variant).toBe(ultra);
          // Běžný shader ponechá původní barvu bez použití proměnné base z funkce roadSnow.
          expect(main.includes(`else if (kind == ${KIND.curb} && (code & 8) != 0 && !${SMOOTH_WALL}) {`), variant).toBe(true);
          const smoothWall = main.indexOf(`else if (${SMOOTH_WALL}) {`);
          if (!ultra) expect(smoothWall, variant).toBe(-1);
          else {
            expect(smoothWall, variant).toBeGreaterThan(0);
            expect(main.slice(0, smoothWall), variant).toContain('vec3 roadBase = diffuseColor.rgb;');
            expect(main.slice(0, smoothWall), variant).toContain('bool own = true;');
            expect(source.slice(0, source.indexOf('void main() {')), variant).toContain('float gRough =');
            const body = main.slice(main.indexOf('{', smoothWall) + 1, main.indexOf('}', smoothWall)).trim();
            expect(body.split('\n').map(line => line.trim()), variant).toEqual([
              'diffuseColor.rgb = roadBase;', 'gRough = 0.85;', 'own = false;',
            ]);
          }
        }
      }
    }
  } finally {
    for (const material of materials) material.dispose();
  }
});
