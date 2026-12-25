import { expect, it, vi } from 'vitest';
import { CooperativeWalkSurface } from '../../src/law/cooperativeSurface';
import type { Collision } from '../../src/world/Collision';

it('pozastaví kolizi do další dávky a hotový výsledek si pamatuje', () => {
  const check = vi.fn(function* () { yield; yield; return true; });
  const surface = new CooperativeWalkSurface({ walkClearSteps: check, groundAt: () => ({ y: 0, water: false }) } as unknown as Collision);
  surface.setDeadline(performance.now() - 1);
  expect(surface.clearAt(1, 2, 0)).toBeUndefined();
  surface.setDeadline(performance.now() + 100);
  expect(surface.clearAt(1, 2, 0)).toBe(true);
  expect(surface.clearAt(1, 2, 0)).toBe(true);
  expect(check).toHaveBeenCalledOnce();
});
