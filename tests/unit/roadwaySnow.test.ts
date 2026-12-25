import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { applyRoadwaySnow, surfaceUniforms } from '../../src/world/surfaceWeather';

describe('sníh na vozovce Štefánikova mostu', () => {
  it('vloží se do obou shaderů a řídí ho sdílená pokrývka', () => {
    const mat = new MeshStandardMaterial(), plain = mat.customProgramCacheKey();
    let before = 0;
    mat.onBeforeCompile = () => { before++; };
    applyRoadwaySnow(mat, { x: 1, z: 2, ux: 0.6, uz: 0.8, turn: 244 });
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const sh = { vertexShader, fragmentShader, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(sh, null as unknown as WebGLRenderer);
    expect(before).toBe(1);
    expect(sh.uniforms.uSnowTop).toBe(surfaceUniforms.uSnowTop);
    expect(sh.vertexShader).toContain('vSnowXZ = (modelMatrix');
    expect(sh.fragmentShader).toContain('smoothstep(244.0 - 8.0, 244.0 + 8.0, q.y)');
    expect(mat.customProgramCacheKey()).not.toBe(plain);
  });
});
