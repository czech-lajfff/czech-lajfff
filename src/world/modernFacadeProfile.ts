// Místní výtvarné profily doložené fotografiemi; identifikátory již existujících obrysů
// z herních dlaždic. Nejde o novou datovou vrstvu ani o odhad stáří všech obdobných domů.
import { DISTRICT_BAND_PROFILES, districtBandProfile } from './districtFacadeProfiles';
import type { BuildingClass } from './buildingClass';
import { CORNER_CODE, SURVEYED_CORNER_PROFILES, surveyedCornerGLSL } from './surveyedCornerFronts';
import { nightOnly } from './nightVariant';
import { GLASS_DOME_FACADE, HALL_DOMES, TERMINAL_HALL_ID, TERMINAL_FACADE } from './terminalFacade';
import { STATION_VENT_FACADE, STATION_VENT_IDS } from './stationVentsFacade';
import { CASTLE_FACADE } from './castle/castleFacade';
import { NOVA_SCENA_IDS, NOVA_SCENA_FACADE } from './novaScenaFacade';

/** aFac.z = kód × PROFILE_FLAG + délka (bez plánu parteru); krytiny a kostely mají vlastní kódy. */
export const PROFILE_FLAG = 8192;
/** Kód profilu ve vWal.w vedle historického stylu a příznaku štítu (0–25). */
export const PROFILE_STYLE_FLAG = 32;

interface BandPattern {
  /** Cílová šířka pole, výška a počet spodních řad, počet horních řad. */
  bay: number;
  lowerHeight: number;
  lowerRows: number;
  upperRows: number;
  /** Dolní a horní mez skla relativně k výšce řady. */
  lowerGlass: readonly [number, number];
  upperGlass: readonly [number, number];
  /** Plný pilíř na každé straně pole, jako podíl šířky pole. */
  pier: number;
  /** Nejmenší pole s tabulí v horní řadě (úzký zlom nese jen obklad). */
  minUpperBay: number;
  /** Poměr jasu meziokenní výplně vůči základnímu obkladu. */
  infill: number;
}

interface ProfileBase {
  readonly code: number;
  readonly kind?: BuildingClass;
  readonly roofShape?: string;
  readonly color?: string;
  /** barva plechové střechy, jinak podle OSM */
  readonly roof?: string;
}

export interface BandFacadeProfile extends ProfileBase {
  readonly bands: Readonly<BandPattern>;
  readonly pierColor?: readonly [number, number, number];
}

export type ModernFacadeProfile = BandFacadeProfile | (ProfileBase & { readonly bands?: never; readonly surface: string });

const BAND_PROFILES = new Map<number, BandFacadeProfile>([
  // Husinecká: tmavé meziokenní desky, šedohnědé parapetní pásy, delší tabule.
  [1036009616, {
    code: 1, kind: 'modern-residential', roofShape: 'flat', color: '#76716b',
    bands: { bay: 3.8, lowerHeight: 3.65, lowerRows: 1, upperRows: 4, lowerGlass: [0.09, 0.9], upperGlass: [0.27, 0.79], pier: 0.115, minUpperBay: 0.7, infill: 0.54 },
  }],
  // Křižíkova 34: světlý pravoúhlý obklad, chladnější a více prosklené spodní dvě řady.
  [49340948, {
    code: 2, kind: 'office', roofShape: 'flat', color: '#cec3bd',
    bands: { bay: 4.8, lowerHeight: 4.2, lowerRows: 2, upperRows: 3, lowerGlass: [0.08, 0.91], upperGlass: [0.25, 0.76], pier: 0.15, minUpperBay: 3.2, infill: 0.95 },
  }],
]);

const PROFILES = new Map<number, ModernFacadeProfile>(BAND_PROFILES);
PROFILES.set(TERMINAL_HALL_ID, TERMINAL_FACADE);
for (const id of HALL_DOMES) PROFILES.set(id, GLASS_DOME_FACADE);
for (const id of STATION_VENT_IDS) PROFILES.set(id, STATION_VENT_FACADE);
for (const id of NOVA_SCENA_IDS) PROFILES.set(id, NOVA_SCENA_FACADE);

export function modernFacadeProfile(id: number | undefined): ModernFacadeProfile | undefined {
  return id === undefined ? undefined : PROFILES.get(id) ?? districtBandProfile(id);
}

// Podmínku po hranách a pomocné kódy bubnu a štítu řeší stejný atribut a větev shaderu.
for (const [id, profile] of SURVEYED_CORNER_PROFILES) PROFILES.set(id, profile);

