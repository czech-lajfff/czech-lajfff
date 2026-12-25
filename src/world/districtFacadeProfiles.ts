// Ruční typologický vzorek existujících obrysů. Podklady, data snímků a adresy:
// docs/visuals/charakter-ctvrti.md. Výběr se nešíří na další parcely v lokalitě.
import type { BandFacadeProfile } from './modernFacadeProfile';

const historicalFront = new Set([49323226, 49323233, 49323234, 49323235, 49323240]);
const nekvasilovaSlabs = new Set([49341159, 49341163]);
const marketHall = 24399965;

const SLAB: BandFacadeProfile = {
  code: 3, kind: 'panel', color: '#b5b4ac',
  bands: { bay: 3.25, lowerHeight: 3.4, lowerRows: 1, upperRows: 7, lowerGlass: [0.24, 0.62], upperGlass: [0.30, 0.80], pier: 0.075, minUpperBay: 1.2, infill: 0.75 },
};
const MASONRY_HALL: BandFacadeProfile = {
  code: 4, color: '#d8bc92',
  bands: { bay: 4.25, lowerHeight: 4.2, lowerRows: 1, upperRows: 1, lowerGlass: [0.31, 0.72], upperGlass: [0.29, 0.78], pier: 0.32, minUpperBay: 1.7, infill: 0.94 },
  pierColor: [0.36, 0.14, 0.08],
};
export const DISTRICT_BAND_PROFILES = [SLAB, MASONRY_HALL] as const;

export function districtBandProfile(id: number | undefined): BandFacadeProfile | undefined {
  if (id === marketHall) return MASONRY_HALL;
  return id !== undefined && nekvasilovaSlabs.has(id) ? SLAB : undefined;
}

export function isLetnaHistoricalFront(id: number): boolean {
  return historicalFront.has(id);
}

/** Nízké sedlo haly v původním obrysu. Skutečná značka střechy má před odhadem přednost. */
export function districtHallRoofRise(b: { id: number; h: number; p: ArrayLike<number>; roof?: string; holes?: ArrayLike<unknown> }): number {
  return b.id === marketHall && !b.roof && b.p.length === 8 && !b.holes?.length && b.h > 6 ? Math.min(3.2, b.h * 0.35) : 0;
}
