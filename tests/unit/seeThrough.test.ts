import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyFade, applySeeThrough, seeThroughState, updateSeeThrough } from '../../src/world/seeThrough';

describe('průhled na postavu', () => {
  it('doplní discard do osvětlených materiálů, zachová předchozí úpravy a vlastní klíč programu', () => {
    for (const [make, lib] of [[() => new THREE.MeshLambertMaterial(), THREE.ShaderLib.lambert], [() => new THREE.MeshStandardMaterial(), THREE.ShaderLib.standard]] as const) {
      const mat = make();
      mat.onBeforeCompile = (sh) => { sh.vertexShader = `// dřívější\n${sh.vertexShader}`; };
      mat.customProgramCacheKey = () => 'strom';
      applySeeThrough(mat);
      const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
      mat.onBeforeCompile(sh, null as never);
      expect(sh.vertexShader).toContain('// dřívější');
      expect(sh.fragmentShader).toMatch(/flat varying float vSeeGone;\nvoid main\(\) \{\s+if \(vSeeGone > 0\.0\) \{[\s\S]+else if \(vSeeGone < 0\.0 && uSeeThrough\.w > 0\.0\)/);
      expect(sh.vertexShader).toContain('vSeeGone = false ? -1.0 : seeGone(instanceMatrix[3].xyz);');
      expect(sh.fragmentShader.replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment)).toContain('varying vec3 vViewPosition');
      expect(sh.uniforms.uSeeThrough!.value).toBe(seeThroughState());
      expect(mat.customProgramCacheKey()).toBe('strom|see');
    }
  });

  it('uniforma míří z kamery na střed postavy ve světových osách a jde vypnout', () => {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(10, 3, 5); cam.lookAt(10, 3, 0);
    updateSeeThrough(cam, new THREE.Vector3(10.5, 1, -1));
    const [x, y, z, w] = seeThroughState().toArray();
    expect(x).toBeCloseTo(0.5); expect(y).toBeCloseTo(-1); // 3 m kamera, střed těla ve 2 m
    expect(z).toBeCloseTo(-6); expect(w).toBe(1);
    updateSeeThrough(cam, null);
    expect(seeThroughState().w).toBe(0);
  });

  it('celý štít mizí podle atributu vrcholů a program má vlastní klíč', () => {
    const mat = applyFade(new THREE.MeshLambertMaterial());
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(sh, null as never);
    expect(sh.vertexShader).toContain('vFade = aFade;');
    expect(sh.fragmentShader).toMatch(/if \(vFade > 0\.0\) \{[\s\S]+\(1\.0 - vFade\) \* 16\.0\) discard;/);
    expect(mat.customProgramCacheKey()).toContain('|fade');
  });

  it('s dosahem se štít rozpustí i podle vzdálenosti, bez dosahu ne', () => {
    const near = applyFade(new THREE.MeshLambertMaterial()), far = applyFade(new THREE.MeshLambertMaterial(), { from: 105, to: 120 });
    const vertex = (mat: THREE.Material): string => {
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
      mat.onBeforeCompile(sh, null as never);
      return sh.vertexShader;
    };
    expect(vertex(far)).toContain('vFade = max(aFade, clamp((distance((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition) - 105.0) / 15.0, 0.0, 1.0));');
    expect(vertex(near)).not.toContain('cameraPosition) -');
    expect(far.customProgramCacheKey()).not.toBe(near.customProgramCacheKey());
  });
});
