import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ShaderChunk } from 'three';
import { installCityLighting } from '../../src/core/cityLighting';

it('upraví všechny čtyři části shaderů a při druhém volání je ponechá beze změny', () => {
  const lighting = ShaderChunk.lights_fragment_begin;
  const physical = ShaderChunk.lights_physical_pars_fragment;

  try {
    installCityLighting();

    const adjustedLighting = ShaderChunk.lights_fragment_begin;
    const adjustedPhysical = ShaderChunk.lights_physical_pars_fragment;
    expect(adjustedLighting).toContain('vec3 radiance = vec3( 0.0 );');
    expect(adjustedLighting).toContain('vec3 clearcoatRadiance = vec3( 0.0 );');
    expect(adjustedLighting).not.toContain('getIndirectLightRadiance(');
    expect(adjustedPhysical).toMatch(/#ifdef USE_ENVMAP\s+reflectedLight\.directSpecular \+= irradiance \* specularBRDF \* material\.multiScatteringCompensation;\s+#else\s+reflectedLight\.directSpecular \+= irradiance \* specularBRDF;\s+#endif/);
    expect(adjustedPhysical).toMatch(/#if defined\( USE_ENVMAP \) \|\| defined\( USE_DIFFUSE_ROUGHNESS \)\s+reflectedLight\.directDiffuse \+= irradiance \* diffuseBRDF \* \( 1\.0 - F \);\s+#else\s+reflectedLight\.directDiffuse \+= irradiance \* diffuseBRDF;\s+#endif/);
    expect(adjustedPhysical).toMatch(/vec3 diffuse = irradiance \* BRDF_Lambert\( material\.diffuseContribution \);\s+#ifdef USE_ENVMAP\s+diffuse \*= 1\.0 - singleScattering - multiScattering;\s+#endif/);

    // Kaskády stínů: na ploše odvrácené od Slunce se mapy nečtou, jen u materiálů se světlem zezadu. Stín násobí jen
    // barvu světla, a ta se do odrazu dostane pouze přes dotNL.
    expect(adjustedLighting).toMatch(/#ifdef CASCADES\s+#if UNROLLED_LOOP_INDEX == 0\s+#ifdef SHADOW_BACK\s+directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getCascadeShadow\(\) : 1\.0;\s+#else\s+if \( directLight\.visible && receiveShadow && dot\( geometryNormal, directLight\.direction \) > 0\.0 \) directLight\.color \*= getCascadeShadow\(\);\s+#endif\s+#endif/);
    expect(adjustedLighting.match(/getCascadeShadow/g)).toHaveLength(2);
    expect(adjustedPhysical).toContain('vec3 irradiance = dotNL * directLight.color;');
    expect(ShaderChunk.shadowmap_pars_fragment).toMatch(/#if \( defined\( USE_CLEARCOAT \) \|\| defined\( USE_SHEEN \) \) && ! defined\( SHADOW_BACK \)\s+#define SHADOW_BACK/);
    expect(ShaderChunk.shadowmap_pars_fragment).toMatch(/if \( directionalLightShadows\[ 1 \]\.shadowIntensity <= 0\.0 \)\s*\{\s*return getShadow\( directionalShadowMap\[ 0 \], directionalLightShadows\[ 0 \]\.shadowMapSize, directionalLightShadows\[ 0 \]\.shadowIntensity, directionalLightShadows\[ 0 \]\.shadowBias, directionalLightShadows\[ 0 \]\.shadowRadius, vDirectionalShadowCoord\[ 0 \] \);/);

    installCityLighting();
    expect(ShaderChunk.lights_fragment_begin).toBe(adjustedLighting);
    expect(ShaderChunk.lights_physical_pars_fragment).toBe(adjustedPhysical);
  } finally {
    ShaderChunk.lights_fragment_begin = lighting;
    ShaderChunk.lights_physical_pars_fragment = physical;
  }
});

it('každý vlastní RE_Direct si nechává stín i na odvrácené straně', () => {
  const own = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
    .map((f) => [f, readFileSync(join('src', f), 'utf8')] as const).filter(([, s]) => /#define RE_Direct\s/.test(s));
  expect(own.map(([f]) => f).sort()).toEqual(['sports/canopyMaterial.ts', 'world/ultra/green/treeShaders.ts']);
  for (const [f, s] of own) expect(s, f).toMatch(/#define RE_Direct RE_Direct_\w+\n#define SHADOW_BACK/);
});
