// Půdorysy dočasných ploch (kluziště, Matějská pouť, vánoční trh) jako čistá data. Pouliční lampy se rozmisťují
// výpočtem podél cest a náměstí (city/lampLayout.ts) a o těchto plochách by jinak nevěděly: lampa pak stojí uprostřed
// ledu nebo ve stánku. Lampy se půdorysům vyhýbají celý rok, aby se po sezóně nepřesouvaly; mobiliář z OSM se skryje
// jen po dobu, kdy plocha stojí. Dosázená zeleň (world/planting.ts) se jim vyhýbá také celý rok, viz `plantFreeAt`.
import { toLocal } from '../geo/proj';
import { RINK_SITES } from '../attractions/rinkSites';
import { FAIR_CENTER, FAIR_COASTER_CENTER, FAIR_COASTER_RADIUS_X, FAIR_COASTER_RADIUS_Z, FAIR_RIDES, fairStalls } from '../attractions/fairLogic';
import { marketLayout, SQUARE, SQUARE_KINDS } from '../city/ultra/marketLayout';
import { marketStallPlaces } from './landmarkRules';
import { BEER_GARDENS } from '../city/beerGardenPlaces';

export type TemporaryKind = 'rink' | 'fair' | 'market';
/** obdélník (`round` = elipsa) s poloosami `hw` napříč a `hl` podél směru `heading` (0 = jih, k východu) */
export interface Footprint { kind: TemporaryKind; name: string; x: number; z: number; heading: number; hw: number; hl: number; round?: boolean }

/** volné místo kolem mantinelu: diváci, nájezd a výhled na led bez sloupu v popředí (m) */
const RINK_APRON = 1.6;

function footprints(): Footprint[] {
  const out: Footprint[] = [];
  for (const [id, { center, heading, width, length }] of Object.entries(RINK_SITES)) {
    const hw = width / 2, c = Math.cos(heading), s = Math.sin(heading);
    out.push({ kind: 'rink', name: `rink-${id}`, ...center, heading, hw: hw + RINK_APRON, hl: length / 2 + RINK_APRON });
    // nájezd a stánek s pokladnou na straně −x (attractions/rinkModel.ts)
    const u = -hw - 2.9, v = 1.6;
    out.push({ kind: 'rink', name: `rink-${id}-booth`, x: center.x + u * c + v * s, z: center.z - u * s + v * c, heading, hw: 2.9, hl: 3.4 });
  }
  const hut = (kind: TemporaryKind, name: string, p: { x: number; z: number; heading: number }) =>
    out.push({ kind, name, x: p.x, z: p.z, heading: p.heading, hw: 1.9, hl: 1.7 });
  const { wheel, carousel, swing } = FAIR_RIDES;
  out.push(
    { kind: 'fair', name: 'fair-wheel', ...wheel, heading: 0, hw: 17.5, hl: 3.6 },
    { kind: 'fair', name: 'fair-carousel', ...carousel, heading: 0, hw: 8, hl: 8, round: true },
    { kind: 'fair', name: 'fair-swing', ...swing, heading: 0, hw: 10.5, hl: 10.5, round: true },
    { kind: 'fair', name: 'fair-coaster', ...FAIR_COASTER_CENTER, heading: 0, hw: FAIR_COASTER_RADIUS_X + 3, hl: FAIR_COASTER_RADIUS_Z + 3, round: true },
  );
  fairStalls().forEach((p, i) => hut('fair', `fair-stall-${i}`, p));
  // vánoční trh včetně uliček, pódia, občerstvení a betlému úrovně Ultra
  const [x, z] = toLocal(50.08752, 14.42112), tree = { x, z };
  const base = marketStallPlaces(x, z).map((p) => ({ ...p, y: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 }));
  marketLayout(tree, base, () => 0).forEach((p, i) => hut('market', `market-stall-${i}`, p));
  for (const kind of SQUARE_KINDS) {
    const { at, heading, w, d } = SQUARE[kind], bar = kind === 'obcerstveni';
    out.push({ kind: 'market', name: `market-${kind}`, x: x + at[0], z: z + at[1], heading, hw: bar ? w + 0.4 : w / 2 + 0.4, hl: bar ? w + 0.4 : d / 2 + 0.4, round: bar });
  }
  out.push({ kind: 'market', name: 'market-tree', x, z, heading: 0, hw: 5, hl: 5, round: true });
  return out;
}

