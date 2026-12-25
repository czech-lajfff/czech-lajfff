// Ruční výtvarné profily N02 a N05 podle snímků v docs/visuals/narozi-karlin-seifertova.md.
// Kotvy jsou v místních metrech; kontrola obou konců odolá změně pořadí obrysu,
// ale nepropíše výjimku na nepodobnou hranu, dvůr ani sousední dům.
import type { ModernFacadeProfile } from './modernFacadeProfile';
import { nightOnly } from './nightVariant';

export const CORNER_CODE = { seifertova: 20, karlin: 21, karlinCorner: 22, drum: 23, pediment: 24 } as const;

type Point = readonly [number, number];
type Edge = readonly [Point, Point];

export const SEIFERTOVA_FRONT = [[1886.1, 321], [1890.6, 316.7]] as const;
const KARLIN_SQUARE = [[1963.5, -513.3], [1957.6, -530.8]] as const;
const KARLIN_STREET = [[1998.3, -522.3], [1965.7, -511.2]] as const;
const KARLIN_CORNER_A = [[1965.7, -511.2], [1964.4, -511.6]] as const;
const KARLIN_CORNER_B = [[1964.4, -511.6], [1963.5, -513.3]] as const;
// Střed bubnu je vůči oblému líci odsazen do střechy. Stejná kotva pro všechny LOD.
export const KARLIN_DRUM = [1965.45, -512.85] as const;

const near = (x: number, z: number, pt: Point): boolean => Math.hypot(x - pt[0], z - pt[1]) <= 0.25;
export function isSurveyedEdge(edge: Edge, ax: number, az: number, bx: number, bz: number): boolean {
  const [a, b] = edge;
  return (near(ax, az, a) && near(bx, bz, b)) || (near(ax, az, b) && near(bx, bz, a));
}

/** Nula: beze změny. Nenulový kód má přednost před odvozenou výlohou i osami šablony.
 * Jde výhradně o vzhled plné stěny, nikdy o průchod pro hráče. */
export function surveyedCornerCode(code: number, outer: boolean, ax: number, az: number, bx: number, bz: number): number {
  if (!outer) return 0;
  const matches = (edge: Edge) => isSurveyedEdge(edge, ax, az, bx, bz);
  if (code === CORNER_CODE.seifertova) return matches(SEIFERTOVA_FRONT) ? code : 0;
  if (code !== CORNER_CODE.karlin) return 0;
  if (matches(KARLIN_SQUARE) || matches(KARLIN_STREET)) return code;
  return matches(KARLIN_CORNER_A) || matches(KARLIN_CORNER_B) ? CORNER_CODE.karlinCorner : 0;
}

export function surveyedCornerRoof(code: number | undefined, p: ArrayLike<number>, distant: boolean): 'dome' | 'pediment' | undefined {
  const edges = code === CORNER_CODE.seifertova ? [SEIFERTOVA_FRONT] :
    code === CORNER_CODE.karlin ? [KARLIN_CORNER_A, KARLIN_CORNER_B] : undefined;
  if (!edges) return;
  // V lod.bin je Karlín zjednodušený na obdélník. Hlídáme poblíž doložený roh;
  // Seifertova má naopak i v lod.bin skutečné zkosení.
  if (distant && code === CORNER_CODE.karlin) {
    for (let i = 0; i < p.length; i += 2)
      if (Math.hypot(p[i] - KARLIN_DRUM[0], p[i + 1] - KARLIN_DRUM[1]) < 3) return 'dome';
  }
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    if (edges.some(edge => isSurveyedEdge(edge, p[i], p[i + 1], p[j], p[j + 1])))
      return code === CORNER_CODE.karlin ? 'dome' : 'pediment';
  }
}

