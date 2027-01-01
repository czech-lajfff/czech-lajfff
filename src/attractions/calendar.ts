// Kalendáře, otevírací doby a ceníky atrakcí a sezónních eventů (čistá logika, pokrytá unit testy).
// Údaje jsou ověřené z oficiálních zdrojů k 1. 12. 2026, zdroj je u každé položky. Odhady jsou výslovně označené.
import { DISTRICT_VENUES, type DistrictId } from './districtVisitSites';
import { HELICOPTER_VENUES } from './helicopterLogic';
import { RIVER_BEACH_VENUES } from './riverBeachLogic';
import { HOLESOVICE_VENUES, type HolesoviceId } from './holesovice';
import { museumHours, palaceFee } from './catalogMuseums';
import { anezskyHours } from './anezskySchedule';
import { CASEMATES_PRICE, casematesHours } from './casematesSchedule';
import { CASTLE_CIRCUIT_PRICE, SOUTH_TOWER_PRICE, JOSEFOV_PRICE, cathedralHours, southTowerHours, josefovHours } from './catalogVisitHours';
import { t, tIn, loc, getLanguage, fmtDate } from '../i18n';
import { formatKc } from '../core/util';
import { marathonRoadClosedAtMinute } from './marathonLogic';

/** kalendářní den (m = 1–12); wd = den v týdnu 0 neděle … 6 sobota (dopočítá se, když chybí) */
export interface Day { y: number; m: number; d: number; wd?: number }
/** otevřeno od–do v desetinných hodinách (10.5 = 10:30) */
export interface Hours { open: number; close: number; lastEntry?: number }

export const weekday = (day: Day): number => day.wd ?? new Date(day.y, day.m - 1, day.d).getDay();
/** pořadové číslo dne pro porovnávání (yyyymmdd) */
export const ymd = (day: Day): number => day.y * 10000 + day.m * 100 + day.d;
const md = (day: Day): number => day.m * 100 + day.d;
export const inRange = (day: Day, from: Day, to: Day): boolean => ymd(day) >= ymd(from) && ymd(day) <= ymd(to);
export const addDays = (day: Day, n: number): Day => {
  const t = new Date(day.y, day.m - 1, day.d + n);
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() };
};
export const isOpenAt = (h: Hours | null, hour: number): boolean => !!h && hour >= h.open && hour < (h.lastEntry ?? h.close);
/** HH:MM z desetinných hodin */
export const hhmm = (h: number): string => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** poslední neděle v měsíci (přechod na letní / zimní čas) */
const lastSunday = (y: number, m: number): number => { const last = new Date(y, m, 0); return last.getDate() - last.getDay(); };

/** Velikonoční neděle (gregoriánský výpočet, Meeus/Jones/Butcher) */
export function easterSunday(y: number): Day {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return { y, m: month, d: day };
}

const fixedHolidays = new Set([101, 501, 508, 705, 706, 928, 1028, 1117, 1224, 1225, 1226]);
/** Státní a ostatní svátky v ČR; Velký pátek a Velikonoční pondělí jsou pohyblivé. */
export function publicHoliday(day: Day): boolean {
  if (fixedHolidays.has(day.m * 100 + day.d)) return true;
  if (day.m !== 3 && day.m !== 4) return false;
  const easter = easterSunday(day.y);
  return ymd(day) === ymd(addDays(easter, -2)) || ymd(day) === ymd(addDays(easter, 1));
}

export const TRANSPORT_MUSEUM = {
  poi: 4360610699,
  // Návštěvnický vchod z Patočkovy, před jižní stěnou objektu OSM 381951345.
  lat: 50.094079, lon: 14.389733,
  adult: 150,
  source: 'https://muzeum.dpp.cz/kontakt',
} as const;

/** Doložené výjimky pouze na konkrétní data; nepřenášet na další Vánoce. */
export function transportMuseumHours(day: Day): Hours | null {
  // https://muzeum.dpp.cz/kalendar-akci/detail/1108_2437-oteviraci-doba-muzea-mhd-na-prelomu-roku
  switch (ymd(day)) {
    case 20251224: return { open: 9, close: 14 };
    case 20251225: return null;
    case 20251231: return { open: 9, close: 17 };
    case 20260101: return { open: 11, close: 17 };
    case 20261224: return { open: 9, close: 14 };
    case 20261225: return null;
    case 20261231: return { open: 9, close: 17 };
    case 20270101: return { open: 11, close: 17 };
  }
  const wd = weekday(day);
  return wd === 0 || wd === 6 || publicHoliday(day) ? { open: 9, close: 17 } : null;
}

// ---------------------------------------------------------------------------------------------
// Zoo Praha (https://www.zoopraha.cz/navsteva/oteviraci-doba, .../vstupne, ověřeno 1. 12. 2026)
// ---------------------------------------------------------------------------------------------

/** vstupné na pokladně 2026 (online je levnější: 300 / 200 / 850 Kč) */
export const ZOO_PRICES = { adult: 330, child: 250, senior: 150, family: 1000 } as const;

/** otevírací doba Zoo podle měsíce; říjen po přechodu na zimní čas do 16 h; 24. 12. pavilony do 14 h */
export function zooHours(day: Day): Hours {
  const m = day.m;
  let close = m <= 2 ? 16 : m === 3 ? 17 : m <= 5 ? 18 : m <= 8 ? 19 : m === 9 ? 18 : m === 10 ? 17 : 16;
  if (m === 10 && day.d >= lastSunday(day.y, 10)) close = 16;
  // Areál lze opustit později, než zavře hlavní vstup.
  if (m === 12 && day.d === 24) return { open: 9, close: 16, lastEntry: 14 };
  if (m === 7 || m === 8) return { open: 9, close: 21, lastEntry: 19 };
  return { open: 9, close, lastEntry: close - 0.5 };
}