interface Group { kind: TemporaryKind; list: Footprint[]; x0: number; z0: number; x1: number; z1: number }
let groups: Group[] | null = null;
/** skupiny podle místa s obalovým obdélníkem: většina dotazů na lampy ve městě skončí u něj */
function grouped(): Group[] {
  if (groups) return groups;
  const by = new Map<string, Group>();
  for (const f of footprints()) {
    const key = f.kind === 'rink' ? f.name.split('-')[1] : f.kind, r = Math.hypot(f.hw, f.hl);
    const g = by.get(key) ?? { kind: f.kind, list: [], x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    g.list.push(f);
    g.x0 = Math.min(g.x0, f.x - r); g.x1 = Math.max(g.x1, f.x + r); g.z0 = Math.min(g.z0, f.z - r); g.z1 = Math.max(g.z1, f.z + r);
    by.set(key, g);
  }
  return groups = [...by.values()];
}

export const temporaryFootprints = (): Footprint[] => grouped().flatMap((g) => g.list);

export function inFootprint(f: Footprint, x: number, z: number, margin = 0): boolean {
  const dx = x - f.x, dz = z - f.z, c = Math.cos(f.heading), s = Math.sin(f.heading);
  const u = Math.abs(dx * c - dz * s) / (f.hw + margin), v = Math.abs(dx * s + dz * c) / (f.hl + margin);
  return f.round ? u * u + v * v < 1 : u < 1 && v < 1;
}

/** plocha, v jejímž půdorysu (s okrajem `margin`) bod leží; `active` vybere jen druhy, které právě stojí */
export function temporarySiteAt(x: number, z: number, margin = 0, active?: (kind: TemporaryKind) => boolean): Footprint | null {
  for (const g of grouped()) {
    if (x < g.x0 - margin || x > g.x1 + margin || z < g.z0 - margin || z > g.z1 + margin || (active && !active(g.kind))) continue;
    for (const f of g.list) if (inFootprint(f, x, z, margin)) return f;
  }
  return null;
}

/** odstup dosázené zeleně od obrysu (m) */
const PLANT_GAP = 1.5;
/** poloviční šířka průchodu mezi středem pouti a atrakcí a volného pruhu před boudami (m) */
const WALK_HALF = 2.5;
/** poloměr opsaný výčepu pivní zahrádky (m) */
const BEER_STALL_R = 1.95;
/** stůl s lavicemi a místem na usednutí (m) */
const BEER_TABLE_R = 1.75;
let walks: Footprint[] | null = null;
/** průchody pouti: od středu ke každé atrakci a před pult každé boudy; jen pro zeleň, lampy se řídí samotnými půdorysy */
function fairWalks(): Footprint[] {
  if (walks) return walks;
  const { x, z } = FAIR_CENTER, to = [...Object.values(FAIR_RIDES), { x: FAIR_COASTER_CENTER.x + FAIR_COASTER_RADIUS_X, z: FAIR_COASTER_CENTER.z }];
  walks = to.map((p, i) => {
    const dx = p.x - x, dz = p.z - z;
    return { kind: 'fair', name: `fair-walk-${i}`, x: x + dx / 2, z: z + dz / 2, heading: Math.atan2(dx, dz), hw: WALK_HALF, hl: Math.hypot(dx, dz) / 2 };
  });
  // v létě stojí uprostřed pouti jeřáb bungee (attractions/Bungee.ts); volný je podvozek i prostor pod skokem a houpáním
  walks.push({ kind: 'fair', name: 'fair-bungee', x: x + 8, z: z + 1.5, heading: 0, hw: 17, hl: 10, round: true });
  for (const [i, p] of fairStalls().entries()) walks.push({ kind: 'fair', name: `fair-front-${i}`, x: p.x + Math.sin(p.heading) * 3.5, z: p.z + Math.cos(p.heading) * 3.5, heading: p.heading, hw: 2.5, hl: 2.5 });
  return walks;
}

/**
 * Sem se strom ani keř nedosadí: dočasná plocha s odstupem a průchody pouti. Kolem vysokých atrakcí (kolo, kolotoče, dráha)
 * se musí vejít i koruna o poloměru `crown`, nad boudou nebo ledem může viset. `low` = větve až k zemi (keř, tis), ten nemá
 * co dělat ani mezi lidmi na ploše pouti.
 */
export function plantFreeAt(x: number, z: number, crown: number, low: boolean): boolean {
  const reach = Math.max(PLANT_GAP, crown);
  // pivní zahrádka: stín nad stoly je v pořádku, kmen ve výčepu nebo ve stole ne
  for (const { stall, tables } of BEER_GARDENS) {
    if (Math.abs(x - stall.x) > 60 || Math.abs(z - stall.z) > 60) continue;
    if (Math.hypot(x - stall.x, z - stall.z) < BEER_STALL_R + PLANT_GAP || tables.some((p) => Math.hypot(x - p.x, z - p.z) < BEER_TABLE_R)) return true;
  }
  for (const g of grouped()) {
    if (x < g.x0 - reach || x > g.x1 + reach || z < g.z0 - reach || z > g.z1 + reach) continue;
    for (const f of g.list) if (inFootprint(f, x, z, f.kind === 'fair' && !f.name.startsWith('fair-stall') ? reach : PLANT_GAP)) return true;
    if (g.kind !== 'fair') continue;
    // plocha uvnitř kruhu bud (`fairStalls`)
    if (low && ((x - FAIR_CENTER.x) / 42) ** 2 + ((z - FAIR_CENTER.z) / 30) ** 2 < 1) return true;
    if (fairWalks().some((f) => inFootprint(f, x, z, f.name === 'fair-bungee' ? reach : 0))) return true;
  }
  return false;
}