/** One code per shader profile, irrespective of how many buildings use it. */
export function modernFacadeProfileCodes(): number[] {
  return [
    ...[...new Set(PROFILES.values()), ...DISTRICT_BAND_PROFILES].map(({ code }) => code),
    CASTLE_FACADE.code,
    CORNER_CODE.karlinCorner,
    CORNER_CODE.drum,
    CORNER_CODE.pediment,
  ];
}

// Parametry jsou konstanty shaderu, bez uniformů po domě a bez dalšího atributu.
const gl = (x: number) => x.toFixed(3);
const vec = (xs: readonly number[]) => `vec4(${xs.map(gl).join(', ')})`;
export const profileFacadeGLSL = `
  vec4 grid, ranges;
  vec3 trim, pierColor;
  ${[...BAND_PROFILES.values(), ...DISTRICT_BAND_PROFILES].map(({ code, bands: p, pierColor }, i, all) =>
    `${i === 0 ? '' : 'else '} ${i === all.length - 1 ? '' : `if (profile == ${gl(code)}) `}{
      grid = ${vec([p.bay, p.lowerHeight, p.lowerRows, p.upperRows])};
      ranges = ${vec([...p.lowerGlass, ...p.upperGlass])};
      trim = vec3(${gl(p.pier)}, ${gl(p.infill)}, ${gl(p.minUpperBay)});
      pierColor = vec3(${(pierColor ?? [-1, 0, 0]).map(gl).join(', ')});
    }`).join(' ')}
  if (profile >= ${gl(CORNER_CODE.seifertova)} && profile <= ${gl(CORNER_CODE.pediment)}) {
    ${surveyedCornerGLSL}
  } else {
  float u = vFac.x, y = vFac.y, H = vWal.z;
  // Po odečtení kódu ve Float32 obnovit krok 5 cm, jinak např. 3,2 m klesne pod minUpperBay.
  float len = floor(vFac.z * 20.0 + 0.5) * 0.05;
  // Hranice mezi spodní a horní částí je vodorovná i přes zalomení.
  // Chodník řídí pouze sokl a spodní práh.
  float lowerTop = min(grid.y * grid.z, H * 0.58);
  float lower = 1.0 - step(lowerTop, y);
  float rowHeight = mix(max(0.1, (H - lowerTop) / grid.w), lowerTop / grid.z, lower);
  float rowY = (y - (1.0 - lower) * lowerTop) / max(0.1, rowHeight);
  float row = floor(rowY), fy = fract(rowY);
  vec2 limits = mix(ranges.zw, ranges.xy, lower);
  float bay = max(0.05, len / max(1.0, floor(len / grid.x + 0.5)));
  float column = u / bay, bi = floor(column), fx = abs(fract(column) - 0.5);
  float fine = 1.0 - smoothstep(0.04, 0.20, fwidth(u));
  float sill = step(vFac.w + 0.12, y);
  float band = step(limits.x, fy) * step(fy, limits.y) * sill;
  float opening = step(mix(trim.z, 0.70, lower), bay) * step(fx, 0.5 - trim.x * mix(1.0, 0.49, lower));
  float mullion = step(fx * bay, 0.028) * fine * step(1.15, bay);
  glass = band * opening * (1.0 - mullion);
  isWin = band * opening;
  gPane = vec3(bi, row + 30.0 * lower, len);
  // Spáry obkladu a tenký vodorovný okraj střechy jsou součástí pláště, ne geometrie.
  float seam = max(step(0.5 * bay - 0.023, fx * bay), step(fy * rowHeight, 0.035)) * fine;
  vec3 clad = diffuseColor.rgb * (1.0 - 0.18 * seam);
  clad = mix(clad, clad * vec3(0.73, 0.86, 0.95), lower * step(1.5, grid.z));
  clad *= mix(1.0, trim.y, band) * mix(0.73, 1.0, sill);
  if (pierColor.r >= 0.0) {
    // Zděné pilíře mezi poli a pás pod okapem.
    float pier = max(step(0.5 * bay - 0.23, fx * bay), step(H - 0.23, y));
    clad = mix(clad, pierColor, pier * sill);
  }
  clad *= 1.0 - 0.16 * step(H - 0.23, y);
  diffuseColor.rgb = mix(clad, mix(vec3(0.10, 0.16, 0.20), vec3(0.17, 0.26, 0.30), lower), glass);
  ${nightOnly(`
    lit = glass * step(1.0 - uLit.x, bh(vec3(bi, row + lower * 17.0, len))) * mix(0.49, 0.39, lower);
    wash = 1.0 - smoothstep(3.0, 12.0, y - vFac.w);
  `)}
  }
`;
