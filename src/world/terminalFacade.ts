import type { ModernFacadeProfile } from './modernFacadeProfile';

// Nová odbavovací hala z Vrchlického sadů. Fantova budova má vlastní model.
export const TERMINAL_HALL_ID = 4257415;
/** přístřešek před vstupem z Vrchlického sadů */
const TERMINAL_PORCH_ID = 1228037902;
/**
 * Výška terénu, nad kterou má budova výšku z OSM. Obvykle je to nejvyšší bod pod obrysem. Nová hala je ale zapuštěná do svahu:
 * sedm metrů platí ze sadů a střecha s parkovištěm je v úrovni Wilsonovy, kde ji už zachycuje terén DMR 5G. Střecha haly proto
 * končí aspoň 0,15 m pod osou Wilsonovy (nejníž 24,95 m) a vidět zůstává jen nad svahem.
 */
export const roofDatum = (id: number, base: number, max: number): number => (id === TERMINAL_HALL_ID || id === TERMINAL_PORCH_ID ? base - 0.7 : HALL_DOMES.has(id) ? HALL_FLOOR : max);
/** prosklené kopule nad halou: OSM je měří od podlahy haly (`minH` 6,6 m), stojí ale na parkovišti u Wilsonovy */
export const HALL_DOMES = new Set([839316634, 839316635, 839316636, 839316637]);
/** výška podlahy haly (m), od které kopule začínají těsně pod úrovní střechy haly (24,77 m) */
const HALL_FLOOR = 18.1;
/** nárožní dům u Rašínova nábřeží a Palackého náměstí: ulice podle DMR je u něj výš než nejnižší terén pod obrysem (7,45 m),
 * chodník u obou volných průčelí leží ve 7,57–7,87 m, DMR 5G u paty v 7,50–7,81 m */
const RASIN_CORNER = 142323344, RASIN_FLOOR = 7.65;
/** výška paty budovy: nejnižší terén pod obrysem, u kopulí podlaha haly */
export const footDatum = (id: number, base: number): number => (HALL_DOMES.has(id) ? HALL_FLOOR : id === RASIN_CORNER ? RASIN_FLOOR : base);
/**
 * Sklo v ocelové mříži na bubnu i kopuli (OSM `material=glass`, mříž je vidět na fotografii od Wilsonovy). Svislá žebra dělí obvod
 * na dvanáct dílů a na kopuli se sbíhají k vrcholu, vodorovné pruty jdou po oblouku. Autorský detail mříže model nenapodobuje.
 */
export const GLASS_DOME_FACADE = {
  code: 12,
  color: '#8d9ca0',
  roof: '#93a6aa',
  surface: `
    float across = 12.0 * vFac.x / max(floor(vFac.z * 20.0 + 0.5) * 0.05, 1.0), up = vFac.y / 1.15;
    vec2 cell = vec2(across, up), edge = abs(fract(cell) - 0.5), aa = clamp(fwidth(cell), vec2(0.01), vec2(0.5));
    vec2 bars = smoothstep(vec2(0.455) - aa, vec2(0.455) + aa, edge);
    float steel = max(bars.x, bars.y), sky = clamp((vFac.y - 5.0) / 8.0, 0.0, 1.0);
    vec3 pane = mix(vec3(0.10, 0.15, 0.17), vec3(0.24, 0.31, 0.33), sky) * (0.86 + 0.28 * bh(vec3(floor(cell), 5.0)));
    isWin = 1.0 - steel;
    glass = isWin;
    lit = isWin * 0.3;
    diffuseColor.rgb = mix(pane, vec3(0.38, 0.41, 0.41), steel);
  `,
} as const satisfies ModernFacadeProfile;
export const TERMINAL_FACADE = {
  code: 6,
  kind: 'office',
  color: '#626765',
  surface: `
    float u = vFac.x, y = vFac.y - vFac.w;
    float len = floor(vFac.z * 20.0 + 0.5) * 0.05;
    float bays = max(1.0, floor(len / 4.6 + 0.5)), bay = len / bays;
    float tile = u / bay, edge = min(fract(tile), 1.0 - fract(tile)) * bay;
    float t = clamp(u / max(len, 0.1), 0.0, 1.0);
    float entry = 1.0 - step(0.055, abs(t - 0.51));
    float low = mix(0.42, 0.06, entry);
    float head = min(3.55, vWal.z - vFac.w - 0.35);
    float upper = max(head + 0.35, 3.8);
    float glazing = step(low, y) * step(y, head);
    glazing = max(glazing, step(upper, y) * step(y, min(5.85, vWal.z - vFac.w - 0.22)));
    float aa = clamp(fwidth(u), 0.008, 0.15);
    float pier = 1.0 - smoothstep(0.13 - aa, 0.13 + aa, edge);
    float bar = 1.0 - smoothstep(0.018, 0.055 + aa, abs(fract(tile * 3.0) - 0.5) * bay);
    float transom = 1.0 - smoothstep(0.025, 0.06 + fwidth(y), abs(y - 2.35));
    float xDoor = abs(fract(tile) - 0.5) * bay;
    float doorTop = min(head - 0.1, 2.75);
    float portal = entry * (1.0 - smoothstep(1.43 - aa, 1.43 + aa, xDoor)) * step(0.0, y) * step(y, doorTop + 0.16);
    float leaf = portal * (1.0 - smoothstep(1.29 - aa, 1.29 + aa, xDoor)) *
      smoothstep(0.03 - aa, 0.03 + aa, xDoor) * step(y, doorTop) * step(0.09, y);
    isWin = glazing * (1.0 - max(pier, max(bar, transom))) * (1.0 - portal) + leaf;
    glass = isWin;
    gPane = vec3(floor(tile * 3.0 + 0.5), step(2.35, y) + step(upper, y), len);
    lit = isWin * mix(0.24, 0.72, portal);
    vec3 pane = mix(vec3(0.065, 0.105, 0.13), vec3(0.19, 0.27, 0.29), clamp(y / 5.85, 0.0, 1.0));
    pane *= 0.85 + 0.26 * bh(vec3(floor(tile), step(upper, y), len));
    pane = mix(pane, vec3(0.24, 0.29, 0.28), leaf);
    diffuseColor.rgb *= 1.0 + 0.14 * pier;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.24, 0.24), portal);
    diffuseColor.rgb = mix(diffuseColor.rgb, pane, isWin);
  `,
} as const satisfies ModernFacadeProfile;
