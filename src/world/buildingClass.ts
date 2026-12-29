import { BABA_VILLAS } from '../data/babaColony';
import { modernFacadeProfile } from './modernFacadeProfile';

// Dlaždice zachovávají building a roof:shape jako t a roof. Patra jsou započtená v h;
// další značky jsou volitelné pro případ, kdy je zdroj skutečně má.
export type BuildingClass = 'historic' | 'interwar' | 'modern-residential' | 'panel' | 'office' | 'hall';
const HISTORIC_CORE_RADIUS = 1400;
/** od kolika metrů nad okapem je střecha z IPR šikmá; menší rozdíl bývá atika nebo stupeň */
export const SURVEYED_PITCH = 2;
interface Evidence {
  id?: number; p: ArrayLike<number>; h: number; rise?: number; t?: string; roof?: string; holes?: ArrayLike<unknown>;
  start_date?: string; built?: string; 'building:architecture'?: string; 'building:levels'?: string;
  'building:material'?: string;
}

export function classifyBuilding(b: Evidence, area: number): BuildingClass {
  const documented = modernFacadeProfile(b.id)?.kind;
  if (documented) return documented;
  // Novodobý obchodní blok u Moráně. Použije stejný plášť jako běžné kanceláře.
  if (b.id === 31574112) return 'office';
  // The world tile stores start_date in the compact `built` field. Keep the
  // source-tag spelling for pure tests and offline callers as well.
  const type = b.t ?? 'yes', arch = b['building:architecture'], distance = Math.hypot(b.p[0], b.p[1]);
  // OSM dates refine typology outside the old-town core; its ordinary street fronts stay historic by default.
  const year = distance >= HISTORIC_CORE_RADIUS ? parseInt(b.start_date ?? b.built ?? '', 10) : Number.NaN;
  if (['industrial', 'warehouse', 'hangar'].includes(type)) return 'hall';
  if (arch === 'functionalism' || arch === 'art_deco' || (year >= 1918 && year < 1939)) return 'interwar';
  if (year < 1945 || arch === 'baroque' || arch === 'historicism') return 'historic';
  const residence = type === 'apartments' || type === 'residential';
  // Kancelář nebo obchodní dům se změřenou šikmou střechou je starší dům, stejně jako s tvarem střechy z OSM.
  if (!b.roof && (b.rise ?? 0) >= SURVEYED_PITCH && (type === 'office' || type === 'commercial')) return 'historic';
  if (b.roof && b.roof !== 'flat' && !(type === 'office' && b.roof === 'skillion')) return 'historic';
  if (!Number.isFinite(year) && b.id !== undefined && BABA_VILLAS.has(b.id)) return 'interwar';
  // Jádro výstavní kolonie Baba kolem ulic Na Babě a Nad Paťankou (1932–36).
  // Jen malé obytné vily, ne sousední poválečná dostavba, garáže nebo velké bloky.
  if (!Number.isFinite(year) && (residence || type === 'house' || type === 'detached') &&
      b.h <= 12 && area >= 65 && area <= 280 && Math.hypot(b.p[0] + 2498, b.p[1] + 3048) < 120) return 'interwar';
  // A courtyard alone is not evidence of an office in the historic centre; the same large flat-roofed form
  // is a useful generic office cue in newer districts such as Karlín.
  const officeShape = area >= 550 && (b.roof === 'flat' || distance > 1400) && (!b.holes?.length || distance > 1400);
  if ((type === 'office' || type === 'commercial') && b.h >= 12 && (b['building:material'] === 'glass' || officeShape))
    return 'office';
  if ((!residence && type !== 'yes') || b.holes?.length || area < 150) return 'historic';
  if (b.h < 10 && type === 'yes' && area > 2200 && distance > 2500) return 'hall';
  if (residence && arch === 'prefabricated') return 'panel';
  if (distance < 2200 || b.h < 16 || b.p.length < 6) return 'historic';
  // Obdélník ve směru nejdelší hrany: stejné rozhodnutí i pro šikmo natočený blok.
  let L2 = 0, dx = 0, dz = 0;
  const p = b.p;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, x = p[j] - p[i], z = p[j + 1] - p[i + 1], l = x * x + z * z;
    if (l > L2) { L2 = l; dx = x; dz = z; }
  }
  if (!L2) return 'historic';
  let lo = Infinity, hi = -Infinity, left = Infinity, right = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const u = p[i] * dx + p[i + 1] * dz, v = p[i + 1] * dx - p[i] * dz;
    lo = Math.min(lo, u); hi = Math.max(hi, u); left = Math.min(left, v); right = Math.max(right, v);
  }
  const length = Math.max(hi - lo, right - left) / Math.sqrt(L2), depth = Math.min(hi - lo, right - left) / Math.sqrt(L2);
  const levels = Number(b['building:levels']) || b.h / 3.2;
  if (area >= 0.84 * length * depth && depth >= 9 && depth <= 24 &&
      (length >= 40 && length >= 2.4 * depth || residence && levels >= 9) &&
      (residence || b.roof === 'flat' && levels >= 7)) return 'panel';
  return 'historic';
}