/** Páteční čištění se před svátečním pátkem přesouvá na čtvrtek. */
export function sealionsClosed(day: Day): boolean {
  if (ymd(day) === 20261224) return false; // výslovně oznámený štědrovečerní trénink
  const wd = weekday(day);
  return wd === 5 ? !publicHoliday(day) : wd === 4 && publicHoliday(addDays(day, 1));
}

/** label/where česky, labelEn/whereEn anglicky (zobrazení přes loc()) */
export interface Feeding { time: number; species: string; label: string; labelEn: string; where: string; whereEn: string }

/**
 * Komentovaná krmení. Zimní rozpis 3. 10. 2026 – 28. 3. 2027 platí jen o víkendech
 * (https://www.zoopraha.cz/navsteva/program/komentovana-krmeni-cviceni). Letní rozpis není zveřejněný:
 * ve hře mimo zimní období odhadujeme stejný rozpis denně. Výcvik lachtanů není v zimním rozpisu;
 * na léto (herní odhad červen–srpen) přebíráme režim zveřejněný v létě 2025: 13.30 kromě pátku.
 * https://www.zoopraha.cz/vse-o-zoo/press/tiskove-zpravy/15489-vitej-oslo-v-zoo-praha-zacina-nova-dynastie-lachtanu
 * Samostatně doložená ukázka na Velikonoční pondělí 6. 4. 2026:
 * https://www.zoopraha.cz/aktualne/akce-v-zoo-praha/16085-oslava-velikonoc-v-zoo-praha
 */
const ZOO_FEEDINGS_WINTER: Feeding[] = [
  { time: 10.5, species: 'aardvark', label: 'hrabáči', labelEn: 'aardvarks', where: 'Africký dům', whereEn: 'African House' },
  { time: 11, species: 'penguin', label: 'tučňáci', labelEn: 'penguins', where: 'Pavilon tučňáků', whereEn: 'Penguin Pavilion' },
  { time: 11, species: 'giraffe', label: 'žirafy', labelEn: 'giraffes', where: 'Africký dům', whereEn: 'African House' },
  { time: 11.5, species: 'polarbear', label: 'lední medvědi', labelEn: 'polar bears', where: 'expozice ledních medvědů (za příznivého počasí)', whereEn: 'polar bear exhibit (weather permitting)' },
  { time: 12.5, species: 'horse', label: 'koně Převalského', labelEn: 'Przewalski’s horses', where: 'Gobi', whereEn: 'Gobi' },
  { time: 13, species: 'elephant', label: 'sloni', labelEn: 'elephants', where: 'Údolí slonů (za příznivého počasí)', whereEn: 'Elephant Valley (weather permitting)' },
  { time: 13, species: 'tortoise', label: 'velké želvy', labelEn: 'giant tortoises', where: 'Pavilon velkých želv', whereEn: 'Giant Tortoise Pavilion' },
  { time: 14, species: 'reptile', label: 'plazi', labelEn: 'reptiles', where: 'Pavilon šelem a plazů', whereEn: 'Big Cats and Reptiles Pavilion' },
  { time: 14, species: 'wombat', label: 'vombati', labelEn: 'wombats', where: 'Darwinův kráter', whereEn: 'Darwin Crater' },
  { time: 15, species: 'gorilla', label: 'gorily', labelEn: 'gorillas', where: 'Rezervace Dja', whereEn: 'Dja Reserve' },
  { time: 15.75, species: 'pangolin', label: 'luskouni', labelEn: 'pangolins', where: 'Indonéská džungle', whereEn: 'Indonesian Jungle' },
];

const sealionTraining: Feeding = { time: 13.5, species: 'sealion', label: 'ukázka výcviku lachtanů', labelEn: 'sea lion training demonstration', where: 'expozice lachtanů', whereEn: 'sea lion exhibit' };

export function zooFeedings(day: Day): Feeding[] {
  // Jednorázová ukázka: https://www.zoopraha.cz/navsteva/program/week.listevents/2026/09/25
  if (ymd(day) === 20261224) return [sealionTraining];
  // přesné hranice zimního rozpisu 2026/27, jinak odhad říjen–březen
  const winter = (day.m >= 10 || day.m <= 3) && !(day.y === 2026 && day.m === 10 && day.d < 3) && !(day.y === 2027 && day.m === 3 && day.d > 28);
  const wd = weekday(day);
  if (winter) {
    if (wd !== 0 && wd !== 6) return [];
    const out = [...ZOO_FEEDINGS_WINTER];
    if (wd === 0) out.push({ time: 13.5, species: 'monitor', label: 'varani Salvadoriovi', labelEn: 'crocodile monitors', where: 'Indonéská džungle', whereEn: 'Indonesian Jungle' });
    return out.sort((a, b) => a.time - b.time);
  }
  const out = [...ZOO_FEEDINGS_WINTER];
  if (ymd(day) === 20260406 || (day.m >= 6 && day.m <= 8 && !sealionsClosed(day))) out.push(sealionTraining);
  return out.sort((a, b) => a.time - b.time);
}

/**
 * Sedačková lanová dráha v Zoo (DPP, mimo tarif PID): jízda 40 Kč, děti do 6 let zdarma.
 * Sezóna 20. 3. 2026 – 3. 1. 2027, od 4. 1. 2027 je provoz ukončen (bez uvedeného konce).
 * Zdroje: https://www.zoopraha.cz/navsteva/sluzby-navstevnikum/16-lanova-draha, https://www.dpp.cz/zabava-a-zazitky/lanova-draha-v-zoo
 */
