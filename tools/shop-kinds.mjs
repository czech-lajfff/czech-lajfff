// Druh a zavírací doba provozoven pro výklady Ultra: data-raw/osm.json + POI v dlaždicích → public/data/ultra/shops.json (ODbL).
// Bez názvů a značek. Spuštění: node tools/shop-kinds.mjs [cesta k osm.json]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decodeTile } from '../src/data/worldCodec.mjs';

// čísla druhů a obvyklé hodiny odpovídají src/world/ultra/shopKinds.ts (hlídá tests/unit/shopKinds.test.ts)
const GROUPS = {
  1: 'convenience supermarket bakery butcher deli greengrocer grocery cheese confectionery pastry seafood dairy frozen_food health_food farm food spices tea coffee chocolate kiosk ice_cream pasta honey',
  2: 'clothes shoes bag fabric tailor second_hand boutique leather baby_goods sewing fashion_accessories wool charity',
  5: 'chemist medical_supply optician hearing_aids herbalist nutrition_supplements perfumery cosmetics',
  6: 'books stationery newsagent copyshop music musical_instrument games video art frame collector',
  7: 'florist garden_centre',
  8: 'hairdresser beauty massage tattoo hairdresser_supply',
  9: 'travel_agency estate_agent insurance ticket money_lender pawnbroker lottery bookmaker laundry dry_cleaning funeral_directors locksmith storage_rental outpost',
  10: 'vacant',
  11: 'alcohol wine beverages',
  12: 'gift jewelry antiques watches toys houseware tobacco e-cigarette cannabis religion party craft pet erotic candles model',
  13: 'electronics mobile_phone computer bicycle hardware car_parts sports outdoor photo paint doityourself electrical car motorcycle car_repair radiotechnics appliance hifi tyres trade fishing hunting ski vacuum_cleaner',
  14: 'furniture bed kitchen interior_decoration doors lighting carpet curtain bathroom_furnishing flooring tiles household_linen window_blind fireplace',
};
const BY_SHOP = new Map(Object.entries(GROUPS).flatMap(([kind, list]) => list.split(' ').map((s) => [s, Number(kind)])));
const BY_AMENITY = { restaurant: 3, fast_food: 3, food_court: 3, pub: 4, bar: 4, cafe: 15, bank: 9, pharmacy: 5 };
export const USUAL = [[6, 1, 0], [8, 8, 1], [7, 6, 1], [11, 11, 1], [13, 14, 1], [6, 1, 0], [6, 1, 0], [6, 5, 1], [7, 1, 0], [5, 0, 0], [0, 0, 0], [8, 8, 1], [7, 6, 1], [6, 1, 0], [6, 1, 0], [8, 8, 1]];

export function shopKind(tags) {
  if (tags.amenity in BY_AMENITY) return BY_AMENITY[tags.amenity];
  if (tags.shop === 'mall' || tags.shop === 'department_store') return 2;
  return BY_SHOP.get(tags.shop) ?? 0;
}

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
/** dny pravidla; null = nerozumím mu */
function daysOf(text) {
  const out = new Set();
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'PH' || part === 'SH') continue;
    const [a, b = a] = part.split('-').map((d) => DAYS.indexOf(d.trim()));
    if (a < 0 || b < 0) return null;
    for (let i = a; ; i = (i + 1) % 7) { out.add(i); if (i === b) break; }
  }
  return out;
}

