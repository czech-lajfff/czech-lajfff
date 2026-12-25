// Otevírací doba výloh bez Ultra: public/data/ultra/shops.json + POI v dlaždicích → src/data/shopHours.json (ODbL).
// Každá provozovna dostane nejbližší z ROOM_HOURS svého druhu. Spuštění: npx vite-node tools/shop-room-hours.ts
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { PoiRec } from '../src/data/types';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { ROOM_HOURS, type Hours } from '../src/world/shopHours';
import { roomShops } from '../src/world/shopRooms';
import { OPENS, readShops, SHOP_KIND, type ShopInfo, type ShopTable } from '../src/world/ultra/shopKinds';

export const WORLD = 'public/data/world';
/** skutečná doba provozovny ve stejném tvaru jako ROOM_HOURS */
export function realHours(s: ShopInfo): [Hours, Hours, Hours] {
  const day = (code: number): Hours => code === 0 || s.kind === SHOP_KIND.empty ? null : code === 15 ? [5, 29] : [OPENS[s.kind], 12 + code];
  return [day(s.week), day(s.sat), s.sun ? day(s.sat) : null];
}
/** Rozdíl dvou dob za týden: hodina, kdy zavřená provozovna svítí, je dvakrát horší než tma v otevřené; do 16 h je světlo ve výloze málo vidět. */
export function hoursGap(shown: readonly Hours[], real: readonly Hours[]): number {
  let gap = 0;
  for (let day = 0; day < 3; day++) for (let h = 6; h < 27; h += 0.5) {
    const [a, b] = [shown[day], real[day]].map((x) => !!x && h >= x[0] && h < x[1]);
    if (a !== b) gap += (a ? 2 : 1) * (h < 16 ? 0.25 : 1) * (day ? 1 : 5);
  }
  return gap;
}
/** doba stejného druhu místnosti, která je skutečné nejblíž */
export function nearestHours(room: number, real: readonly Hours[], ban = false): number {
  let best = -1, least = Infinity;
  ROOM_HOURS.forEach((h, i) => {
    const gap = h.room === room && !!h.ban === ban ? hoursGap(h.days, real) : Infinity;
    if (gap < least) { least = gap; best = i; }
  });
  return best;
}
export function tileLine(pois: readonly PoiRec[], table: ShopTable): string {
  const own = pois.filter((p) => roomShops([p]).length);
  return own.map((p) => {
    const plain = roomShops([p])[0].hours, info = table.get(p.id);
    return (info ? nearestHours(ROOM_HOURS[plain].room, realHours(info), info.ban) : plain).toString(16);
  }).join('');
}
export function* shopTiles(): Generator<{ key: string; pois: readonly PoiRec[] }> {
  for (const f of readdirSync(WORLD).filter((name) => /^t_.*\.bin$/.test(name)).sort()) {
    const t = decodeTile(readFileSync(`${WORLD}/${f}`));
    yield { key: `${t.tx},${t.tz}`, pois: t.pois };
  }
}
export const loadShops = (): ShopTable => readShops(JSON.parse(readFileSync('public/data/ultra/shops.json', 'utf8')));

if (!process.env.VITEST) {
  const table = loadShops(), out: Record<string, string> = {};
  for (const { key, pois } of shopTiles()) { const line = tileLine(pois, table); if (line) out[key] = line; }
  writeFileSync('src/data/shopHours.json', JSON.stringify(out) + '\n');
}
