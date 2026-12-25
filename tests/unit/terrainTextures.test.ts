// Mez WebGL2 je nejméně 16 textur ve fragment shaderu a slabší zařízení víc nemají: program s další se nepřeloží a zem
// zčerná. Mesa v CI jich dovolí 32, překročení by tam nikdo neviděl. Proto se tu počítají ze zdrojového kódu.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { applyGroundWeather } from '../../src/city/Weather';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { ultraMode } from '../../src/render/ultraMode';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceStack: async () => new THREE.DataArrayTexture() }));

const LIMIT = 16;
/** přidává three.js: prostředí a tři stínové mapy (UltraShadows.ts); tabulku DFG vypíná PLAIN_DFG */
const BUILT_IN = ['envMap', 'directionalShadowMap[0]', 'directionalShadowMap[1]', 'directionalShadowMap[2]'];

/** Textury, které shader opravdu čte: funkce, které nikdo nevolá, překladač zahodí i s texturami. Noční kód se počítá vždy. */
function textures(source: string): string[] {
  let code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (let again = true; again;) {
    again = false;
    for (const m of [...code.matchAll(/\b(?:void|bool|int|float|[iu]?vec[234]|mat[234])\s+(\w+)\s*\([^(){};]*\)\s*\{/g)]) {
      if (m[1] === 'main' || code.match(new RegExp(`\\b${m[1]}\\b`, 'g'))!.length > 1) continue;
      let end = m.index! + m[0].length;
      for (let depth = 1; depth; end++) depth += code[end] === '{' ? 1 : code[end] === '}' ? -1 : 0;
      code = code.slice(0, m.index) + code.slice(end); again = true; break;
    }
  }
  const names = new Set([...code.matchAll(/uniform\s+(?:(?:lowp|mediump|highp)\s+)?[iu]?sampler\w+\s+([^;]+);/g)].flatMap((m) => m[1].split(',').map((n) => n.trim())));
  const rest = code.replace(/uniform[^;]*;/g, '');
  return [...names].filter((n) => new RegExp(`\\b${n}\\b`).test(rest));
}

afterEach(() => ultraMode.set(false));

it('počítání textur vynechá jen to, co shader nečte', () => {
  expect(textures(`uniform sampler2D a; uniform highp usampler2D b; uniform sampler2D c; uniform sampler2D d;
float dead() { return texture2D(c, vec2(0.0)).r; } float deader() { if (true) { return dead(); } return 0.0; }
float live() { return texture2D(a, vec2(0.0)).r; } void main() { float x = live() + float(texelFetch(b, ivec2(0), 0).r); }`)).toEqual(['a', 'b']);
});

it('terén v Ultra se i v noci vejde do 16 textur', async () => {
  const read = (file: string) => readFileSync(`public/data/${file}`), base = decodeBase(read('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const mat = terrain.mesh.material as THREE.MeshStandardMaterial, key = mat.customProgramCacheKey();
  applyGroundWeather(mat, { uWet: { value: 0 }, uSnowCover: { value: 0 }, uWetSky: { value: new THREE.Color() }, uWetNight: { value: 0 }, uRoof: { value: null }, uRoofAt: { value: new THREE.Vector3() }, uRoofBase: { value: new THREE.Vector2() } });
  ultraMode.set(true);
  await ultraMode.settled();
  await vi.waitFor(() => expect(mat.customProgramCacheKey()).not.toBe(key));
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, sh = { uniforms: {}, vertexShader, fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
  expect(mat.defines).toHaveProperty('PLAIN_DFG');
  // maska zdí v řece leží v uCarGrid, který vkládá contactShade.ts; deklarace musí být před čtením
  expect(sh.fragmentShader.indexOf('usampler2D uCarGrid')).toBeLessThan(sh.fragmentShader.indexOf('texelFetch(uCarGrid'));
  const used = [...textures(sh.fragmentShader), ...BUILT_IN];
  // kontrola, že se počítá opravdu Ultra v noci se stopami ve sněhu
  for (const name of ['uGnd', 'uPrints', 'uLampNear', 'uLampFar', 'uCarGrid']) expect(used).toContain(name);
  expect(used.length, `${used.length} textur: ${used.join(', ')}`).toBeLessThanOrEqual(LIMIT);
});