export const CHAIRLIFT_PRICE = 40;
export function chairliftHours(day: Day): Hours | null {
  if (!inRange(day, { y: 2026, m: 3, d: 20 }, { y: 2027, m: 1, d: 3 })) return null;
  const wd = weekday(day), k = md(day);
  if (k >= 1121 && k <= 1220) return wd === 0 || wd === 6 ? { open: 9.5, close: 16 } : null;
  if (k === 1221 || k === 1228) return null;
  if (k === 1224 || k === 1231) return { open: 9.5, close: 14 };
  if (k >= 1222 || day.m === 1) return { open: 9.5, close: 16 };
  if (day.m === 3 || day.m === 4 || day.m === 5 || day.m === 9) return { open: 9.5, close: 18 };
  if (day.m >= 6 && day.m <= 8) return { open: 9.5, close: 19 };
  if (day.m === 10) return { open: 9.5, close: day.d >= 25 ? 16 : 17 };
  return { open: 9.5, close: 16 };
}

// ---------------------------------------------------------------------------------------------
// Další místa: otevírací doby a vstupné
// ---------------------------------------------------------------------------------------------

export type VenueId = DistrictId | HolesoviceId | 'riverBeach' | 'helicopter' | 'casemates' | 'maze' | 'zoo' | 'botanic' | 'fatamorgana' | 'troja' | 'zlata' | 'ntm' | 'strahov' | 'vitkov' | 'lapidarium' | 'planetarium' | 'hydropolis' | 'stromovka' | 'strelecky' | 'observatory' | 'cathedral' | 'southTower' | 'oldNew' | 'spanish' | 'jewishCemetery' | 'jewishMuseum' | 'transportMuseum' | 'anezsky' | 'florenc' | 'veletrzni';

export interface VenueInfo {
  /** Krátké návštěvnické informace pro přehled míst v telefonu. */
  readonly visitorInfo?: string;
  name: string;
  /** plné vstupné v Kč (0 = zdarma) */
  price: number;
  singleEntry?: boolean;
  priceAt?(day: Day, hour: number): number;
  /** co vstupenka zahrnuje (do dialogu); ticketEn anglicky, zobrazení přes loc() */
  ticket: string;
  ticketEn: string;
  hours(day: Day, hour?: number): Hours | null;
  /** proč je zavřeno (dlouhodobě), v jazyce rozhraní */
  closedNote?: (day: Day) => string | null;
  source: string;
}

/** Hydropolis: otevření plánované na jaro 2028, přesné datum nebylo oznámeno; ve hře 1. 4. 2028 (odhad) */
export const HYDROPOLIS_OPENING: Day = { y: 2028, m: 4, d: 1 };

/** Ve dnech s přestávkou vrací aktuální nebo příští interval; po zavření poslední. */
function observatoryHours(day: Day, hour = 0): Hours | null {
  const { y, m, d } = day, wd = weekday(day), weekend = wd === 0 || wd === 6;
  if (y === 2026 && m === 12) {
    if (d === 24 || d === 31) return null;
    if ([23, 25, 28, 29, 30].includes(d)) return { open: 14, close: 20 };
    if (d === 27) return { open: 10, close: 20 };
  }
  if (y === 2027 && m === 1 && d === 1) return { open: 14, close: 20 };
  if (wd === 1 && (m < 6 || m > 9)) return null;
  if (m === 1 || m >= 11) return { open: weekend ? 10 : 18, close: wd === 0 ? 17 : 20 };
  if (m === 2 || m === 3 || m === 10) {
    if (weekend && (wd === 0 || hour < 18)) return { open: 10, close: 18 };
    const open = m === 3 ? 20 : 19;
    return { open, close: open + 2 };
  }
  const summer = m === 7 || m === 8, close = m === 9 ? 18 : 19;
  if (hour < close) return { open: summer ? 11 : weekend ? 10 : m <= 5 ? 15 : 14, close };
  return { open: close + 2, close: close + 4 };
}

/** Otevírací doba Petřínské rozhledny; Prague City Tourism, ověřeno 22. 12. 2026. */
export function petrinTowerHours(day: Day): Hours {
  if (day.y === 2026 && day.m === 12) {
    if (day.d === 24) return { open: 10, close: 15 };
    if (day.d === 25) return { open: 11, close: 18 };
    if (day.d === 26) return { open: 10, close: 19 };
    if (day.d === 31) return { open: 10, close: 16 };
  }
  if (day.y === 2027 && day.m === 1 && day.d === 1) return { open: 11, close: 19 };
  const m = day.m;
  if (m >= 4 && m <= 6) return { open: 9, close: 19.5 };
  if (m === 7 || m === 8) return { open: 9, close: 20.5 };
  if (m === 9) return { open: 9, close: 20 };
  return { open: 10, close: 18 };
}

const castleHoursSource = 'https://www.hrad.cz/cs/prazsky-hrad-pro-navstevniky/oteviraci-doba';
const josefovVenue = (key: 'visit.oldNew' | 'visit.spanish' | 'visit.cemetery'): VenueInfo => ({
  get name() { return t(key); }, price: JOSEFOV_PRICE,
  get ticket() { return tIn('cs', 'visit.josefovTicket'); }, get ticketEn() { return tIn('en', 'visit.josefovTicket'); },
  hours: (day) => josefovHours(day, key === 'visit.oldNew'),
  source: 'https://www.jewishmuseum.cz/informace/navstivte-nas-rozcestnik/oteviraci-doba/',
});

