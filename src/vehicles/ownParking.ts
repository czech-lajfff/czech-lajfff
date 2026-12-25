import { pragueOffset } from '../core/GameTime';
import { initialParkingZones, loadParkingZones, type ParkingZones } from './parkingZonesLoader';
import { pointInRing } from '../core/util';

let zones: ParkingZones | null = initialParkingZones;
let pending: Promise<ParkingZones> | null = zones ? Promise.resolve(zones) : null;

export const parkingZonesReady = (): boolean => zones !== null;

export function ensureParkingZones(): Promise<ParkingZones> {
  if (zones) return Promise.resolve(zones);
  if (!pending) {
    pending = loadParkingZones().then((loaded) => {
      zones = loaded;
      return loaded;
    }).catch((err) => {
      pending = null;
      throw err;
    });
  }
  return pending;
}

// Dotaz jen při odstavení vozu, nikoli ve smyčce snímku.
export const blueZone = (x: number, z: number): boolean => zones ? zones.rings.some(r => pointInRing(x, z, r)) : false;
export function parkingZone(x: number, z: number) {
  if (!zones) return;
  if (blueZone(x, z)) return 'blue';
  if (zones.mixed.some(r => pointInRing(x, z, r))) return 'mixed';
}
export type Zone = NonNullable<ReturnType<typeof parkingZone>>;
export const HOUR_PRICE = { blue: 80, mixed: 40 }, NOTICE = 750;
const HOUR = 3600, DAY = 24 * HOUR;
/** Kumulativní počet zpoplatněných sekund místního času: denně kromě 6–8 h. */
function metered(s: number, zone: Zone): number {
  const d = Math.floor(s / DAY), h = s - d * DAY;
  if (zone === 'mixed') return d * 16 * HOUR + Math.max(0, h - 8 * HOUR);
  return d * 22 * HOUR + Math.min(h, 6 * HOUR) + Math.max(0, h - 8 * HOUR);
}
export function parkingDue(since: number, now: number, ticket: boolean, zone: Zone = 'blue'): boolean {
  if (now <= since) return false;
  if (now - since > 2 * DAY) return true;
  const startOffset = pragueOffset(since * 1000) / 1000, endOffset = pragueOffset(now * 1000) / 1000;
  // Změna pražského času nastává v noci: v modré zóně je placená,
  // ve smíšené leží celá ve volném úseku.
  const paid = metered(now + endOffset, zone) - metered(since + startOffset, zone)
    - (zone === 'blue' ? endOffset - startOffset : 0);
  return paid > (ticket ? HOUR : 180);
}
