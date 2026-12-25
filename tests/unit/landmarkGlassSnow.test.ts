import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { withGlassSnow } from '../../src/world/landmarkSurface';
import { applySnow } from '../../src/world/surfaceWeather';

describe('sníh na světlících', () => {
  it('ubere sníh jen barvě světlíku a naváže na applySnow', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    applySnow(m, 0.9, true); withGlassSnow(m);
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
    expect(sh.fragmentShader.match(/\? 0\.35 : 1\.0/g)).toHaveLength(1);
    expect(m.customProgramCacheKey()).toContain('|snow:0.9:steep|glassSnow');
  });
});
