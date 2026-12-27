import { preparedTest } from '../lib/preparedTest';
// Otevírací doba obchodů mimo potraviny: výběr z OSM, svátky a shoda dveří s výlohami.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { groceryStatus, parseHours } from '../../src/activities/groceryHours';
import { readShopOpenings, type ShopOpeningsData } from '../../src/data/shopOpenings';
import { openingText } from '../../src/activities/openingText';
import { setLanguage } from '../../src/i18n';
import { readShops, shopOpen } from '../../src/world/ultra/shopKinds';
import { openRooms, shopNow } from '../../src/world/shopHours';
import { roomShops } from '../../src/world/shopRooms';
import { shopTiles } from '../../tools/shop-room-hours';
import ROOM_LINES from '../../src/data/shopHours.json';
import { buildOpenings } from '../../tools/lib/shop-openings.mjs';

const day = (y: number, m: number, d: number) => ({ y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() });
const file = JSON.parse(readFileSync('public/data/shop-openings.json', 'utf8')) as ShopOpeningsData;

it('bere jen obchody z dlaždic s čitelným údajem, potraviny a názvy vynechá', () => {
  const shop = (id: number, opening_hours?: string, kind = 'books') => ({ id, type: 'node', tags: { shop: kind, name: 'Jméno', opening_hours } });
  const { data, unread } = buildOpenings(
    [shop(30, 'Mo-Fr 09:00-18:00'), shop(10, 'Mo-Su 10:00-21:00', 'mall'), shop(20, '"po dohodě"'), shop(40, '24/7'), shop(50), shop(60, '24/7')],
    [10, 20, 30, 40, 50].map(id => ({ id, k: 'shop' })), new Set([40]), '2026-12-01', text => !!parseHours(text));
  expect(data).toEqual({ version: 1, snapshot: '2026-12-01', hours: ['Mo-Fr 09:00-18:00', 'Mo-Su 10:00-21:00'], ids: [10, 20], at: [1, 0], ban: [0] });
  expect(unread).toEqual(['"po dohodě"']);
  expect(readShopOpenings(data).get(30)).toMatchObject({ hours: 'Mo-Fr 09:00-18:00', holidayBan: false });
});

it('kavárny, restaurace a hospody bere podle druhu z dlaždic, bez svátečního zákazu', () => {
  const food = (id: number, amenity: string) => ({ id, type: 'node', tags: { amenity, name: 'Jméno', opening_hours: 'Mo-Su 11:00-01:00' } });
  const { data } = buildOpenings([food(1, 'cafe'), food(2, 'bar'), food(3, 'bank'), food(4, 'pub'), food(5, 'restaurant'), food(6, 'fast_food'), food(7, 'cinema')],
    ['cafe', 'bar', 'bank', 'pub', 'restaurant', 'fast_food', 'cafe'].map((k, i) => ({ id: i + 1, k })), new Set(), '2026-12-01', text => !!parseHours(text));
  expect([...readShopOpenings(data).keys()]).toEqual([1, 2, 4, 5, 6]);
  expect(data.ban).toEqual([]);
});

const doorText = (hours: string | null, type: string, d: ReturnType<typeof day>, h: number): string =>
  openingText(groceryStatus(hours === null ? undefined : { hours, holidayBan: false, sundayHolidays: true }, d, h * 3600, type), Date.UTC(d.y, d.m - 1, d.d) / 1000 + h * 3600);

it('dveře ve svátek: údaj PH platí, bez něj i u odhadu upozorní', () => {
  const week = 'Mo-Su 11:00-22:00';
  for (const d of [day(2026, 12, 24), day(2026, 12, 25), day(2026, 12, 26), day(2027, 1, 1)]) {
    expect(doorText(week, 'restaurant', d, 15)).toBe('ve svátek může být zavřeno');
    expect(doorText(null, 'restaurant', d, 15)).toBe('ve svátek může být zavřeno');
    expect(doorText(null, 'shop', d, 15)).toBe('ve svátek může být zavřeno');
    expect(doorText(week + '; PH 12:00-18:00', 'cafe', d, 15)).toBe('otevřeno do 18:00');
    expect(doorText(week + '; PH off', 'cafe', d, 15)).toMatch(/^zavřeno, otevírá/);
    expect(doorText('24/7', 'pub', d, 15)).toBe('otevřeno nonstop');
  }
  expect(doorText(week, 'restaurant', day(2026, 12, 23), 15)).toBe('otevřeno do 22:00');
  expect(doorText(null, 'restaurant', day(2026, 12, 23), 15)).toBe('obvykle otevřeno do 23:00');
});