export const VENUES: Record<VenueId, VenueInfo> = {
  ...DISTRICT_VENUES,
  ...HOLESOVICE_VENUES,
  ...RIVER_BEACH_VENUES,
  ...HELICOPTER_VENUES,
  cathedral: {
    get name() { return t('visit.cathedral'); }, price: CASTLE_CIRCUIT_PRICE,
    get ticket() { return tIn('cs', 'visit.castleTicket'); }, get ticketEn() { return tIn('en', 'visit.castleTicket'); },
    hours: cathedralHours, source: castleHoursSource,
  },
  southTower: {
    get name() { return t('visit.southTower'); }, price: SOUTH_TOWER_PRICE,
    get ticket() { return tIn('cs', 'visit.towerTicket'); }, get ticketEn() { return tIn('en', 'visit.towerTicket'); },
    hours: southTowerHours, source: castleHoursSource,
  },
  oldNew: josefovVenue('visit.oldNew'),
  spanish: josefovVenue('visit.spanish'),
  jewishCemetery: josefovVenue('visit.cemetery'),
  jewishMuseum: {
    get name() { return t('visit.jewishMuseum'); },
    get visitorInfo() { return t('visit.jewishMuseumInfo', { price: formatKc(JOSEFOV_PRICE) }); },
    price: JOSEFOV_PRICE,
    get ticket() { return tIn('cs', 'visit.josefovTicket'); },
    get ticketEn() { return tIn('en', 'visit.josefovTicket'); },
    hours: (day) => josefovHours(day),
    source: 'https://www.jewishmuseum.cz/informace/navstivte-nas-rozcestnik/oteviraci-doba/',
  },
  maze: {
    get name() { return t('maze.name'); }, price: 150,
    get ticket() { return tIn('cs', 'maze.ticket'); }, get ticketEn() { return tIn('en', 'maze.ticket'); },
    priceAt(day, hour) {
      const open = this.hours(day)!.open;
      return hour >= open && hour < open + 1 && md(day) !== 1225 && md(day) !== 101 ? this.price / 2 : this.price;
    },
    hours: ({ y, m, d }) => {
      if (y === 2026 && m === 12) {
        if (d === 24 || d === 31) return { open: 10, close: d === 24 ? 15 : 16 };
        if (d === 25 || d === 26) return { open: d === 25 ? 11 : 10, close: d === 25 ? 18 : 19 };
      }
      if (y === 2027 && m === 1 && d === 1) return { open: 11, close: 19 };
      return m >= 4 && m <= 9 ? { open: 9, close: m <= 6 ? 19 : 19.5 } : { open: 10, close: 18 };
    },
    source: 'https://prague.eu/cs/objevujte/zrcadlove-bludiste-na-petrine',
  },
  zoo: {
    name: 'Zoo Praha', price: ZOO_PRICES.adult, ticket: 'Celodenní vstupenka do Zoo Praha (dospělý)', ticketEn: 'Prague Zoo day ticket (adult)',
    hours: zooHours, source: 'https://www.zoopraha.cz/navsteva/vstupne',
  },
  botanic: {
    // nový ceník od 3. 11. 2026; jedna vstupenka platí pro venkovní expozice i Fata Morganu
    name: 'Botanická zahrada Praha', price: 240, ticket: 'Denní vstupenka (venkovní expozice + skleník Fata Morgana)', ticketEn: 'Day ticket (outdoor exhibits + Fata Morgana greenhouse)',
    hours: (day) => {
      if (day.y === 2026 && day.m === 12) {
        if (day.d === 24 || day.d === 31) return { open: 9, close: 14 };
        if (day.d === 25) return { open: 9, close: 16 };
      }
      const summer = day.m >= 3 && day.m <= 10;
      // výstava Křišťálová zahrada 27. 11. 2026 – 14. 2. 2027: čt–ne do 21 h
      const wd = weekday(day);
      if (inRange(day, { y: 2026, m: 11, d: 27 }, { y: 2027, m: 2, d: 14 }) && (wd === 0 || wd >= 4)) return { open: 9, close: 21 };
      return { open: 9, close: summer ? 19 : 16 };
    },
    source: 'https://www.botanicka.cz/pro-navstevniky/zakladni-informace/oteviraci-doba.html',
  },
  fatamorgana: {
    name: 'Skleník Fata Morgana', price: 240, ticket: 'Denní vstupenka Botanické zahrady (platí i pro skleník)', ticketEn: 'Botanical Garden day ticket (also valid for the greenhouse)',
    hours: (day) => {
      // Vánoční rozpis 2026/27: 24. a 31. 12. 9–14, 25. 12. a 1. 1. 2027 9–16 (botanicka.cz, ověřeno 22. 12. 2026).
      if (day.y === 2026 && day.m === 12 && (day.d === 24 || day.d === 31))
        return { open: 9, close: 14, lastEntry: 13.5 };
      if (weekday(day) === 1) return null;
      const close = day.m >= 3 && day.m <= 10 ? 19 : 16;
      return { open: 9, close, lastEntry: close - 0.5 };
    },
    source: 'https://www.botanicka.cz/pro-navstevniky/zakladni-informace/oteviraci-doba.html',
  },
  troja: {
    // sezóna 1. 4. – 29. 10. 2026; mimo sezónu zámek zavřený (zahrada zdarma)
    name: 'Trojský zámek', price: 200, ticket: 'Vstupné do zámku (GHMP)', ticketEn: 'Château admission (Prague City Gallery)',
    hours: (day) => {
      const wd = weekday(day);
      const inSeason = day.y === 2026 ? inRange(day, { y: 2026, m: 4, d: 1 }, { y: 2026, m: 10, d: 29 }) : md(day) >= 401 && md(day) <= 1031;
      if (!inSeason || wd === 1) return null;
      return { open: wd === 5 ? 13 : 10, close: 18 };
    },
    closedNote: (day) => (day.m >= 11 || day.m <= 3 ? loc('Zámek je mimo sezónu zavřený (sezóna duben–říjen). Zahrada je přístupná zdarma.', 'The château is closed out of season (the season runs April–October). The garden is open free of charge.') : null),
    source: 'https://www.ghmp.cz/en/opening-hours-and-admission/ghmp-zamek-troja/',
  },
  zlata: {
    // Zlatá ulička je jen v Hlavním okruhu Pražského hradu (katedrála, Starý královský palác, bazilika sv. Jiří, Zlatá ulička)
    name: 'Zlatá ulička', price: CASTLE_CIRCUIT_PRICE,
    get ticket() { return tIn('cs', 'visit.castleTicket'); }, get ticketEn() { return tIn('en', 'visit.castleTicket'); },
    hours: (day) => (day.m === 12 && day.d === 24 ? null : { open: 9, close: 17 }),
    source: castleHoursSource,
  },
  ntm: {
    name: 'Národní technické muzeum', price: 330, ticket: 'Vstupné do NTM (ceník V.01.2026)', ticketEn: 'NTM admission (price list V.01.2026)',
    hours: (day) => {
      // Vánoční rozpis hlavní budovy na Letné, nikoli každoroční výjimky.
      switch (ymd(day)) {
        case 20261224: return null;
        case 20261225: case 20270101: return { open: 11, close: 18 };
        case 20261228: return { open: 9, close: 18 };
        case 20261231: return { open: 9, close: 16 };
        default: return weekday(day) === 1 ? null : { open: 9, close: 18 };
      }
    },
    source: 'https://www.ntm.cz/pro-navstevniky/prehled-vstupneho',
  },
  casemates: {
    get name() { return t('cas.name'); }, price: CASEMATES_PRICE, ticket: 'Prohlídka s průvodcem', ticketEn: 'Guided tour',
    hours: casematesHours, source: 'https://praha-vysehrad.cz/cs/prohlidky/vysehradske-podzemi/kasematy-ke-gorlici/',
  },
  strahov: {
    // do sálů se nevstupuje, Teologický i Filozofický sál se pozorují ode dveří
    name: 'Strahovská knihovna', price: 220, ticket: 'Prohlídka knihovny (pohled do sálů z chodby)', ticketEn: 'Library tour (halls viewed from the corridor)',
    hours: (day) => {
      const k = md(day);
      if (k === 1224 || k === 1225 || ymd(day) === 20270328) return null;
      if (k === 1231) return { open: 9, close: 12 };
      if (k === 101) return { open: 12, close: 17, lastEntry: 16.5 };
      return { open: 9, close: 17, lastEntry: 16.5 };
    },
    source: 'https://www.strahovskyklaster.cz/en/for-visitors',
  },
  vitkov: {
    name: 'Národní památník na Vítkově', price: 0, ticket: 'Vstup zdarma (Vojenský historický ústav)', ticketEn: 'Free admission (Military History Institute)',
    hours: (day) => {
      // VHÚ: 24., 25., 26. a 31. 12. 2026 a 1. 1. 2027 zavřeno; běžně út–ne 10–18.
      if ((day.y === 2026 && day.m === 12 && [24, 25, 26, 31].includes(day.d)) ||
          (day.y === 2027 && day.m === 1 && day.d === 1) || weekday(day) === 1) return null;
      return { open: 10, close: 18, lastEntry: 17.5 };
    },
    source: 'https://www.vhu.cz/narodni-pamatnik-na-vitkove-s-hrobem-neznameho-vojina/',
  },
  lapidarium: {
    name: 'Lapidárium Národního muzea', price: 70, ticket: 'Vstupné (v době provozu)', ticketEn: 'Admission (when open)',
    hours: () => null,
    closedNote: () => loc('Lapidárium je zavřené z technických důvodů do odvolání.', 'The Lapidarium is closed for technical reasons until further notice.'),
    source: 'https://www.nm.cz/en/visit-us/buildings/lapidarium-of-the-national-museum',
  },
  observatory: {
    get name() { return t('obs.name'); }, price: 120,
    get ticket() { return tIn('cs', 'obs.ticket'); }, get ticketEn() { return tIn('en', 'obs.ticket'); },
    hours: observatoryHours, source: 'https://www.planetum.cz/stefanikova-hvezdarna/oteviraci-doba/',
  },
  planetarium: {
    name: 'Planetárium Praha', price: 299, ticket: 'Vstupenka na pořad v sále s hvězdnou oblohou', ticketEn: 'Ticket for a show under the star dome',
    hours: (day) => {
      // Vánoční výjimky 2026/27: Planetum, ověřeno 22. 12. 2026.
      if (day.y === 2026 && day.m === 12) {
        if (day.d === 24 || day.d === 31) return null;
        if (day.d === 25) return { open: 13, close: 20.5 };
        if (day.d === 28 || day.d === 29 || day.d === 30) return { open: 10.5, close: 20.5 };
      }
      if (day.y === 2027 && day.m === 1 && day.d === 1) return { open: 13, close: 20.5 };
      const wd = weekday(day);
      return wd === 1 ? null : wd === 0 || wd === 6 ? { open: 10.5, close: 20.5 } : { open: 8.5, close: 20.5 };
    },
    source: 'https://www.planetum.cz/planetarium-praha/oteviraci-doba/',
  },
  hydropolis: {
    name: 'Hydropolis', price: 250, ticket: 'Vstupné do Hydropolis (cena zatím neoznámena, jen odhad)', ticketEn: 'Hydropolis admission (price not yet announced, estimate only)',
    hours: (day) => (ymd(day) >= ymd(HYDROPOLIS_OPENING) && weekday(day) !== 1 ? { open: 10, close: 18 } : null),
    closedNote: (day) => (ymd(day) < ymd(HYDROPOLIS_OPENING) ? t('attr.hydropolisConstruction') : null),
    source: 'https://www.hydropolis.cz/faqs',
  },
  strelecky: {
    get visitorInfo() { return t('park.strelecky.info'); },
    get name() { return t('park.strelecky'); }, price: 0,
    get ticket() { return tIn('cs', 'park.strelecky.ticket'); }, get ticketEn() { return tIn('en', 'park.strelecky.ticket'); },
    hours: ({ m }) => ({ open: 6, close: m >= 4 && m <= 10 ? 23 : 20 }),
    source: 'https://prague.eu/cs/objevujte/strelecky-ostrov/',
  },
  stromovka: {
    name: 'Stromovka (Královská obora)', price: 0, ticket: 'Volně přístupný park', ticketEn: 'Public park, free entry',
    hours: () => ({ open: 0, close: 24 }),
    source: 'https://praha.eu/web/portalzp/w/the_royal_game_preserve_kralovska_obora_1_1742163',
  },
  transportMuseum: {
    get name() { return t('mhdMuseum.name'); }, price: TRANSPORT_MUSEUM.adult,
    get ticket() { return tIn('cs', 'mhdMuseum.ticket'); }, get ticketEn() { return tIn('en', 'mhdMuseum.ticket'); },
    hours: transportMuseumHours, source: TRANSPORT_MUSEUM.source,
  },
  anezsky: {
    get name() { return t('anezh.name'); }, price: 250, singleEntry: true,
    get ticket() { return tIn('cs', 'anezh.ticket'); }, get ticketEn() { return tIn('en', 'anezh.ticket'); },
    hours: anezskyHours,
    source: 'https://www.ngprague.cz/o-nas/budovy/klaster-sv-anezky-ceske',
  },
  florenc: {
    get name() { return t('museum.florenc'); }, price: 0,
    get ticket() { return tIn('cs', 'museum.free'); }, get ticketEn() { return tIn('en', 'museum.free'); },
    hours: day => museumHours('florenc', day, weekday(day)),
    source: 'https://www.muzeumprahy.cz/objekty/hlavni-budova-muzea-prahy-1',
  },
  veletrzni: {
    get name() { return t('museum.veletrzni'); }, price: 250, singleEntry: true,
    get ticket() { return tIn('cs', 'museum.collections'); }, get ticketEn() { return tIn('en', 'museum.collections'); },
    hours: day => museumHours('veletrzni', day, weekday(day)),
    priceAt: day => palaceFee(day, weekday(day)),
    source: 'https://www.ngprague.cz/o-nas/budovy/veletrzni-palac',
  },
};

