import { expect, it } from 'vitest';
import { openAxis, roadVerge, tunnelEnds } from '../../src/world/groundPaint';
import { GROUND_MATERIAL } from '../../src/world/groundMaterialMask';
import type { RoadRec } from '../../src/data/types';

const road = (t: string, p: number[], tunnel = false) => ({ t, w: 14, p: new Float32Array(p), tunnel }) as unknown as RoadRec;

it('malovaná silnice končí u ústí tunelu a nepřesáhne na svah nad ním', () => {
  const ends = tunnelEnds([road('trunk', [0, 100, 0, 300], true), road('service', [50, 0, 60, 0], true), road('trunk', [0, 0, 0, 100])]);
  // kulatý konec o poloměru 7 m se tak dotkne právě ústí
  expect(openAxis([0, 0, 0, 60, 0, 100], 14, ends)).toEqual([0, 0, 0, 60, 0, 93]);
  expect(openAxis([0, 100, 0, 97, 0, 0], 14, ends)).toEqual([0, 93, 0, 0]);
  // krátký úsek u samého ústí se nemaluje
  expect(openAxis([0, 99, 0, 100], 14, ends)).toBeNull();
});

it('ostatní silnice zůstávají beze změny, i u průjezdu domem', () => {
  const ends = tunnelEnds([road('service', [50, 0, 60, 0], true)]), p = [40, 0, 50, 0];
  expect(openAxis(p, 4, ends)).toBe(p);
});

it('rychlostní silnice mají asfaltovou krajnici, ulice dlážděný lem', () => {
  for (const t of ['trunk', 'trunk_link', 'motorway']) expect(roadVerge(t)).toMatchObject({ width: 1, mask: 2, material: GROUND_MATERIAL.none });
  for (const t of ['primary', 'residential', 'service']) expect(roadVerge(t)).toMatchObject({ width: 2, mask: 2, material: GROUND_MATERIAL.shoulder });
});
