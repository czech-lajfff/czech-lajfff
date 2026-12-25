/** Kamera za lodí nebo plavcem pod mostem: deska je pro ni strop, ne zem. Výšky v metrech, vzdálenosti od těla ke kameře. */

/** Odstup obrazu od podhledu: půl výšky blízké roviny a rezerva. */
const ROOM = 0.25;
/** Před mostem i za ním kamera klesá a stoupá s tímto sklonem, začne o LEAD dřív. */
const SLOPE = 0.7, SLOW = 0.2, LEAD = 0.5;
/** Kam až před tělo a za kameru se most hledá. */
export const DECK_REACH = 6;

export interface DeckView { eye: number; camera: number; reach: number }

/**
 * Výška bodu pohledu a kamery tak, aby spojnice mezi nimi prošla pod mostem a neklesla pod `min` (hladina a odstup).
 * `soffit(s)` vrací podhled mostu ve vzdálenosti `s` za tělem (záporná před ním), nebo undefined.
 * Kde se kamera mezi vodu a most nevejde, zkrátí se dosah před most.
 */
export function underDeck(eye: number, camera: number, reach: number, min: number, soffit: (s: number) => number | undefined): DeckView {
  const step = Math.max(0.25, (reach + 2 * DECK_REACH) / 80), caps: [number, number][] = [];
  const add = (s: number) => {
    const under = soffit(s);
    if (under === undefined) return true;
    if (under - ROOM < min) {
      if (s > 1.5) reach = Math.min(reach, s - 0.5);
      return s <= 1.5;
    }
    caps.push([s, under - ROOM]);
    return true;
  };
  for (let s = -DECK_REACH; s <= reach + DECK_REACH; s += step) if (!add(s)) break;
  const rise = (distance: number) => Math.max(0, distance - LEAD) * SLOPE;
  for (const [s, cap] of caps) {
    // Jakmile tělo vjede pod okraj, musí být pod ním i kamera, proto klesá zároveň s bodem pohledu už před mostem.
    if (s <= 0) { eye = Math.min(eye, cap + rise(-s)); camera = Math.min(camera, cap + rise(-s)); }
    else {
      // Za mostem se bod pohledu zvedá pomalu, jinak by kamera pod ním musela skokem k hladině.
      eye = Math.min(eye, cap + Math.max(0, Math.min(s, reach) - LEAD) * SLOW + rise(s - reach));
      if (s >= reach) camera = Math.min(camera, cap + rise(s - reach));
    }
  }
  for (const [s, cap] of caps) {
    if (s <= 0 || s >= reach) continue;
    const k = s / reach;
    if (eye + (camera - eye) * k <= cap) continue;
    camera = Math.min(camera, Math.max(min, eye + (cap - eye) / k));
    eye = Math.min(eye, (cap - camera * k) / (1 - k));
  }
  return { eye, camera, reach };
}