const n = (code: number) => code.toFixed(1);
/** Obsah téže větve místních profilů; aFac.xy jsou metry po hraně × výška. */
export const surveyedCornerGLSL = `
  float len = floor(vFac.z * 20.0 + 0.5) * 0.05;
  float u = vFac.x, y = vFac.y, h = vWal.z, above = y - vFac.w;
  float aa = clamp(fwidth(u) + fwidth(y), 0.012, 0.16);
  float opening, frame, band, crossbar = 0.0;
  float x = abs(u - len * 0.5);
  vec3 wall = diffuseColor.rgb;
  if (profile == ${n(CORNER_CODE.pediment)}) {
    // Kruhové okno s širokým kamenným lemem v nástavci, nikoli výloha.
    float radius = length(vec2(x, y - 1.65));
    opening = 1.0 - smoothstep(0.65 - aa, 0.65 + aa, radius);
    frame = 1.0 - smoothstep(0.83 - aa, 0.83 + aa, radius);
    frame = max(frame, step(len * 0.39, x));
    crossbar = y - 1.65;
    band = max(step(y, 0.16), step(abs(y - 2.92), 0.13));
  } else {
    bool seif = profile == ${n(CORNER_CODE.seifertova)};
    bool drum = profile == ${n(CORNER_CODE.drum)};
    bool roundCorner = profile == ${n(CORNER_CODE.karlinCorner)};
    float topGround = seif ? h * 0.39 : h * 0.30;
    float bay = len / max(1.0, floor(len / 4.0 + 0.5));
    if (!seif && !drum && !roundCorner) x = abs(fract(u / bay) - 0.5) * bay;
    float rowH = max(0.1, (h - topGround) / 3.0);
    float yf = y - topGround;
    float row = floor(yf / rowH);
    gPane = vec3(floor(u / bay), row, len);
    float fy = yf - row * rowH;
    // Nárožní okna mají jednu osu; na obou karlínských ramenech mají pole stejný rytmus.
    float width = seif ? 0.49 : (roundCorner || drum ? min(0.50, len * 0.30) : 0.70);
    float cy = fy - rowH * 0.19, openingH = rowH * 0.61;
    float spring = openingH - width;
    if (!roundCorner && !drum && (!seif || row > 0.0)) spring = openingH;
    if (seif && y < topGround) {
      // Zavřená bosáž v parteru, nad ní jediné malé okno v ose.
      cy = y - topGround + 1.83;
      openingH = spring = 1.18;
      width = 0.42;
      wall *= mix(vec3(0.58, 0.61, 0.66), vec3(1.0), step(topGround, y));
    } else if (drum) {
      cy = y - 0.19;
      openingH = h - 0.32;
      spring = openingH;
    } else if (!seif && y < topGround) {
      cy = above - 0.15;
      width = roundCorner ? len * 0.34 : min(1.03, bay * 0.31);
      openingH = topGround - vFac.w - 0.42;
      spring = openingH - width;
    }
    // Profil oblouku je maska na plné zdi. Ostění využije stejnou vzdálenost; žádný discard.
    float arch = spring < openingH ? length(vec2(x, max(0.0, cy - spring))) - width
                                   : max(x - width, cy - openingH);
    float edge = max(-cy, arch);
    opening = 1.0 - smoothstep(-aa, aa, edge);
    float frameWidth = drum ? 0.09 : 0.135;
    frame = 1.0 - smoothstep(frameWidth - aa, frameWidth + aa, edge);
    crossbar = cy - openingH * 0.62;
    if (!drum && y >= topGround) {
      float sill = step(x, width + 0.14) * step(abs(cy + 0.10), 0.065);
      frame = max(frame, sill);
      wall *= 1.0 - 0.19 * step(x, width + 0.16) * step(abs(cy + 0.19), 0.045);
    }
    band = step(abs(y - topGround), 0.14);
    if (!drum && (roundCorner || seif)) band = max(band, step(0.0, yf) * step(fy, 0.10));
    if (!drum) band = max(band, max(step(abs(y - h + 0.16), 0.13), step(above, 0.21)));
    if (!drum && y < topGround)
      wall *= 1.0 - 0.17 * (1.0 - smoothstep(0.02, 0.08 + aa, fract(y / 0.60)));
    if (seif && y > topGround) frame = max(frame, step(len * 0.40, x) * step(x, len * 0.465));
  }
  wall *= 1.0 + 0.25 * frame - 0.20 * band;
  float mullion = (1.0 - smoothstep(0.025, 0.025 + aa, min(x, abs(crossbar)))) * opening;
  isWin = opening;
  glass = opening - 0.83 * mullion;
  diffuseColor.rgb = mix(wall, vec3(0.105, 0.135, 0.145), glass);
  ${nightOnly(`
    lit = glass * 0.34 * step(1.0 - uLit.x, bh(vec3(floor(u / 4.0), floor(y / 3.0), len)));
    wash = 1.0 - smoothstep(2.0, 9.0, above);
  `)}
`;

// Dvojice položek patří k místnímu profilu; ostatní registr je nezávislý.
export const SURVEYED_CORNER_PROFILES = [
  [30386870, { code: CORNER_CODE.seifertova, kind: 'historic', surface: surveyedCornerGLSL }],
  [42148562, { code: CORNER_CODE.karlin, kind: 'historic', surface: surveyedCornerGLSL }],
] as const satisfies readonly (readonly [number, ModernFacadeProfile])[];
