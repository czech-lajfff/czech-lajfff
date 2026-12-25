import type { PitchRec } from '../../src/data/types';

type Tags = Record<string, string>;
type Bounds = Omit<PitchRec, 'sport'>;

export function pitchRect(p: number[]): Bounds | null;
export function groundPitch(tags: Tags): boolean;
export function fitPitch(tags: Tags, p: number[], holes?: ArrayLike<number>[]): (Bounds & { sport: PitchRec['sport'] | 'table_tennis' }) | null;
export function pitchObstacles(roads: { p: ArrayLike<number>; w: number; tunnel?: 1; bridge?: 1 }[],
  buildings: { p: ArrayLike<number>; holes?: ArrayLike<number>[]; minH?: number }[]): (pitch: Bounds) => boolean;
