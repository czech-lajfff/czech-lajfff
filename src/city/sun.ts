// Poloha Slunce nad Prahou (Meeus, Astronomical Algorithms, kap. 25, nižší přesnost: chyba setiny stupně) a pražský čas
// (SEČ/SELČ). Východy a západy souhlasí s tabulkami U.S. Naval Observatory na minutu (tests/unit/city.test.ts).
const LAT = 50.0875;
const LON = 14.4213;
const RAD = Math.PI / 180;

/** posun pražského času vůči UTC v hodinách: SELČ od poslední neděle v březnu do poslední neděle v říjnu */
export function pragueUtcOffset(year: number, month: number, day: number, hourLocal = 12): number {
  const lastSunday = (m: number) => {
    const d = new Date(Date.UTC(year, m + 1, 0));
    return d.getUTCDate() - d.getUTCDay();
  };
  const start = lastSunday(2), end = lastSunday(9);
  if (month > 2 && month < 9) return 2;
  if (month === 2) return day > start || (day === start && hourLocal >= 2) ? 2 : 1;
  if (month === 9) return day < end || (day === end && hourLocal < 3) ? 2 : 1;
  return 1;
}

/** časová rovnice (min) a deklinace (rad) pro datum a hodinu UTC */
function solarTerms(year: number, month: number, day: number, hourUtc: number) {
  const T = (Date.UTC(year, month, day) / 86400000 + hourUtc / 24 + 2440587.5 - 2451545) / 36525;
  // střední délka a anomálie Slunce, ekliptikální délka, sklon ekliptiky
  const L = (280.46646 + 36000.76983 * T) * RAD, M = (357.52911 + 35999.05029 * T) * RAD;
  const lon = L + (1.914602 * Math.sin(M) + 0.019993 * Math.sin(2 * M) - 0.00569) * RAD, eps = (23.439291 - 0.0130042 * T) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lon), Math.cos(lon)), diff = L - 0.0057183 * RAD - ra;
  return { eqTime: (4 * Math.atan2(Math.sin(diff), Math.cos(diff))) / RAD, decl: Math.asin(Math.sin(eps) * Math.sin(lon)) };
}

export interface SolarPos {
  /** výška nad obzorem v radiánech */
  elevation: number;
  /** azimut v radiánech od severu po směru hodinových ručiček */
  azimuth: number;
}

/** poloha Slunce pro pražský místní čas (hodiny od půlnoci, desetinné) */
export function solarPosition(year: number, month: number, day: number, hourLocal: number): SolarPos {
  const hourUtc = hourLocal - pragueUtcOffset(year, month, day, hourLocal);
  const { eqTime, decl } = solarTerms(year, month, day, hourUtc);
  const tst = hourUtc * 60 + eqTime + 4 * LON;
  const ha = (tst / 4 - 180) * RAD;
  const phi = LAT * RAD;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { elevation: Math.PI / 2 - zen, azimuth: az };
}

/** východ a západ Slunce v pražském místním čase (hodiny) */
export function sunTimes(year: number, month: number, day: number): { rise: number; set: number } {
  const off = pragueUtcOffset(year, month, day), phi = LAT * RAD;
  // deklinace se během dne mění (kolem rovnodennosti o 0,4°): počítá se pro samotný okamžik východu a západu
  const at = (side: 1 | -1) => {
    let h = 12 - off;
    for (let i = 0; i < 3; i++) {
      const { eqTime, decl } = solarTerms(year, month, day, h);
      const c = Math.cos(90.833 * RAD) / (Math.cos(phi) * Math.cos(decl)) - Math.tan(phi) * Math.tan(decl);
      h = (720 - 4 * (LON + (side * Math.acos(Math.max(-1, Math.min(1, c)))) / RAD) - eqTime) / 60;
    }
    return h + off;
  };
  return { rise: at(1), set: at(-1) };
}

/** kalendářní datum herního dne: reálné datum spuštění + uplynulé herní dny */
export function gameCalendar(start: Date, day: number): { year: number; month: number; day: number } {
  const d = new Date(start.getTime());
  d.setDate(d.getDate() + day);
  return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() };
}

export const formatHour = (h: number) => {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
};
