import type { AreaKind } from '../data/types';
import { GROUND_SURFACE_TAGS } from '../data/groundSurfaceTags';

export type GroundSurfaceStyle = 'sett' | 'paving' | 'mosaic' | 'asphalt' | 'concrete' | 'unpaved' | 'grass';

/** Barvy přehledové textury a podklad pod detailní kresbou. Identitu nese samostatná maska. */
export const GROUND_SURFACE_COLORS: Record<GroundSurfaceStyle, string> = {
  sett: '#c9c0ae',
  paving: '#98938f',
  mosaic: '#b4a9a0',
  asphalt: '#6f7378',
  concrete: '#979797',
  unpaved: '#898070',
  grass: '#77a052',
};

const MOSAIC_SQUARES = new Set(['Haštalské náměstí', 'U Obecního dvora', 'Na Příkopě']);
// Surface polygons without a name in the OSM snapshot; the documented mosaic is localized to these walks.
const MOSAIC_AREA_IDS = new Set([509501525, 927243539, 1367828717]);
const SETT_SURFACES = new Set(['sett', 'cobblestone', 'unhewn_cobblestone', 'cobblestone:flattened']);
const PAVING_SURFACES = new Set(['paving_stones', 'paving', 'bricks', 'stone']);
const UNPAVED_SURFACES = new Set(['unpaved', 'gravel', 'fine_gravel', 'dirt', 'ground', 'sand', 'compacted', 'earth', 'mud', 'pebblestone']);

export const groundSurfaceTag = (id: number): string | undefined => GROUND_SURFACE_TAGS[id];

function centre(p?: ArrayLike<number>): [number, number] {
  if (!p?.length) return [Infinity, Infinity];
  let twiceArea = 0, x = 0, z = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, cross = p[i] * p[j + 1] - p[j] * p[i + 1];
    twiceArea += cross; x += (p[i] + p[j]) * cross; z += (p[i + 1] + p[j + 1]) * cross;
  }
  if (Math.abs(twiceArea) < 1e-6) {
    let sx = 0, sz = 0;
    for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
    return [sx / (p.length / 2), sz / (p.length / 2)];
  }
  return [x / (3 * twiceArea), z / (3 * twiceArea)];
}

/** Converts OSM surface tags and Prague-specific documented paving into a shader style. */
export function groundSurfaceStyle(
  area: { id?: number; k: AreaKind; surface?: string; name?: string; p?: ArrayLike<number> },
): GroundSurfaceStyle | null {
  if (area.k !== 'square' && area.k !== 'plaza') return null;
  const surface = (area.surface ?? groundSurfaceTag(area.id ?? -1) ?? '').trim().toLowerCase();
  if (surface === 'asphalt' || surface === 'chipseal') return 'asphalt';
  if (surface.startsWith('concrete')) return 'concrete';
  if (surface === 'grass') return 'grass';
  if (UNPAVED_SURFACES.has(surface)) return 'unpaved';
  if ((SETT_SURFACES.has(surface) || PAVING_SURFACES.has(surface) || !surface) &&
      (MOSAIC_SQUARES.has(area.name ?? '') || MOSAIC_AREA_IDS.has(area.id ?? -1))) return 'mosaic';
  if (SETT_SURFACES.has(surface)) return 'sett';
  if (PAVING_SURFACES.has(surface)) return 'paving';
  // Prague's untagged historic squares are generally stone-sett paved; newer squares use slabs.
  const [x, z] = centre(area.p);
  return Math.hypot(x, z) < 1300 ? 'sett' : 'paving';
}
