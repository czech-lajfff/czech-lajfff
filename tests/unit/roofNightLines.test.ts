import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildTileGeometry, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { PASSAGE_FIXTURE, PASSAGE_PLASTER, passageGLSL } from '../../src/world/passageShape';
import { applyLampLight } from '../../src/world/lampLight';
import type { BuildingRec } from '../../src/data/types';

// Noční světlo průchodů domy se na střechách kreslilo jako jasná čára 1 až 2 m nad okapem.

type Point = readonly [number, number, number];
/** podmínka přímo ze shaderu, spočítaná v bodě (vFac.x, vFac.y, vFac.z) */
const glows = [PASSAGE_PLASTER, PASSAGE_FIXTURE].map((mark) =>
  new Function('vFac', 'abs', `return ${passageGLSL(mark)};`) as (f: { x: number; y: number; z: number }, abs: typeof Math.abs) => boolean);
const lit = ([x, y, z]: Point) => glows.some((g) => g({ x, y, z }, Math.abs));
/** dřívější podmínka */
const litBefore = ([x, y]: Point) => x < -5 && (Math.abs(y + 2) < 0.1 || Math.abs(y + 3) < 0.1);

/** body po 1/40 hrany na všech trojúhelnících střech (vFac.y < 0) */
function roofPoints(roof: string): Point[] {
  const p = new Float32Array([-40, -30, -8, -30, -8, -14, -40, -14]);
  const info = { rec: { id: 7, p, h: 15, t: 'residential', roof } as unknown as BuildingRec, base: 0, top: 15 } as PlacedBuilding;
  const g = buildTileGeometry([info], () => false)!, out: Point[] = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => { const q = g.index[i + k] * 4; return [g.extra[q], g.extra[q + 1], g.extra[q + 2]] as Point; });
    if (Math.max(a[1], b[1], c[1]) >= 0) continue;
    for (let s = 0; s <= 40; s++) for (let t = 0; t <= 40 - s; t++) {
      const at = (k: 0 | 1 | 2) => (a[k] * (40 - s - t) + b[k] * s + c[k] * t) / 40;
      out.push([at(0), at(1), at(2)]);
    }
  }
  return out;
}

describe('noční světlo průchodů', () => {
  it('svítí jen omítka a svítidlo průchodu', () => {
    for (const [x, y] of [PASSAGE_PLASTER, PASSAGE_FIXTURE]) expect(lit([x, y, 0])).toBe(true);
    expect(lit([0, -1, 0])).toBe(false); // plocha bez oken
  });

  it('střecha nesvítí v žádném bodě', () => {
    let before = 0;
    for (const roof of ['flat', 'gabled', 'hipped', 'mansard', 'pyramidal']) {
      const points = roofPoints(roof);
      expect(points.length, roof).toBeGreaterThan(500);
      expect(points.filter(lit), roof).toEqual([]);
      before += points.filter(litBefore).length;
    }
    expect(before).toBeGreaterThan(0); // dřív čáry vznikaly
  });

  it('materiál s pevnou výškou (cedule ulic, vývěsní štíty) atribut vFac nečte', () => {
    const shader = (height?: number) => {
      const mat = new THREE.MeshStandardMaterial();
      applyLampLight(mat, 'wall', height);
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return sh.vertexShader + sh.fragmentShader;
    };
    expect(shader(2.6)).not.toContain('vFac');
    expect(shader()).toContain(passageGLSL(PASSAGE_PLASTER));
  });
});