/** zavírací kód (0 zavřeno, 1–14 = 13–26 h zaokrouhleno nahoru, 15 nonstop) pro středu, sobotu a neděli; null = nečitelné */
export function closing(hours) {
  const text = hours.trim();
  if (text === '24/7') return [15, 15, 15];
  const week = Array(7).fill(0);
  let any = false;
  // pravidla dělí středník, nebo čárka za časem
  for (const rule of text.replace(/(\d|off|closed)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH))/g, '$1;').split(';').map((s) => s.trim()).filter(Boolean)) {
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)[\s,-]*)*)\s*:?\s*(.*)$/.exec(rule);
    const days = m[1].trim() ? daysOf(m[1].trim().replace(/[,-]$/, '')) : new Set(DAYS.keys());
    if (!days) return null;
    if (/^(off|closed)$/.test(m[2])) { for (const d of days) week[d] = 0; any = true; continue; }
    const spans = m[2].split(',').map((s) => /^(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)\+?$/.exec(s.trim()));
    if (!m[2] || spans.some((s) => !s)) return null;
    let end = 0;
    for (const [, h0, m0, h1, m1] of spans) { let e = h1 * 1 + m1 / 60; if (e <= h0 * 1 + m0 / 60) e += 24; end = Math.max(end, e); }
    const whole = spans.some(([, h0, , h1]) => Number(h0) === 0 && Number(h1) === 24);
    for (const d of days) week[d] = whole ? 15 : Math.max(1, Math.min(14, Math.ceil(end) - 12));
    any = true;
  }
  return any ? [week[2], week[5], week[6]] : null;
}

/** druh 4 b, všední den 4 b, sobota 4 b, neděle 1 b, sváteční zákaz 1 b; `grocery` = potraviny z groceries.json: bez údaje mají odhad dveří 7–22 */
export function shopCode(tags, grocery) {
  const kind = shopKind(tags), read = kind === 10 ? null : tags.opening_hours && closing(tags.opening_hours);
  let [week, sat, sun] = read || (grocery ? [10, 10, 10] : USUAL[kind]);
  // neděle má vlastní jen „otevřeno“, hodina platí ze soboty; kdo má otevřeno jen v neděli, dostane i sobotu
  if (sun && !sat) sat = sun;
  return kind | (week << 4) | (sat << 8) | (sun ? 4096 : 0) | (grocery?.ban || tags.shop === 'mall' || tags.shop === 'department_store' ? 8192 : 0);
}

export function buildShops(elements, wanted, groceries = new Map()) {
  const codes = new Map();
  for (const e of elements) {
    if (!e.tags || !wanted.has(e.id) || !(e.tags.shop || e.tags.amenity in BY_AMENITY)) continue;
    if (!codes.has(e.id) || e.type === 'node') codes.set(e.id, shopCode(e.tags, groceries.get(e.id)));
  }
  const ids = [...codes.keys()].sort((a, b) => a - b);
  return { ids: ids.map((id, i) => id - (ids[i - 1] ?? 0)), codes: ids.map((id) => codes.get(id)) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ?? 'data-raw/osm.json', world = 'public/data/world', kinds = new Set(['shop', 'mall', ...Object.keys(BY_AMENITY)]), wanted = new Set();
  for (const f of readdirSync(world)) if (/^t_.*\.bin$/.test(f)) for (const p of decodeTile(readFileSync(`${world}/${f}`)).pois) if (kinds.has(p.k)) wanted.add(p.id);
  const { elements } = JSON.parse(readFileSync(raw, 'utf8')), groceries = new Map(JSON.parse(readFileSync('public/data/groceries.json', 'utf8')).shops.map(([id, , , kind]) => [id, { ban: kind === 1 }]));
  const file = buildShops(elements, wanted, groceries);
  mkdirSync('public/data/ultra', { recursive: true });
  writeFileSync('public/data/ultra/shops.json', JSON.stringify(file) + '\n');
  const hours = elements.filter((e) => wanted.has(e.id) && e.tags?.opening_hours), read = hours.filter((e) => closing(e.tags.opening_hours)).length;
  console.log(`${file.ids.length} z ${wanted.size} provozoven, otevírací doba přečtena u ${read} z ${hours.length}, druhy: ${Array.from({ length: 16 }, (_, k) => file.codes.filter((c) => (c & 15) === k).length).join(' ')}`);
}
