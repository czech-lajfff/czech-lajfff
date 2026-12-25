import { expect, it } from 'vitest';
import { avatarExerciseFor, fitnessEquipmentForSite, fitnessPlacement, fitnessPromptFor, type FitnessSite } from '../../src/city/outdoorFitnessLayout';
import { fitnessSetReps, repetitionDuration } from '../../src/city/outdoorFitnessSet';
import { bodyDims } from '../../src/player/avatarRig';
import { BODIES } from '../../src/people/archetypes';

it('rozloží hrazdu, bradla a lavici podle kotvy a natočení sportoviště', () => {
  const site: FitnessSite = { id: 'way/1', x: 10, z: 20, heading: Math.PI / 2,
    equipment: ['parallelBars', 'fitnessBench'] };
  const [bars, bench] = fitnessEquipmentForSite(site);
  expect(bars).toMatchObject({ kind: 'parallelBars', x: 10, z: 20.9, heading: site.heading });
  expect(bench.x).toBeCloseTo(10.35);
  expect(bench.z).toBeCloseTo(19.1);
  expect(new Set([bars.id, bench.id]).size).toBe(2);
});

it('převádí typ vybavení na správnou animaci i lokalizovanou nabídku', () => {
  expect(avatarExerciseFor('pullupBars')).toBe('pullup');
  expect(avatarExerciseFor('parallelBars')).toBe('dip');
  expect(avatarExerciseFor('fitnessBench')).toBe('bench');
  expect(fitnessPromptFor('parallelBars')).toBe('fitness.dips');
});

it('nevrátí neplatné kotvy ze zdroje', () => {
  expect(fitnessEquipmentForSite({ id: 'bad', x: NaN, z: 0, heading: 0, equipment: ['pullupBars'] })).toEqual([]);
});

it('víceúrovňová hrazda má tři samostatné tyče vedle sebe v různých výškách', () => {
  const bars = fitnessEquipmentForSite({ id: 'node/2', x: 4, z: 8, heading: 0, equipment: ['pullupBars'] });
  expect(bars.map(b => b.barHeight)).toEqual([1.12, 1.66, 2.22]);
  expect(bars.map(b => b.z)).toEqual([7.22, 8, 8.78]);
  expect(new Set(bars.map(b => b.modelZ))).toEqual(new Set([8]));
  expect(new Set(bars.map(b => b.id)).size).toBe(3);
});

it('nástup k hrazdě drží tyč za zády a zrcadlí bezpečný přístup z druhé strany', () => {
  const [bar] = fitnessEquipmentForSite({ id: 'node/3', x: 10, z: 20, heading: 0, equipment: ['pullupBars'] }).slice(-1);
  const dims = bodyDims(BODIES.findIndex(b => b.id === 'man'));
  const front = fitnessPlacement(bar, 0, dims, 1), back = fitnessPlacement(bar, 0, dims, -1);
  expect(front.z).toBeCloseTo(bar.z + 0.18);
  expect(back.z).toBeCloseTo(bar.z - 0.18);
  expect(front.poseRig.gripZ).toBeCloseTo(-0.18);
  expect(back.poseRig.gripZ).toBeCloseTo(-0.18);
  expect(front.poseRig.barY).toBeCloseTo(back.poseRig.barY!);
});

it('počet opakování vychází ze skutečných bodů Síly a energie; poslední opakování zpomalí', () => {
  expect(fitnessSetReps(0, 100)).toBe(3);
  expect(fitnessSetReps(0, 99.9)).toBe(3);
  expect(fitnessSetReps(0, 20)).toBe(1);
  expect(fitnessSetReps(80_000, 100)).toBeGreaterThan(fitnessSetReps(0, 100));
  expect(fitnessSetReps(80_000, 50)).toBeLessThan(fitnessSetReps(80_000, 100));
  expect(fitnessSetReps(80_000, 0)).toBe(0);
  expect(repetitionDuration(0, 4)).toBe(2.4);
  expect(repetitionDuration(3, 4)).toBeGreaterThan(repetitionDuration(0, 4));
});
