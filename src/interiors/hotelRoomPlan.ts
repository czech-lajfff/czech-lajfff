import type { Stars } from '../activities/lodgingLogic';

/** Approximate room-class floor plan, in metres. */
export interface HotelRoomPlan {
  width: number;
  depth: number;
  ceiling: number;
  bedWidth: number;
  desk: boolean;
  nightstands: 1 | 2;
  lounge: 'none' | 'armchair' | 'sofa';
  minibar: boolean;
  doubleVanity: boolean;
}

export function hotelRoomPlan(stars: Stars): HotelRoomPlan {
  switch (stars) {
    case 2: return { width: 5.2, depth: 5.4, ceiling: 2.8, bedWidth: 1.4, desk: false, nightstands: 1, lounge: 'none', minibar: false, doubleVanity: false };
    case 3: return { width: 5.8, depth: 5.8, ceiling: 2.9, bedWidth: 1.6, desk: true, nightstands: 2, lounge: 'none', minibar: false, doubleVanity: false };
    case 4: return { width: 6.6, depth: 6.2, ceiling: 3.0, bedWidth: 1.8, desk: true, nightstands: 2, lounge: 'armchair', minibar: true, doubleVanity: false };
    case 5: return { width: 8.0, depth: 7.2, ceiling: 3.2, bedWidth: 2.0, desk: true, nightstands: 2, lounge: 'sofa', minibar: true, doubleVanity: true };
  }
}
