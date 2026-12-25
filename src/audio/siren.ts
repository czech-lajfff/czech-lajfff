// Čistá logika sirény IZS (bez WebAudio): tóny podle druhu vozidla, Dopplerův jev a útlum vzdáleností.

import type { EmergencyKind } from '../vehicles/models';

/** rychlost zvuku ve vzduchu (m/s) */
const SOUND_SPEED = 343;

/**
 * Kmitočet sirény v čase t (s): sanitka dvoutónová (střídání po 0,6 s), hasiči pomalé houkání (stoupá a klesá
 * za 4 s), policie rychlé „jódlování“ (stoupavý tón 3× za s). Obecné tóny, ne nahrávka konkrétní sirény.
 */
export function sirenFreq(kind: EmergencyKind, t: number): number {
  if (kind === 'ambulance') return (Math.floor(t / 0.6) & 1) === 0 ? 466 : 622;
  if (kind === 'fire') { const p = (t / 4) % 1; return 520 + 760 * (0.5 - 0.5 * Math.cos(p * 2 * Math.PI)); }
  const p = (t * 3) % 1;
  return 650 + 750 * Math.sqrt(p);
}

/**
 * Dopplerův poměr kmitočtů: vSrc = rychlost zdroje směrem k posluchači, vLis = rychlost posluchače směrem ke zdroji
 * (m/s, kladné = přibližování). Omezeno na rozumný rozsah (rychlé letadlo, skok kamery).
 */
export function dopplerFactor(vSrc: number, vLis: number): number {
  const s = Math.max(-80, Math.min(80, vSrc)), l = Math.max(-80, Math.min(80, vLis));
  return (SOUND_SPEED + l) / (SOUND_SPEED - s);
}

/** hlasitost sirény ve vzdálenosti d (m) před hlasitostí efektů; za `far` m ticho */
export function sirenGain(d: number, base = 0.16, far = 450): number {
  if (d >= far) return 0;
  const fade = d > far - 100 ? (far - d) / 100 : 1;
  return (base * fade) / (1 + d / 25);
}