it('zavřené dveře upozorní, když se příště otevírá ve svátek', () => {
  expect(doorText('Mo-Su 11:00-22:00', 'pub', day(2026, 12, 31), 23)).toBe('zavřeno, otevírá zítra v 11:00, ve svátek nemusí');
  expect(doorText('Mo-Fr 11:00-22:00; PH off', 'pub', day(2026, 12, 25), 12)).toMatch(/^zavřeno, otevírá 28\. 12\./);
  setLanguage('en');
  try {
    expect(doorText(null, 'cafe', day(2026, 12, 25), 12)).toBe('may be closed for the public holiday');
    expect(doorText(null, 'cafe', day(2026, 12, 25), 5)).toMatch(/^closed, opens .*, may stay shut for the public holiday$/);
  } finally { setLanguage('cs'); }
});

it('o svátku platí neděle, obchodní dům má zákaz prodeje', () => {
  const books = { hours: 'Mo-Fr 09:00-18:00; Su 10:00-16:00', holidayBan: false, sundayHolidays: true } as const;
  expect(groceryStatus(books, day(2026, 12, 25), 12 * 3600).status).toMatchObject({ open: true }); // pátek 25. 12.
  expect(groceryStatus(books, day(2026, 12, 25), 17 * 3600).status).toMatchObject({ open: false });
  expect(groceryStatus({ ...books, hours: 'Mo-Fr 09:00-18:00' }, day(2026, 12, 25), 12 * 3600).status).toMatchObject({ open: false });
  expect(groceryStatus({ ...books, holidayBan: true }, day(2026, 12, 25), 12 * 3600, 'mall').status).toMatchObject({ open: false, reason: 'retailHoliday' });
});

it('vydaná data: všechny zápisy se přečtou a dveře se shodnou s výlohami', () => {
  const shops = readShopOpenings(file), windows = readShops(JSON.parse(readFileSync('public/data/ultra/shops.json', 'utf8')));
  expect(shops.size).toBeGreaterThan(6000);
  expect(file.hours.filter(h => !parseHours(h))).toEqual([]);
  let same = 0, all = 0;
  // uprostřed otevírací doby a hluboko po zavření: výlohy mají zavření zaokrouhlené na hodinu a otevření podle druhu
  for (const [d, h] of [[day(2026, 6, 17), 13], [day(2026, 6, 17), 23.5], [day(2026, 6, 21), 13], [day(2026, 12, 25), 13]] as const)
    for (const [id, shop] of shops) {
      const w = windows.get(id);
      if (!w) continue;
      all++;
      if (groceryStatus(shop, d, h * 3600).status.open === shopOpen(w, shopNow(h, d))) same++;
    }
  expect(all).toBeGreaterThan(10_000);
  expect(same / all).toBeGreaterThan(0.95);
});

preparedTest('bez Ultra svítí výloha po zavření dveří večer v průměru nejvýš čtvrt hodiny denně', 3, function* () {
  const shops = readShopOpenings(file);
  let known = 0, late = 0;
  const tiles = [...shopTiles()];
  yield;
  for (const [index, { key, pois }] of tiles.entries()) {
    if (index === Math.floor(tiles.length / 3) || index === Math.floor(2 * tiles.length / 3)) yield;
    const line = (ROOM_LINES as Record<string, string>)[key] ?? '';
    pois.filter((p) => roomShops([p]).length).forEach((p, i) => {
      const shop = shops.get(p.id);
      if (!shop) return;
      known++;
      for (const [d, days] of [[day(2026, 6, 17), 5], [day(2026, 6, 20), 1], [day(2026, 6, 21), 1]] as const) for (let h = 16.25; h < 24; h += 0.5)
        if ((openRooms(shopNow(h, d)) >> parseInt(line[i], 16)) & 1 && !groceryStatus(shop, d, h * 3600).status.open) late += days / 7 * 30;
    });
  }
  expect(known).toBeGreaterThan(5000);
  expect(late / known).toBeLessThan(15);
});
