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

    installCityLighting();
    expect(ShaderChunk.lights_fragment_begin).toBe(adjustedLighting);
    expect(ShaderChunk.lights_physical_pars_fragment).toBe(adjustedPhysical);
  } finally {
    ShaderChunk.lights_fragment_begin = lighting;
    ShaderChunk.lights_physical_pars_fragment = physical;
  }
});
