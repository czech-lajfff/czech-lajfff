// Odpaliště simulace v parcích a na volných plochách. Podklad: ortofoto ČÚZK a OSM.
import { mulberry32 } from '../core/util';
import { toLocal } from '../geo/proj';
import { FINALE_FROM, SHELL, SHELL_COLORS, type Shell } from './fireworkShow';

export const CITY_FIREWORK_SITES = [
  ['Vítkov', 50.08955, 14.45772, 179],
  ['Riegrovy sady', 50.08057, 14.44060, 170],
  ['Vyšehrad', 50.06305, 14.41675, 182],
  ['Petřín', 50.08289, 14.39898, 168],
  ['Smíchov', 50.06537, 14.39836, 197],
  ['Štvanice', 50.09667, 14.44452, 212],
  ['Stromovka', 50.10546, 14.41426, 213],
  ['Parukářka', 50.08434, 14.46402, 178],
  ['Pankrác', 50.04906, 14.42696, 189],
  ['Hanspaulka', 50.10937, 14.38086, 169],
  ['Karlín', 50.09453, 14.46411, 219],
  ['Havlíčkovy sady', 50.06957, 14.44361, 190],
  ['Nusle', 50.06120, 14.44034, 219],
  ['Albertov', 50.06955, 14.42630, 196],
  ['Strahov', 50.08161, 14.38183, 163],
  ['Břevnov', 50.07755, 14.35406, 171],
  ['Libeň', 50.10854, 14.46647, 207],
  ['Bezručovy sady', 50.07377, 14.44881, 187],
] as const;

const TYPES = [SHELL.peony, SHELL.twoColor, SHELL.comet, SHELL.crackle] as const;
export const CITY_SPARKS = 120;
export const CITY_LIFE = 4.65;

export function citySparks(density: number, distance: number): number {
  const scale = distance < 850 ? 1 : distance < 1900 ? 0.68 : density === 1 ? 0.5 : 0.32;
  return Math.max(12, Math.round(CITY_SPARKS * density * scale));
}

/** Výška svislého výbuchu je relativní k odpališti, na rozdíl od hlavní Letné. */
export function buildCityShow(seed: number, extra = false): Shell[] {
  const rnd = mulberry32(seed ^ (extra ? 0x50524148 : 0x564c5441));
  const shells: Shell[] = [];
  const add = (site: number, burst: number) => {
    const [, lat, lon, height] = CITY_FIREWORK_SITES[site];
    const [x, z] = toLocal(lat, lon);
    const type = TYPES[Math.floor(rnd() * TYPES.length)];
    const color = Math.floor(rnd() * SHELL_COLORS);
    shells.push({
      launch: burst - 1.15 - rnd() * 0.35, burst, end: burst + CITY_LIFE,
      from: [x, z], at: [x + (rnd() - 0.5) * 24, height + rnd() * 40, z + (rnd() - 0.5) * 24],
      type, radius: 60 + rnd() * 50, colors: [color, (color + 3) % SHELL_COLORS], seed: rnd(),
    });
    const shell = shells[shells.length - 1];
    // Sousední místa i překrývající se koule mají odlišné výšky.
    const band = (site * 7 + (extra ? 9 : 0)) % CITY_FIREWORK_SITES.length;
    shell.cityDetail = { height: 140 + 9.3 * band + 31 * shell.seed, radius: 60 + (shell.radius - 60) * 1.4 };
  };
  const n = CITY_FIREWORK_SITES.length;
  if (extra) {
    // Po jedné další kouli nad každým místem, plynule po sobě ve velkých salvách.
    for (const [from, to] of [[0, 12], [FINALE_FROM, 596]]) {
      for (let t = from; t < to; t += CITY_LIFE) {
        for (let site = 0; site < n; site++) add(site, t + (site * 11 % n) * 0.012);
      }
    }
    return shells.sort((a, b) => a.launch - b.launch);
  }
  const salvo = (t: number) => {
    for (let site = 0; site < n; site++) add(site, t + 0.03 + rnd() * 0.36);
  };
  for (let t = 0; t < 12; t += 2.55) salvo(t);
  // Průběžné vlny obměňují osm míst. Pevný krok je nesoudělný s jejich celkovým počtem.
  for (let t = 12.75, i = seed % n; t < FINALE_FROM - 2; t += 3.65, i = (i + 7) % n) {
    for (let site = 0; site < 8; site++) add((i + site) % n, t + rnd() * 0.82);
  }
  for (let t = FINALE_FROM; t < 595; t += 2.55) salvo(t);
  return shells.sort((a, b) => a.launch - b.launch);
}
