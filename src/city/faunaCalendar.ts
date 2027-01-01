// Viditelná aktivita na typickém stanovišti, ne odhad absolutní populace. Podklady: docs/FAUNA.md.
export interface FaunaConditions {
  month: number; // 0 = leden, jako gameCalendar
  day: number;
  hour: number;
  elevation: number; // stupně
  temp: number; // °C
  rain: number; snow: number; // intenzita 0–1
  wind: number; // m/s
}
const unit = (v: number) => Math.min(1, Math.max(0, v));
export const lightAt = (elevation: number) => unit((elevation + 5) / 12);
const fairAt = (rain: number, snow: number, wind: number) =>
  (1 - 0.8 * unit(rain)) * (1 - 0.65 * unit(snow)) * (1 - 0.45 * unit(wind / 15));
const pigeonAt = (light: number, fair: number) => (0.06 + light * 0.94) * fair;

/** Úzká cesta pro vykreslovač: nepočítá tah a počasí ostatních druhů každý snímek. */
export function pigeonActivity(elevation: number, rain: number, snow: number, wind: number) {
  return pigeonAt(lightAt(elevation), fairAt(rain, snow, wind));
}

const PARK_SEASON = [0.30, 0.35, 0.60, 1, 1, 0.85, 0.70, 0.60, 0.55, 0.45, 0.35, 0.30];

/** Herní intenzita zpívajících a aktivně se krmících pěvců, ne počet přezimujících ptáků. */
export function parkBirdActivity(month: number, daylight: number, rain: number, snow: number, windMs: number) {
  const spring = PARK_SEASON[month];
  return spring * daylight * (1 - unit(rain)) * fairAt(0, snow, windMs);
}

export type FaunaActivity = ReturnType<typeof faunaCalendar>;

export function faunaCalendar(c: FaunaConditions) {
  const daylight = lightAt(c.elevation), fair = fairAt(c.rain, c.snow, c.wind);
  const airborne = daylight * fair * (1 - unit(c.rain * 1.5)) * (1 - unit(c.snow * 2)) * unit((c.temp + 2) / 15);
  // Plynulé náběhy a doběhy tahu v rámci měsíců (desetinný měsíc).
  const m = c.month + (c.day - 1) / 31;
  const season = (start: number, peak: number, endPeak: number, end: number) =>
    unit((m - start) / (peak - start)) * unit((end - m) / (end - endPeak));
  const winter = 1 - season(2, 3.5, 8.5, 10);
  const water = (0.65 + 0.35 * daylight) * (0.85 + 0.15 * fair);
  // Odpolední návrat před soumrakem, nikoli ranní průlet při stejné výšce Slunce.
  const winterFlock = 1 - season(2, 2 + 15/31, 9 + 14/31, 10);
  const localReturn = c.hour >= 12 ? unit((8 - c.elevation) / 5) : 0;
  const localFlock = winterFlock * unit((c.elevation + 4) / 5) * fair;
  // Dálkový přelet nad Bubenčí začíná dříve než lokální návrat od krmiště.
  const roostFlight = winterFlock * fair * (c.hour > 12 ? 1 : 0)
    * unit((12 - c.elevation) / 8) * unit((c.elevation + 4) / 4);
  const roost = daylight * fair;
  // Návrhové profily dalších etap (nikoli sčítání): venčení ráno/večer, noční savci a teplomilný hmyz.
  const dusk = unit(1 - Math.abs(c.elevation + 2) / 10);
  const walking = Math.max(unit(1 - Math.abs(c.hour - 7) / 3), unit(1 - Math.abs(c.hour - 18) / 4));
  const insects = c.month >= 3 && c.month <= 8 && c.rain === 0 && c.snow === 0
    ? unit((c.temp - 12) / 8) * unit((8 - c.wind) / 5) : 0;
  const summer = c.month >= 5 && c.month <= 7 ? insects : 0;
  const flowers = insects * unit(c.elevation / 8);
  // Social wasps peak from late August to early September and forage around sugary drinks.
  const waspSeason = season(7.45, 7.8, 8.08, 8.7);
  const wasp = c.rain === 0 && c.snow === 0
    ? waspSeason * unit((c.temp - 14) / 8) * unit((8 - c.wind) / 5) * unit(c.elevation / 8)
    : 0;
  // Fireflies are documented in Prague; adults glow mainly from mid-June through late July.
  // Peak activity is about half an hour after sunset (roughly −5° solar elevation in summer).
  const fireflySeason = season(5.45, 5.78, 6.15, 7.0);
  const fireflyDusk = unit(1 - Math.abs(c.elevation + 5) / 5);
  const firefly = c.rain === 0 && c.snow === 0
    ? fireflySeason * fireflyDusk * unit((c.temp - 12) / 8) * unit((8 - c.wind) / 5)
    : 0;
  const songbirds = parkBirdActivity(c.month, daylight, c.rain, c.snow, c.wind);
  return {
    birdsong: songbirds, parkBirds: songbirds,
    corvidFeeding: localFlock * (1 - localReturn), corvidFlying: localFlock * localReturn,
    bat: (1 - daylight) * season(2, 4, 8, 10) * unit((c.temp - 5) / 10) * fair,
    pigeon: pigeonAt(daylight, fair),
    mallard: water * (0.55 + 0.45 * winter), swan: water * (0.35 + 0.65 * winter),
    coot: water * (0.25 + 0.75 * winter), gull: water * (0.08 + 0.92 * winter), /* racci po setmění nocují na vodě */ gullFlight: unit(daylight * 3), cormorant: water * winter,
    swift: airborne * (c.month >= 4 && c.month <= 6 ? 1 : 0) * (c.hour >= 17 ? 1 : 0.75),
    houseMartin: airborne * season(3.55, 4.55, 7.7, 9.5), swallow: airborne * season(3.1, 4, 7.9, 9),
    dog: (.35 + .65 * walking) * (.5 + .5 * fair), cat: (.18 + .44 * (1 - daylight) + .38 * dusk * (c.hour >= 12 ? 1 : .45)) * fair,
    kestrel: daylight * fair, blackbird: daylight * fair, sparrow: songbirds, greatTit: songbirds,
    nutria: (.6 + .4 * dusk) * (.75 + .25 * fair),
    hedgehog: (1 - daylight) * season(2, 3, 8.5, 10) * unit((c.temp - 4) / 8) * fair,
    bee: flowers, butterfly: flowers, wasp, firefly,
    midge: c.hour >= 12 ? summer * dusk : 0, moth: summer * unit(-c.elevation / 6),
    roostFlight,
    rook: (0.12 + 0.88 * winterFlock) * roost, jackdaw: (0.35 + 0.65 * winterFlock) * roost,
    squirrel: daylight * fair * (.6 + .4 * walking),
  };
}