/** den a měsíc v jazyce rozhraní (cs „8. 12.“, en „8 Dec“) */
export const fmtDay = (d: Day): string => (getLanguage() === 'cs' ? `${d.d}. ${d.m}.` : fmtDate(new Date(d.y, d.m - 1, d.d), { day: 'numeric', month: 'short' }));

/** nejbližší otevření zavřeného místa do dvou týdnů (text „v 9:00“, „zítra v 9:00“, „8. 12. v 9:00“), jinak null */
export function nextOpening(hours: (day: Day, hour?: number) => Hours | null, day: Day, hour: number): string | null {
  for (let n = 0; n <= 14; n++) {
    const d = addDays(day, n), h = hours(d, n ? 0 : hour);
    if (!h || (n === 0 && hour >= h.open)) continue;
    const time = hhmm(h.open);
    return n === 0 ? t('attr.when.today', { time }) : n === 1 ? t('attr.when.tomorrow', { time }) : t('attr.when.day', { day: fmtDay(d), time });
  }
  return null;
}

/** stav místa pro dialog u vchodu (text v jazyce rozhraní) */
export function venueStatus(id: VenueId, day: Day, hour: number): { open: boolean; text: string } {
  const v = VENUES[id];
  const note = v.closedNote?.(day);
  const h = v.hours(day, hour);
  const next = nextOpening(v.hours, day, hour);
  const reopens = next ? ` ${t('attr.reopens', { when: next })}` : '';
  if (!h) return { open: false, text: note ?? t('attr.closedToday', { name: v.name }) + reopens };
  if (isOpenAt(h, hour)) {
    const range = { from: hhmm(h.open), to: hhmm(h.close) };
    return { open: true, text: h.lastEntry && h.lastEntry < h.close ? t('attr.openNowLast', { ...range, last: hhmm(h.lastEntry) }) : t('attr.openNow', range) };
  }
  if (h.lastEntry !== undefined && hour >= h.lastEntry && hour < h.close) return { open: false, text: t('visit.pastLastEntry', { last: hhmm(h.lastEntry) }) + reopens };
  return { open: false, text: hour < h.open ? t('attr.opensAt', { time: hhmm(h.open) }) : t('attr.closedAlready', { from: hhmm(h.open), to: hhmm(h.close) }) + reopens };
}

