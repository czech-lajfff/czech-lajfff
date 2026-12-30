// Kolejnice na mostech v Ultra: rozšíří se na místě v dávce mostů na osu kolejnice v ulici a při odchodu se vrátí.
import { readFileSync } from 'node:fs';
import { MeshStandardMaterial, ShaderLib, Texture, type BufferAttribute, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { readComponent } from '../../src/world/halfArray';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { patchBridge } from '../../src/world/ultra/bridgeSurface';
import { RAIL_ALPHA_SCALE, RAIL_CENTRE, RAIL_WIDTH } from '../../src/world/ultra/railUltra';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);

it('rozšíří pásy kolejnic na 13,5 cm blíž k ose, nezmění jiné vrcholy a vrátí vše zpět', () => {
  const mesh = bridges.landmarkBatch.mesh, position = mesh.geometry.attributes.position as BufferAttribute, color = mesh.geometry.attributes.color as BufferAttribute;
  const ranges = bridges['railRanges'];
  expect(ranges.length).toBeGreaterThan(100);
  const before = (position.array as Float32Array).slice(), alphaBefore = (color.array as Uint16Array).slice();
  const indices = mesh.geometry.index!.count, at = (v: number) => [position.getX(v), position.getZ(v)];
  const touched = new Set<number>();
  bridges.setUltraRails(true);
  for (const r of ranges) {
    const start = mesh.getGeometryRangeAt(r.id)!.vertexStart + r.from;
    r.off.forEach((off, k) => {
      const [a, b] = [start + 2 * k, start + 2 * k + 1];
      touched.add(a).add(b);
      const [p, q] = [at(a), at(b)], old = [0, 1].map(i => [before[(a + i) * 3], before[(a + i) * 3 + 2]]);
      expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeCloseTo(RAIL_WIDTH, 2);
      // střed se posunul směrem k ose koleje o rozdíl odsazení
      const moved = Math.hypot((p[0] + q[0] - old[0][0] - old[1][0]) / 2, (p[1] + q[1] - old[0][1] - old[1][1]) / 2);
      expect(moved).toBeCloseTo(off - RAIL_CENTRE, 2);
      const au = [a, b].map(v => RAIL_CENTRE + (readComponent(color, v, 3) - 0.5) / RAIL_ALPHA_SCALE).sort();
      expect(au[0]).toBeCloseTo(RAIL_CENTRE - RAIL_WIDTH / 2, 3);
      expect(au[1]).toBeCloseTo(RAIL_CENTRE + RAIL_WIDTH / 2, 3);
    });
  }
  for (let v = 0; v < position.count; v += 37) if (!touched.has(v)) expect(position.getX(v)).toBe(before[v * 3]);
  expect(mesh.geometry.index!.count).toBe(indices);
  // paměť navíc: jen polohy rozšířených vrcholů
  const saved = bridges['railSaved']!.reduce((s, a) => s + a.byteLength, 0);
  expect(saved).toBe(touched.size * 12);
  console.log('kolejnice: vrcholů', touched.size, 'kopie', saved, 'B');
  bridges.setUltraRails(false);
  // bajtově: toEqual celých polí trvá přes limit testu
  const bytes = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  expect(Buffer.compare(bytes(position.array), bytes(before))).toBe(0);
  expect(Buffer.compare(bytes(color.array), bytes(alphaBefore))).toBe(0);
});

it('program mostů v Ultra kreslí kolejnici stejným vzorcem jako zem a mimo Ultra o ní neví', () => {
  const compile = (mat: MeshStandardMaterial) => {
    const sh = { ...ShaderLib.standard, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(sh, null as unknown as WebGLRenderer);
    return sh;
  };
  const sh = compile(bridges.weatherMaterial as MeshStandardMaterial);
  expect(sh.fragmentShader).not.toContain('railAlpha');
  patchBridge(sh, new Texture());
  expect(sh.fragmentShader).toContain('float au = abs(u), d = au - 0.7175;');
  expect(sh.fragmentShader).toContain('bool grooved = true;');
  expect(sh.fragmentShader).toContain('metalnessFactor = max(metalnessFactor, gMetal);');
});
