import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { BufferGeometry } from 'three';
import { FURN, FURN_FOOT, furnitureGeometry } from '../../src/city/furnitureModels';
import { shelterPanes, ultraFurniture, ultraLamp, ultraSign, ultraStopPole } from '../../src/city/ultra/ultraFurniture';
import { shelterLights } from '../../src/city/ultra/streetDetail';
import { paneMaterial } from '../../src/city/ultra/ultraMaterials';
import { signGeometry } from '../../src/roads/signModels';
import { SIGN_KINDS } from '../../src/roads/signs';

const box = (g: BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const tris = (g: BufferGeometry) => g.index!.count / 3;
const valid = (g: BufferGeometry) => {
  for (const a of Object.values(g.attributes)) expect(Array.from(a.array).every(Number.isFinite)).toBe(true);
  expect(box(g).min.y).toBeGreaterThan(-0.05);
};

describe('mobiliář Ultra', () => {
  it.each(FURN)('%s má rozměry běžného modelu a vejde se do rozpočtu', (kind) => {
    const g = ultraFurniture(kind), a = box(g), b = box(furnitureGeometry(kind));
    valid(g);
    expect(tris(g)).toBeLessThan(16000);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(Math.abs(a.max[k] - b.max[k]), `${kind} max ${k}`).toBeLessThan(0.2);
      expect(Math.abs(a.min[k] - b.min[k]), `${kind} min ${k}`).toBeLessThan(0.2);
    }
    expect(FURN_FOOT[kind]).toBeDefined();
  });
  it.each(SIGN_KINDS)('značka %s má tabuli na místě běžné', (kind) => {
    const g = ultraSign(kind), a = box(g), b = box(signGeometry(kind));
    valid(g);
    expect(tris(g)).toBeLessThan(6000);
    expect(Math.abs(a.max.y - b.max.y)).toBeLessThan(0.06);
    expect(Math.abs(a.max.x - b.max.x)).toBeLessThan(0.06);
  });
  // body na líci (x, y od středu tabule) a barva, kterou tam má řidič vidět
  const FACES: [string, [number, number, string][]][] = [
    ['noEntry', [[0, 0.2, 'red'], [0, -0.2, 'red'], [0.15, 0, 'white'], [0.294, 0, 'white']]],
    ['stop', [[0, 0.2, 'red'], [0.25, 0, 'red'], [0.1, 0, 'white']]],
    ['giveWay', [[0, 0.17, 'red'], [0, 0, 'white']]],
    ['mainRoad', [[0.16, 0.16, 'black'], [0, 0.28, 'white'], [0, 0, 'yellow']]],
    ['oneWay', [[0.2, -0.2, 'blue'], [-0.2, 0.25, 'blue'], [0, 0, 'white']]],
    ['crossing', [[0.35, 0.2, 'yellow'], [0.295, 0.2, 'white'], [0.25, 0.2, 'blue'], [0.17, -0.12, 'white'], [0, 0.05, 'black']]],
  ];
  const hue = (c: THREE.Color) => { const h = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace); return h.l < 0.2 ? 'black' : h.s < 0.3 ? 'white' : h.h < 0.05 || h.h > 0.93 ? 'red' : h.h < 0.25 ? 'yellow' : 'blue'; };
  it.each(FACES)('značka %s ukazuje na líci své barvy a vrstvy se nepřekrývají', (kind, points) => {
    const g = ultraSign(kind as (typeof SIGN_KINDS)[number]), color = g.getAttribute('color'), ray = new THREE.Raycaster();
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    for (const side of kind === 'crossing' ? [1, -1] : [1]) for (const [x, y, want] of points) {
      ray.set(new THREE.Vector3(x * side, 2.45 + y, side), new THREE.Vector3(0, 0, -side));
      const hits = ray.intersectObject(mesh), at = `${kind} ${x} ${y} ${side}`;
      expect(hue(new THREE.Color().fromBufferAttribute(color, hits[0].face!.a)), at).toBe(want);
      // rozestup vrstev, aby spolu nebojovaly v hloubce
      if (hits[1]) expect(hits[1].distance - hits[0].distance, at).toBeGreaterThan(0.002);
    }
  });
  it('STOP má v Ultra nápis, zákaz vjezdu vodorovný pruh', () => {
    // buňky písmen v mřížce 3 × 5 shora dolů; ověřuje se, co je na líci vidět zepředu
    const letters = ['### #.. ### ..# ###', '### .#. .#. .#. .#.', '### #.# #.# #.# ###', '### #.# ### #.. #..'].map(l => l.split(' '));
    const seen = (kind: 'stop' | 'noEntry') => {
      const g = ultraSign(kind), color = g.getAttribute('color'), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster();
      return (x: number, y: number) => {
        ray.set(new THREE.Vector3(x, 2.45 + y, 1), new THREE.Vector3(0, 0, -1));
        return hue(new THREE.Color().fromBufferAttribute(color, ray.intersectObject(mesh)[0].face!.a));
      };
    };
    const stop = seen('stop'), noEntry = seen('noEntry');
    letters.forEach((rows, i) => rows.forEach((row, r) => [...row].forEach((cell, c) => {
      const x = (c + 0.5 - 1.5 + (i - 1.5) * 3.8) * 0.03, y = (4 - r + 0.5 - 2.5) * 0.03;
      expect(stop(x, y), `písmeno ${i} řádek ${r} sloupec ${c}`).toBe(cell === '#' ? 'white' : 'red');
    })));
    expect(stop(0, 0), 'mezera mezi T a O').toBe('red');
    for (const x of [-0.19, -0.1, 0, 0.1, 0.19]) expect(noEntry(x, 0), `pruh ${x}`).toBe('white');
    expect(noEntry(0, 0.08)).toBe('red');
  });
  it('zářivky přístřešku svítí pod jeho střechou i po otočení', () => {
    for (const h of [0, 0.7, Math.PI / 2, 3]) {
      const lights = shelterLights(100, -40, h);
      expect(lights).toHaveLength(2);
      for (const l of lights) {
        const dx = l.x - 100, dz = l.z + 40, along = Math.cos(h) * dx - Math.sin(h) * dz, out = Math.sin(h) * dx + Math.cos(h) * dz;
        expect(Math.abs(along)).toBeCloseTo(0.95, 6);
        expect(out).toBeCloseTo(0.1, 6);
        expect(l.h).toBeLessThan(2.5);
      }
    }
  });
  it('lampy, označník a skla', () => {
    for (const g of [ultraLamp(true), ultraLamp(false), ultraStopPole('#c8102e', true), shelterPanes()]) { valid(g); expect(tris(g)).toBeLessThan(9000); }
    expect(box(ultraLamp(true)).max.y).toBeCloseTo(5.16, 1);
    expect(box(ultraLamp(false)).max.y).toBeCloseTo(8.1, 1);
  });

  it('sklo přístřešku světlo zářivky skoro nerozptyluje', () => {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    paneMaterial().onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader).toContain('diffuseColor.rgb * vLampL * 0.06;');
  });
});