// ---------------------------------------------------------------------------------------------
// Sezónní eventy
// ---------------------------------------------------------------------------------------------

/**
 * Matějská pouť na Výstavišti. 2026: 21. 2. – 19. 4. (Kudy z nudy, Novinky, CNN Prima).
 * Ročník 2027 nebyl k 1. 12. 2026 oznámen: odhad = sobota na nebo před svátkem sv. Matěje (24. 2.) + 57 dní
 * (pravidlo sedí na rok 2026). Pondělí zavřeno kromě Velikonočního pondělí. Víkendy a svátky 10–22 h, vstup 30 Kč;
 * ostatní út–pá 13–21 h zdarma (https://www.matejskapout.cz/kudy-k-nam/).
 */
const MATEJSKA_KNOWN: Record<number, [Day, Day]> = {
  2026: [{ y: 2026, m: 2, d: 21 }, { y: 2026, m: 4, d: 19 }],
};
export function matejskaRange(y: number): { from: Day; to: Day; estimated: boolean } {
  const known = MATEJSKA_KNOWN[y];
  if (known) return { from: known[0], to: known[1], estimated: false };
  const feast = new Date(y, 1, 24);
  const from: Day = { y, m: 2, d: 24 - ((feast.getDay() + 1) % 7) };
  return { from, to: addDays(from, 57), estimated: true };
}
export function matejskaHours(day: Day): (Hours & { entry: number }) | null {
  const r = matejskaRange(day.y);
  if (!inRange(day, r.from, r.to)) return null;
  const wd = weekday(day);
  if (wd === 0 || wd === 6 || publicHoliday(day)) {
    return { open: 10, close: 22, entry: 30 };
  }
  return wd === 1 ? null : { open: 13, close: 21, entry: 0 };
}

