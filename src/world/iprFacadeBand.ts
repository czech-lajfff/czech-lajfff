import { bayCount, FLOOR_H, floorCount, MIN_WINDOW_WALL, snapFacade, STREET_FLAG } from './facade';

// Buildings.ts: nadpraží končí ve 3,12 m, parter ve 3,6 m. Řez leží v omítce.
export const FACADE_CUT = 3.2;

/** Posun počátku jediného patra na úroveň nejvyššího prahu průčelí.
 * Pouze pokud snížení okapu vyřadilo část dříve souvislé řady os.
 * Přízemí včetně ostění si ponechá původní souřadnice i sklon. */
export function iprFacadeRise(length: number, oldHeight: number, height: number, pack0: number, pack1: number): number {
  if (length < MIN_WINDOW_WALL || height >= oldHeight || floorCount(oldHeight) !== 1) return 0;
  // Stejný čtvrtmetrový krok jako při rozbalení aFac.w ve vertex shaderu.
  const a = Math.max(0, Math.floor(-pack0 / STREET_FLAG)) / 4;
  const b = Math.max(0, Math.floor(-pack1 / STREET_FLAG)) / 4;
  const high = Math.max(a, b), low = Math.min(a, b);
  const bays = bayCount(length);
  if (high === low || bays < 2) return 0;
  // První a poslední osa. Bez jistoty o původní řadě nic nedoplňovat.
  const inset = (high - low) / (2 * bays);
  const clearance = (h: number) => FLOOR_H + 0.70 * Math.min(snapFacade(h) - FLOOR_H, 3.9) / FLOOR_H - 3.6;
  if (high - inset > clearance(oldHeight) || high - inset <= clearance(height) || low + inset > clearance(height)) return 0;
  // Řez ještě pod stínem starého parapetu, po posunu zůstane i celý nový parapet nad parterem.
  const room = snapFacade(height - high) - FLOOR_H;
  if (FACADE_CUT + high >= FLOOR_H + 0.48 * (snapFacade(height) - FLOOR_H) / FLOOR_H ||
      FLOOR_H + 0.48 * room / FLOOR_H <= 3.6) return 0;
  return high;
}
