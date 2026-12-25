// Hodiny výloh společné všem úrovním: čas pro shader a otevírací doby bez Ultra. Ultra má hodiny každé provozovny, ostatní
// úrovně k ní nejbližší z šestnácti (src/data/shopHours.json, tools/shop-room-hours.ts).
import { isCzechHoliday, retailBanFrom, type OpeningDay } from '../activities/openingHours';

/** čas pro shader: hodina (po půlnoci do 5 h patří ještě k předchozímu dni) a den 0 = všední, 1 = sobota, 2 = neděle a svátek */
export function shopClock(hour: number, today: OpeningDay): [hour: number, day: 0 | 1 | 2] {
  const late = hour < 5, date = new Date(Date.UTC(today.y, today.m - 1, today.d - (late ? 1 : 0)));
  const wd = isCzechHoliday({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }) ? 0 : date.getUTCDay();
  return [late ? hour + 24 : hour, wd === 6 ? 1 : wd === 0 ? 2 : 0];
}

/** Čas pro výlohy: ke dni se přičte 4, když velké prodejny (`ban`) nesmějí prodávat, stejně jako u dveří (groceryHours.ts). */
export function shopNow(hour: number, today: OpeningDay): [hour: number, day: number] {
  const [at, day] = shopClock(hour, today), from = retailBanFrom(today);
  return [at, from !== null && hour >= from ? day + 4 : day];
}

export type Hours = readonly [from: number, to: number] | null;
/** Druh výlohy (pořadí ROOM v shopRooms.ts) a otevírací doba ve všední den, v sobotu a v neděli či svátek; 24+ = po půlnoci. */
export interface RoomHours { room: number; days: readonly [Hours, Hours, Hours]; /** velká prodejna se zákazem prodeje o svátcích */ ban?: true }
const daily = (from: number, to: number): RoomHours['days'] => [[from, to], [from, to], [from, to]];
/** Číslo = kód v datech i v shaderu, nejvýš 16. Doby jsou vybrané ze skutečných tak, aby zavřená provozovna večer co nejméně svítila
 *  (tools/shop-room-hours.ts); změna znamená ten skript znovu spustit. */
export const ROOM_HOURS: readonly RoomHours[] = [
  { room: 0, days: [[9, 19], [9, 13], null] }, // obchod
  { room: 0, days: [[10, 19], [10, 18], [10, 18]] }, // oblečení, dárky
  { room: 0, days: daily(10, 20) }, // obchod otevřený celý týden
  { room: 0, days: daily(7, 22) }, // večerka
  { room: 0, days: [null, null, null] }, // prázdný výklad
  { room: 1, days: [[8, 17], null, null] }, // bistro a jídelna
  { room: 1, days: daily(8, 20) }, // kavárna
  { room: 1, days: daily(11, 22) }, // restaurace
  { room: 0, days: daily(7, 21), ban: true }, // supermarket a obchodní dům
  { room: 1, days: daily(11, 23) },
  { room: 2, days: daily(16, 22) }, // hospoda
  { room: 0, days: [[9, 18], null, null] }, // malý obchod
  { room: 2, days: [[16, 25], [16, 26], [16, 26]] }, // bar a hospoda bez známé doby
  { room: 3, days: [[8, 18], null, null] }, // lékárna
  { room: 0, days: [[9, 17], null, null] },
  { room: 4, days: [[9, 17], null, null] }, // služby
];
/** bity otevřených výloh: doba + 16 · zpoždění (část podniků má o 12 minut déle, ať ulice nezhasne naráz) */
export function openRooms([hour, day]: readonly [number, number]): number {
  let mask = 0;
  ROOM_HOURS.forEach(({ days, ban }, i) => {
    const at = day >= 4 && ban ? null : days[day % 4];
    if (!at) return;
    if (hour >= at[0] && hour < at[1]) mask |= 1 << i;
    if (hour >= at[0] - 0.2 && hour < at[1] + 0.2) mask |= 1 << (i + 16);
  });
  return mask;
}