/**
 * Signal Festival: 2026 15.–18. 10. (https://www.signalfestival.com, https://www.praha1.cz/?p=211144).
 * Ročník 2027 oznámen 19. 10. 2026 (14.–17. 10.). Pro další roky odhad = třetí čtvrtek v říjnu až neděle. Projekce 19.00–24.00 (https://www.signalfestival.com/en/faq/).
 */
const SIGNAL_KNOWN: Record<number, [Day, Day]> = {
  2026: [{ y: 2026, m: 10, d: 15 }, { y: 2026, m: 10, d: 18 }],
  2027: [{ y: 2027, m: 10, d: 14 }, { y: 2027, m: 10, d: 17 }],
};
export function signalRange(y: number): { from: Day; to: Day; estimated: boolean } {
  const known = SIGNAL_KNOWN[y];
  if (known) return { from: known[0], to: known[1], estimated: false };
  const first = new Date(y, 9, 1).getDay();
  const thursday = 1 + ((4 - first + 7) % 7) + 14;
  return { from: { y, m: 10, d: thursday }, to: { y, m: 10, d: thursday + 3 }, estimated: true };
}
export const signalActive = (day: Day, hour: number): boolean => {
  const r = signalRange(day.y);
  return inRange(day, r.from, r.to) && hour >= 19 && hour < 24;
};

/** Pražský maraton: ročník 2026 se běžel v neděli 3. května (https://www.runczech.com/en/events/vodafone-prague-marathon-2026).
 * Hlavní závod v roce 2027 je 2. května (https://www.runczech.com/en/events/vodafone-prague-marathon-2027/races/vodafone-prague-marathon).
 * Další termíny, které pořadatel zatím neoznámil, odhadujeme jako první neděli v květnu; v telefonu se takový termín
 * výslovně označí jako odhad. */
const MARATHON_KNOWN: Record<number, Day> = {
  2026: { y: 2026, m: 5, d: 3 },
  2027: { y: 2027, m: 5, d: 2 },
};

export function marathonDate(y: number): { day: Day; estimated: boolean } {
  const known = MARATHON_KNOWN[y];
  if (known) return { day: known, estimated: false };
  const first = new Date(y, 4, 1);
  return { day: { y, m: 5, d: 1 + ((7 - first.getDay()) % 7) }, estimated: true };
}

/** Závodní koridor podle vlastního modelu tempa prvního a posledního běžce (marathonLogic.ts).
 * Silnici uzavíráme deset minut před prvním průběhem a uvolníme pět minut po posledním. */
export function marathonRoadClosed(day: Day, hour: number, courseKm: number): boolean {
  const race = marathonDate(day.y).day;
  if (ymd(day) !== ymd(race)) return false;
  return marathonRoadClosedAtMinute(hour * 60, courseKm);
}

/** Viditelná událost a přístupná divácká místa; rozpis trati se postupně vyklízí s posledními běžci. */
export function marathonEventOn(day: Day, hour: number): boolean {
  const race = marathonDate(day.y).day;
  return ymd(day) === ymd(race) && hour >= 7.5 && hour < 15.1;
}

/** Vánoční trhy na Staroměstském náměstí: sezóna 28. 11.–6. 1., sváteční hodiny 2026/27 (Prague City Tourism, ověřeno 22. 12. 2026). */
export function christmasMarketHours(day: Day): Hours | null {
  const season = (day.m === 11 && day.d >= 28) || day.m === 12 || (day.m === 1 && day.d <= 6);
  if (!season) return null;
  if (day.y === 2026 && day.m === 12) {
    if (day.d === 24) return { open: 10, close: 14 };
    if (day.d === 25 || day.d === 26) return { open: 12, close: 22 };
  }
  return { open: 10, close: 22 };
}

/** Začnou trhy do týdne? Kdo má simulaci otevřenou přes půlnoc na 28. 11., potřebuje je mít připravené už při načtení. */
export const christmasMarketSoon = (day: Day): boolean => day.m === 11 && day.d >= 21 && day.d < 28;

/**
 * Silvestr: město oficiální ohňostroj nepořádá (naposledy 1. 1. 2019, od 2020 bez náhrady).
 * OZV hl. m. Prahy č. 12/2026 (účinná od 8. 7. 2026) zakazuje zábavní pyrotechniku F2 a vyšší celoročně a bez výjimky
 * v Praze 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 13, 15, 20 a v dalších menších částech (mj. Troja). Ve zbytku města
 * platí výjimka 31. 12. 17:00 – 1. 1. 2:00, ne však v památkové rezervaci a do 50 m od vodních toků.
 * Ve hře: davy na mostech a náměstích a odpočet o půlnoci; od půlnoci na přání vlastníka velký ohňostroj z Letné
 * (fireworkShow.ts), ačkoli ho ve skutečnosti město nepořádá. Soukromé ohňostroje jsou dál na obzoru (Praha 4).
 */
export function newYearPhase(day: Day, hour: number): 'none' | 'crowds' | 'midnight' {
  const eve = day.m === 12 && day.d === 31, ny = day.m === 1 && day.d === 1;
  if (ny && hour < 0.5) return 'midnight';
  if (eve && hour >= 22) return 'crowds';
  if (ny && hour < 2) return 'crowds';
  return 'none';
}
/** soukromé ohňostroje (výjimka z OZV mimo zakázané části) */
export const privateFireworksAllowed = (day: Day, hour: number): boolean => (day.m === 12 && day.d === 31 && hour >= 17) || (day.m === 1 && day.d === 1 && hour < 2);

