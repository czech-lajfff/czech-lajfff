import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createWater } from '../../src/world/Environment';

it('mělká hladina zůstane krytá, tmavé dno u břehu nevypadá jako jiná voda', () => {
  const water = createWater([], () => 0);
  const shader = (water.mesh.material as THREE.ShaderMaterial).fragmentShader;
  expect(shader).toContain('gl_FragColor = vec4(col, foamAlpha);');
  expect(shader).not.toContain('detail.r * 0.38 * (1.0 - fres)');
  expect(shader).not.toContain('detail.r * 0.10 * (1.0 - fres)');
});