/**
 * Křižíkova fontána: pravidelná show (Magická fontána) skončila v srpnu 2025, v roce 2026 se nehraje.
 * Fontána je funkční a pronajímá se na akce (https://navystavisti.cz/grounds/krizikova-fontana, iROZHLAS 2024).
 * Ve hře si ji hráč může pronajmout na soukromou večerní show (po setmění).
 */
export const FOUNTAIN_RENT = 5000;
export const fountainRegularShow = (day: Day): boolean => day.y <= 2025 && day.m >= 4 && day.m <= 10 && ymd(day) <= 20250831;
export const fountainRentable = (hour: number, night: boolean): boolean => night && hour >= 17 && hour < 23.5;

// Dva jednorázově doložené termíny; název pořadu, účinkující ani skladby nepřebíráme.
// Modelový opakovaný program níže není skutečným kalendářem žádné z těchto síní.
// Zdroje doložených termínů:
// Rudolfinum (18. 12., Dvořákova síň, 19.30–21.00, 90 min s přestávkou):
// https://www.rudolfinum.cz/en/event/35524-czech-philharmonic-simon-rattle/
// Obecní dům (19. 12. ve 20.00, Smetanova síň; délka v herním modelu 90 min):
// https://www.obecnidum.cz/en/program/3802/
export type ConcertVenue = 'rudolfinum' | 'smetana';
export interface ConcertSlot {
  venue: ConcertVenue;
  date: number;
  start: number;
  duration: number;
  price: number;
  /** Rozpětí doložených vstupenek pro anonymní modelový program; účtuje se jeho dolní hranice. */
  priceRange?: ConcertPriceRange;
}
export interface ConcertPriceRange { min: number; max: number }

export const CONCERT_SCHEDULE: readonly ConcertSlot[] = [
  { venue: 'rudolfinum', date: 20261218, start: 19.5 * 3600, duration: 90, price: 390 },
  { venue: 'smetana', date: 20261219, start: 20 * 3600, duration: 90, price: 390 },
];

/**
 * Rozpětí odpovídají zveřejněným cenám srovnatelných abonentních koncertů 2026/27:
 * Rudolfinum 550–1 800 Kč, Smetanova síň 500–1 200 Kč.
 * V herním nákupu se účtuje vždy dolní hranice, žádná cena se nelosuje.
 */
const MODEL_CONCERT_PRICE_RANGE: Readonly<Record<ConcertVenue, ConcertPriceRange>> = {
  rudolfinum: { min: 550, max: 1800 },
  smetana: { min: 500, max: 1200 },
};

/** Modelovaný běžný program: září–červen, červenec a srpen jsou letní přestávka. */
export const CONCERT_MODEL_SUMMER_BREAK = { from: { m: 7, d: 1 }, through: { m: 8, d: 31 } } as const;
const MODEL_CONCERT_START = 19.5 * 3600;
const MODEL_CONCERT_DURATION = 90;
const MODEL_WEEKDAYS: Readonly<Record<ConcertVenue, readonly number[]>> = {
  // Rudolfinum: hlavní večerní cykly mívají středa–pátek v 19.30.
  rudolfinum: [3, 4, 5],
  // Smetanova síň: abonentní cykly FOK mívají středa–čtvrtek v 19.30.
  smetana: [3, 4],
};

function validCalendarDay(day: Day): boolean {
  if (!Number.isInteger(day.y) || !Number.isInteger(day.m) || !Number.isInteger(day.d)) return false;
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d));
  return date.getUTCFullYear() === day.y && date.getUTCMonth() + 1 === day.m && date.getUTCDate() === day.d;
}

/**
 * Pravidelný, výslovně modelový pořad podle data. Nečte hodiny, náhodu ani skutečný kalendář;
 * časy jsou pražské místní časy, takže přechod letního času jejich hodnotu neposune.
 * Na 24. 12. je model pouze ve Smetanově síni (15.00, 17.00); na Silvestra a 1. 1. jsou zvláštní
 * odpolední a večerní časy v obou sálech. Na 30. 6. a 1. 9. připadá modelová závěrečná
 * a zahajovací repríza, aby prázdné období nepřesáhlo vlastní červencovou a srpnovou pauzu.
 */
export function modelConcertSchedule(day: Day): ConcertSlot[] {
  if (!validCalendarDay(day) || (day.m === 7 || day.m === 8)) return [];

  const date = ymd(day);
  const slot = (venue: ConcertVenue, start: number): ConcertSlot => ({
    venue, date, start, duration: MODEL_CONCERT_DURATION,
    price: MODEL_CONCERT_PRICE_RANGE[venue].min,
    priceRange: { ...MODEL_CONCERT_PRICE_RANGE[venue] },
  });

  if (day.m === 12 && day.d === 24) return [slot('smetana', 15 * 3600), slot('smetana', 17 * 3600)];
  if (day.m === 12 && day.d === 31) return [
    slot('rudolfinum', 15 * 3600), slot('smetana', 16 * 3600), slot('smetana', 19 * 3600),
  ];
  if (day.m === 1 && day.d === 1) return [
    slot('rudolfinum', 15 * 3600), slot('rudolfinum', 20 * 3600),
    slot('smetana', 15 * 3600), slot('smetana', 19.5 * 3600),
  ];

  const weekdayUtc = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
  const slots: ConcertSlot[] = [];
  for (const venue of ['rudolfinum', 'smetana'] as const) {
    if (MODEL_WEEKDAYS[venue].includes(weekdayUtc)) slots.push(slot(venue, MODEL_CONCERT_START));
    // Modelový okraj sezóny drží nejdelší výpadek na přesné délce letní přestávky.
    if ((day.m === 6 && day.d === 30 || day.m === 9 && day.d === 1) &&
        !slots.some(existing => existing.venue === venue)) slots.push(slot(venue, MODEL_CONCERT_START));
  }
  return slots;
}
