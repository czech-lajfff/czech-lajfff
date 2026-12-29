import { barrandovGround } from '../roads/barrandovGround';
import { trojaGround } from '../roads/trojaGround';
import { kosarekGrass, kosarekStone, tollBankGrass, tollBankStone } from './kosarekBank';
import { tunnelPaving } from './vysehradStreet';
import { bastionLawn } from './vysehradBank';
import { FUNICULAR_LAWN } from './petrinCut';
// Malování textury země (plochy, silnice, koleje, stíny budov) do 2D canvasu. Běží ve workeru
// do OffscreenCanvas: přehledová textura celého města (z overview.bin + LOD obrysů) a detailní textura
// okna kolem hráče (z načtených dlaždic). Řádek 0 obrázku = minZ (sever), sloupec 0 = minX.
import { closeNotches } from './bedShape';
import type { AreaRec, RoadRec, RailRec } from '../data/types';
import { groundPattern, paintStrossGrid } from './groundPatterns';
import { LETNA_GRASS } from '../roads/letnaPortal';
import { RAIL_YARDS } from '../roads/railYards';
import { hitsStrossPaving, STROSS_PAVING } from './strossPaving';
import { paintPitch } from './pitchPaint';
import { isWetBank, SHALLOW, WET_BANK_HEIGHT } from './groundWater';
import type { GardenRec, GardenShape } from '../data/gardenCodec.mjs';
import { gardenMargins, MARGIN, RETREAT } from './gardenMargins';
import { GARDEN_SURFACES, gardenPath, gardenSurface, tintColor } from './gardens';
import { mulberry32, pointInRing } from '../core/util';
import { groundSurfaceStyle, GROUND_SURFACE_COLORS } from './groundSurface';
import { GROUND_MATERIAL, type GroundMaterialMask } from './groundMaterialMask';
import { WALLENSTEIN_FOUNTAIN_WATER } from './landmarkRules';

// Umělý trávník je tlumeně šedozelený a zůstává pod prahem `seasonGreen` v Terrain.ts: nemá růst ani v zimě žloutnout jako živá tráva.
export const AREA_COLORS: Record<string, string> = {
  park: '#6d9a4c', grass: '#78a352', forest: '#4e7a37', cemetery: '#67875a', pitch: '#5f9e4a',
  playground: '#c2a878', vineyard: '#8a9a4a', orchard: '#7a9f50', scrub: '#557f3a', flowerbed: '#a8506e', square: '#c9c0ae', water: '#2f5d70',
  railway: '#918c83', industrial: '#878783', construction: '#ac977b', brownfield: '#9a9279', allotments: '#829157',
  parking: '#797a7b', parking_gravel: '#a29b8d', pitch_turf: '#566760', pitch_clay: '#b67652',
  pitch_rubber: '#a15f52', pitch_hard: '#858789', pitch_sand: '#c4b18e',
};
/** Umělý trávník v lineárním prostoru textury země. Sníh ho podle téhle barvy pozná v detailu i v přehledu (Terrain.ts). */
export const TURF_LINEAR = [1, 3, 5].map((i) => { const c = parseInt(AREA_COLORS.pitch_turf.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
/** vzdálenost barvy, do které je plocha umělý trávník jistě, a od které už jím není */
export const TURF_NEAR = 0.012, TURF_FAR = 0.034;
export const GROUND_COLOR = '#b4ad9f';
/** pěší cesty, stezky a pěší zóny v textuře země */
export const PATH_COLOR = '#c4b9a6';
/** ústí silničních tunelů (konce tunelových úseků velkých silnic), klíč po 10 cm */
export function tunnelEnds(roads: readonly RoadRec[]): Set<string> {
  const out = new Set<string>();
  for (const r of roads) if (r.tunnel && BIG_TUNNEL.has(r.t)) for (const i of [0, r.p.length - 2]) out.add(endKey(r.p, i));
  return out;
}
const BIG_TUNNEL = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const endKey = (p: ArrayLike<number>, i: number): string => `${Math.round(p[i] * 10)},${Math.round(p[i + 1] * 10)}`;
/**
 * Osa zkrácená u ústí tunelu o polovinu šířky, aby se kulatý konec malované silnice nedostal na svah nad portálem.
 * Celá osa, když u ústí nekončí; null, když z ní nic nezbude.
 */
export function openAxis(p: ArrayLike<number>, width: number, ends: ReadonlySet<string>): ArrayLike<number> | null {
  let line = Array.from(p), cut = false;
  for (let side = 0; side < 2; side++) {
    if (ends.has(endKey(line, 0))) {
      cut = true;
      let left = width / 2;
      while (line.length >= 4) {
        const len = Math.hypot(line[2] - line[0], line[3] - line[1]);
        if (len > left) { const t = left / len; line[0] += (line[2] - line[0]) * t; line[1] += (line[3] - line[1]) * t; break; }
        left -= len; line = line.slice(2);
      }
      if (line.length < 4) return null;
    }
    // druhý konec stejně, s obrácenou osou
    line = line.flatMap((_, i) => i % 2 ? [] : [line[line.length - 2 - i], line[line.length - 1 - i]]);
  }
  return cut ? line : p;
}
/** materiál plochy v masce; záhon a umělý trávník mají vlastní číslo, ostatní nedlážděné plochy ne */
export function areaMaterial(a: AreaRec): number {
  if (a.k === 'flowerbed') return GROUND_MATERIAL.bed;
  if (a.k === 'pitch_turf') return GROUND_MATERIAL.turf;
  const surface = groundSurfaceStyle(a);
  return surface && surface !== 'grass' ? GROUND_MATERIAL[surface] : GROUND_MATERIAL.none;
}
// Dvůr 30323556. Zeleň z katastru přesahuje přes vnitřní líc prvního pilíře.
// Pruh mezi 0,2 a 1,4 m za průčelím končí uvnitř pilíře, před ním zůstává tráva.
const ARCADE_PAVING = [1340.48, 541.98, 1341.66, 542.20, 1342.03, 540.24, 1340.85, 540.02];
const PATTERNS = new Set(['allotments', 'brownfield', 'construction', 'railway', 'parking_gravel', 'industrial', 'parking']);
const AREA_ORDER = ['industrial', 'brownfield', 'construction', 'railway', 'allotments', 'square', 'grass', 'park', 'cemetery', 'orchard', 'forest', 'scrub', 'vineyard', 'parking_gravel', 'parking', 'pitch', 'pitch_turf', 'pitch_clay', 'pitch_hard', 'pitch_sand', 'pitch_rubber', 'playground', 'flowerbed', 'water'];
const MAJOR = new Set(['busway', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'residential', 'service', 'living_street']);
/**
 * Lem vozovky v malbě země: u ulic 2 m dlažby, u rychlostních silnic (bez chodníku, silniční síť ho tam také nekreslí) metr asfaltové krajnice.
 * Maska materiálů má tvrdé texely a okraj asfaltu by byl na světlé zemi zubatý. Krajnice proto materiál nemá, kreslí ji hladce vyhlazená
 * barva, a maska sahá o metr dál (`mask`), aby hrana texelů ležela až v zemi stejné barvy.
 */
export const roadVerge = (t: string): { width: number; color: string; material: number; mask: number } => /^(motorway|trunk)/.test(t)
  ? { width: 1, color: '#6a6966', material: GROUND_MATERIAL.none, mask: 2 } : { width: 2, color: '#a39c90', material: GROUND_MATERIAL.shoulder, mask: 2 };
const CENTER_LINE = new Set(['primary', 'secondary', 'trunk', 'tertiary']);

export interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface PaintLayers {
  areas: AreaRec[];
  /** zahrady podle katastru: podklad pod plochami z OSM, které bývají přesnější */
  gardens?: GardenRec[];
  /** zjednodušené zahrady celé mapy pro přehledovou texturu */
  gardenShapes?: GardenShape[];
  roads: RoadRec[];
  rails: RailRec[];
  /** obrysy budov (stín pod budovou) */
  buildings: ArrayLike<number>[];
  materials?: GroundMaterialMask;
  /** výška DMR a hladina konkrétního úseku řeky nebo rybníka; bez nich zůstává staré malování vody */
  heightAt?: (x: number, z: number) => number;
  waterLevelAt?: (x: number, z: number) => number | undefined;
}

/**
 * Koruny lesa shora: dlaždice 64 × 64 m (2 px/m) se skvrnami velikosti koruny (6–9 m) v odstínech zeleně, vyplňuje
 * les a zalesněné parky. Z dálky, kam se stromy nenačítají (Petřín z nábřeží), tak svah působí jako les, ne trávník.
 * Sad má na trávě řady menších korun, jen v přehledové textuře (v okolí hráče stojí stromy samy).
 * Vzor je zarovnaný na světové souřadnice, detailní a přehledová textura navazují. Bez OffscreenCanvas nebo
 * DOMMatrix (starý prohlížeč) zůstane plná barva.
 */
const CANOPY_TILE = 64, CANOPY_PX = 2;
const canopySrcs: Record<string, OffscreenCanvas | null> = {};
function canopyPattern(g: Ctx2D, rect: Rect, sx: number, sz: number, orchard = false): CanvasPattern | null {
  try {
    const id = orchard ? 'orchard' : 'forest';
    let canopySrc = canopySrcs[id];
    if (canopySrc === undefined) {
      canopySrc = typeof OffscreenCanvas === 'undefined' || typeof DOMMatrix === 'undefined' ? null : new OffscreenCanvas(CANOPY_TILE * CANOPY_PX, CANOPY_TILE * CANOPY_PX);
      // willReadFrequently: zdroj vzoru v paměti CPU; akcelerované plátno by se při každé výplni četlo zpět z GPU
      // (Chrome: desítky ms na plochu, přehledová textura se stovkami lesů pak zablokovala worker na desítky sekund)
      const c = canopySrc?.getContext('2d', { willReadFrequently: true });
      if (canopySrc && c) {
        const S = CANOPY_TILE * CANOPY_PX, rnd = mulberry32(4711);
        c.fillStyle = orchard ? AREA_COLORS.orchard : '#3d6230';
        c.fillRect(0, 0, S, S);
        const shades = ['#4e7a37', '#557f3a', '#466f33', '#5d8842', '#43692f'];
        // sad: mřížka 9 × 9 stromů (~7 m), les: 150 korun náhodně
        for (let i = 0; i < (orchard ? 81 : 150); i++) {
          const x = orchard ? (((i % 9) + 0.3 + rnd() * 0.4) / 9) * S : rnd() * S, y = orchard ? ((Math.floor(i / 9) + 0.3 + rnd() * 0.4) / 9) * S : rnd() * S;
          const r = (orchard ? 2 + rnd() * 0.6 : 3 + rnd() * 1.5) * CANOPY_PX;
          c.fillStyle = shades[Math.floor(rnd() * shades.length)];
          // přes okraj dlaždice i z druhé strany (vzor bez švů)
          for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { c.beginPath(); c.arc(x + dx, y + dy, r, 0, Math.PI * 2); c.fill(); }
        }
      } else canopySrc = null;
      canopySrcs[id] = canopySrc;
    }
    if (!canopySrc) return null;
    const pat = g.createPattern(canopySrc, 'repeat');
    if (!pat) return null;
    const k = 1 / CANOPY_PX;
    pat.setTransform(new DOMMatrix().translate(-rect.minX * sx, -rect.minZ * sz).scale(sx * k, sz * k));
    return pat;
  } catch {
    return null;
  }
}

/** Namaluje vrstvy do obdélníku `rect` na canvas S × S px. */
export function paintGround(g: Ctx2D, rect: Rect, S: number, L: PaintLayers): void {
  const mask = L.materials;
  const sx = S / (rect.maxX - rect.minX), sz = S / (rect.maxZ - rect.minZ);
  const tx = (x: number) => (x - rect.minX) * sx;
  const tz = (z: number) => (z - rect.minZ) * sz;
  const m = 60; // okraj pro výběr prvků
  const hit = (p: ArrayLike<number>, pad: number) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i < p.length; i += 2) { const x = p[i], z = p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; }
    return c >= rect.minX - pad && a <= rect.maxX + pad && d >= rect.minZ - pad && b <= rect.maxZ + pad;
  };
  g.fillStyle = GROUND_COLOR;
  g.fillRect(0, 0, S, S);
  const pathPoly = (p: ArrayLike<number>) => {
    g.moveTo(tx(p[0]), tz(p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(tx(p[i]), tz(p[i + 1]));
    g.closePath();
  };
  // zalesněný park (na svahu, world/woodland.ts) má zem jako les
  const kind = (a: AreaRec) => (a.wooded || a.k === 'scrub' ? 'forest' : a.k);
  // Hranice náměstí (plaza) zahrnuje i vozovky a parky; použij ji jen jako podklad pod
  // konkrétnějšími plochami, silnicemi a zelení níže. Zůstane tak povrch i v otevřených částech,
  // kde OSM nemá jemnější polygon chodníku.
  const plazas = L.areas.filter((a) => a.k === 'plaza' && hit(a.p, m));
  const areas = L.areas.filter((a) => a.k !== 'plaza' && hit(a.p, m)).sort((a, b) => AREA_ORDER.indexOf(kind(a)) - AREA_ORDER.indexOf(kind(b)));
  const waterAreas = areas.filter(a => a.k === 'water' && !WALLENSTEIN_FOUNTAIN_WATER.has(a.id));
  const fills = new Map<string, string | CanvasPattern>();
  const fill = (k: string) => {
    let v = fills.get(k);
    if (!v) {
      v = groundPattern(g, k, AREA_COLORS[k], rect.minX, rect.minZ, sx, sz);
      fills.set(k, v);
    }
    return v;
  };
  for (const a of plazas) {
    const surface = groundSurfaceStyle(a);
    if (!surface) continue;
    g.beginPath();
    pathPoly(a.p);
    for (const h of a.holes ?? []) pathPoly(h);
    g.fillStyle = surface === 'paving' && sx >= 0.8
      ? fillSurfacePaving(g, rect, sx, sz)
      : GROUND_SURFACE_COLORS[surface];
    g.fill('evenodd');
    mask?.polygon(a.p, a.holes ?? [], areaMaterial(a));
  }
  for (const a of L.gardenShapes ?? []) { g.beginPath(); pathPoly(a.p); g.fillStyle = tintColor(a.tint); g.fill(); }
  if (L.gardens) paintGardens(g, L.gardens, L.buildings.filter((p) => hit(p, 4)), (p) => hit(p, 0), tx, tz, sx, pathPoly, mask);
  if (mask && hit(ARCADE_PAVING, 0) && L.roads.some((r) => r.arc && r.id === 1170982752)) {
    g.beginPath(); pathPoly(ARCADE_PAVING);
    g.fillStyle = GROUND_SURFACE_COLORS.paving;
    g.fill();
    mask.polygon(ARCADE_PAVING, [], GROUND_MATERIAL.paving);
  }
  let canopy: CanvasPattern | string | undefined, orchard: CanvasPattern | string | undefined;
  const marked = new Map<string, AreaRec[]>();
  for (const a of areas) {
    if (a.k === 'water') continue;
    g.beginPath();
    pathPoly(a.k === 'flowerbed' ? closeNotches(a.p) : a.p);
    for (const h of a.holes ?? []) pathPoly(h);
    const surface = groundSurfaceStyle(a);
    if (surface === 'paving') g.fillStyle = sx < 0.8 ? GROUND_SURFACE_COLORS.paving : fillSurfacePaving(g, rect, sx, sz);
    else if (surface) g.fillStyle = GROUND_SURFACE_COLORS[surface];
    else if (a.k === 'orchard' && sx < 0.8) g.fillStyle = orchard ??= canopyPattern(g, rect, sx, sz, true) ?? AREA_COLORS.orchard;
    else if (PATTERNS.has(a.k)) g.fillStyle = sx < 0.8 && a.k !== 'allotments' ? AREA_COLORS[a.k] : fill(a.k);
    else g.fillStyle = (kind(a) === 'forest' ? (canopy ??= canopyPattern(g, rect, sx, sz) ?? AREA_COLORS.forest) : AREA_COLORS[kind(a)]) ?? '#999';
    g.fill('evenodd');
    mask?.polygon(a.k === 'flowerbed' ? closeNotches(a.p) : a.p, a.holes ?? [], areaMaterial(a));
  }
  for (const p of [bastionLawn, FUNICULAR_LAWN, kosarekGrass, kosarekStone, tollBankStone, tollBankGrass]) if (hit(p,0)) {
    g.beginPath();
    pathPoly(p);
    g.fillStyle = p === kosarekStone || p === tollBankStone ? '#a09786' : AREA_COLORS.grass;
    g.fill();
    mask?.polygon(p,[],GROUND_MATERIAL.none);
  }
  if (waterAreas.length) paintWater(g, waterAreas, rect, S, sx, sz, tx, tz, L.heightAt, L.waterLevelAt,
    L.heightAt && L.waterLevelAt ? AREA_COLORS.water : fill('water'), mask);
  // Ořez součtem dílů (ne evenodd: překryv u okrajů dlaždic by vytvořil díru).
  // Bez ořezu široký tah přetéká mimo OSM povrch, zejména když chybí sousední dlaždice.
  for (const a of areas) if (a.pitch) {
    const p = a.pitch, key = `${a.id}:${p.x}:${p.z}`;
    const group = marked.get(key);
    if (group) group.push(a); else marked.set(key, [a]);
  }
  for (const group of marked.values()) {
    const a = group[0], p = a.pitch!;
    g.save();
    g.beginPath();
    for (const part of group) pathPoly(part.p); // shodný směr prstenců po ořezu v pipeline
    g.clip();
    paintPitch(g, p, a.k, tx(p.x), tz(p.z), sx, sz);
    g.restore();
  }
  // silnice: nejdřív chodníkový lem, pak asfalt
  // Štěrkové lože pod povrchovou železnicí; mosty, tunely a tramvaje nejsou náspy.
  // Jedna cesta plátna pro všechny úseky, přejezdy následně zakryje povrch silnice.
  g.beginPath();
  let tracks = false;
  for (const r of L.rails) if (r.t === 'rail' && !r.bridge && !r.tunnel && hit(r.p, m)) {
    tracks = true;
    mask?.stroke(r.p, 4.2, GROUND_MATERIAL.none, false);
    g.moveTo(tx(r.p[0]), tz(r.p[1]));
    for (let i = 2; i < r.p.length; i += 2) g.lineTo(tx(r.p[i]), tz(r.p[i + 1]));
  }
  if (tracks) {
    g.lineJoin = 'round'; g.lineCap = 'butt';
    g.lineWidth = Math.max(1, 4.2 * sx); g.strokeStyle = sx < 0.8 ? '#80796f' : fill('railway'); g.stroke();
    if (sx > 0.8) {
      g.lineWidth = 2.55 * sx; g.strokeStyle = '#68625a';
      g.setLineDash([0.30 * sx, 0.48 * sx]); g.stroke(); g.setLineDash([]);
    }
  }
  // nástupiště nádraží: z dálky a z výšky, kde dlaždice nemá podrobné silnice
  for (const { platforms } of RAIL_YARDS) for (const { rows } of platforms) {
    const ring = [...rows.flatMap(([x, z]) => [x, z]), ...[...rows].reverse().flatMap(([, , x, z]) => [x, z])];
    if (!hit(ring, m)) continue;
    mask?.polygon(ring, [], GROUND_MATERIAL.none);
    g.beginPath(); pathPoly(ring); g.fillStyle = '#aaa294'; g.fill();
  }
  const roads = L.roads.filter(r => !r.tunnel && !r.bridge && r.id !== 926293978 && hit(r.p, m)).map(barrandovGround).map(trojaGround);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const stroke = (p: ArrayLike<number>, w: number, color: string) => {
    g.beginPath();
    g.moveTo(tx(p[0]), tz(p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(tx(p[i]), tz(p[i + 1]));
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, w * sx);
    g.stroke();
  };
  // tráva nad ústím Letenského tunelu: konec silnice se do ní nemaluje, zůstává plocha pod ním
  const portal = hit(LETNA_GRASS, 0);
  const major = (paint: () => void) => {
    if (!portal) { paint(); return; }
    g.save(); g.beginPath(); g.rect(0, 0, S, S); pathPoly(LETNA_GRASS); g.clip('evenodd');
    paint();
    g.restore();
  };
  const ends = tunnelEnds(L.roads);
  major(() => { for (const r of roads) if (MAJOR.has(r.t)) {
    const verge = roadVerge(r.t), p = openAxis(r.p, r.w + verge.mask * 2, ends);
    if (!p) continue;
    stroke(p, r.w + verge.width * 2, verge.color);
    mask?.stroke(p, r.w + verge.mask * 2, verge.material, true, true);
  } });
  for (const r of roads) if (!MAJOR.has(r.t)) {
    const ordinaryPath = r.t !== 'steps' && r.t !== 'cycleway';
    stroke(r.p, r.w, r.t === 'steps' ? '#9c9284' : r.t === 'cycleway' ? '#9c8a7a' : PATH_COLOR);
    mask?.stroke(r.p, r.w, ordinaryPath ? GROUND_MATERIAL.path : GROUND_MATERIAL.none);
  }
  // Přemalujeme podklad i malované pěšiny jednou souvislou maskou, ne vzorem pro každý polygon.
  // Vozovky, značení a tramvajový pás kreslíme až navrch. Živou geometrii chodníků neměníme.
  if (hitsStrossPaving(rect)) {
    g.save();
    g.beginPath();
    for (const [i, [x, z]] of STROSS_PAVING.entries()) {
      if (i === 0) g.moveTo(tx(x), tz(z)); else g.lineTo(tx(x), tz(z));
    }
    g.closePath();
    g.clip();
    paintStrossGrid(g, rect.minX, rect.minZ, sx, sz);
    mask?.polygon(STROSS_PAVING.flat(), [], GROUND_MATERIAL.none);
    g.restore();
  }
  major(() => { for (const r of roads) if (MAJOR.has(r.t)) {
    const p = openAxis(r.p, r.w, ends);
    if (!p) continue;
    stroke(p, r.w, r.t === 'service' || r.t === 'living_street' ? '#6b6a68' : '#55575b');
    mask?.stroke(p, r.w, GROUND_MATERIAL.none);
  } });
  if (portal) mask?.polygon(LETNA_GRASS, [], GROUND_MATERIAL.none);
  // středová čára hlavních ulic (jen v detailu)
  if (sx > 0.8) {
    g.setLineDash([3 * sx, 6 * sx]);
    major(() => { for (const r of roads) if (CENTER_LINE.has(r.t)) stroke(r.p, 0.25, '#d8d4c8'); });
    g.setLineDash([]);
  }
  // tramvajový pás (koleje samotné kreslí Transit z GTFS)
  for (const r of L.rails) if (r.t === 'tram' && !r.tunnel && !r.bridge && hit(r.p, m)) {
    stroke(r.p, 2.6, '#6a6560');
    mask?.stroke(r.p, 2.6, GROUND_MATERIAL.none);
  }
  // V tunelu se cesty standardně vynechávají. Pod kolejemi ponecháme původní výšky DMR.
  if (hit(tunnelPaving,0)) {
    g.beginPath(); pathPoly(tunnelPaving); g.fillStyle = '#373638'; g.fill();
    mask?.polygon(tunnelPaving,[],GROUND_MATERIAL.none);
  }
  // stín pod budovami
  g.fillStyle = 'rgba(70,64,56,0.55)';
  for (const p of L.buildings) if (hit(p, 20)) { g.beginPath(); pathPoly(p); g.fill(); }
}

/** Zahrady: každá má svůj odstín trávníku, zblízka i dlažbu u domu, cestičku od vrátek a záhony podél plotu. */
function paintGardens(g: Ctx2D, all: GardenRec[], buildings: ArrayLike<number>[], hit: (p: ArrayLike<number>) => boolean, tx: (x: number) => number, tz: (z: number) => number, sx: number,
  pathPoly: (p: ArrayLike<number>) => void, mask?: GroundMaterialMask): void {
  const strokes = (lines: number[][], width: number, color: string) => {
    if (!lines.length) return;
    g.beginPath();
    for (const [ax, az, bx, bz] of lines) { g.moveTo(tx(ax), tz(az)); g.lineTo(tx(bx), tz(bz)); }
    g.strokeStyle = color; g.lineWidth = width * sx; g.stroke();
  };
  const gardens = all.filter((a) => hit(a.p)), open = gardens.filter((a) => a.k === 'green' || a.k === 'court');
  const margins = new Map(gardenMargins(open, all, buildings).map((lines, i) => [open[i], lines]));
  g.lineCap = 'butt';
  for (const a of gardens) {
    g.beginPath();
    pathPoly(a.p);
    for (const h of a.holes) pathPoly(h);
    const look = gardenSurface(a);
    g.fillStyle = look.base;
    g.fill('evenodd');
    // Zjednodušený obrys zeleně by nechal u zdi a u sousední zahrady holý proužek. Na chodník pruh nesmí (gardenMargins.ts).
    const margin = margins.get(a);
    if (margin) { strokes(margin.spread, MARGIN, look.base); strokes(margin.retreat, RETREAT, GROUND_COLOR); }
    // `ground` by v Ultra dostal kresbu mozaiky, trávu a stébla kreslí jen plocha bez určeného materiálu
    const material = look.paved ? GROUND_MATERIAL[look.paved] : GROUND_MATERIAL.none;
    mask?.polygon(a.p, a.holes, material);
    // Maska musí jít s barvou až na kraj pruhu, jinak by v mezeře u zdi vyšly kostky místo desek nebo trávy.
    for (const line of margin?.spread ?? []) mask?.stroke(line, MARGIN, material, false);
    for (const line of margin?.retreat ?? []) mask?.stroke(line, RETREAT, GROUND_MATERIAL.ground, false);
    if (sx < 0.8 || a.k === 'green' || a.k === 'court') continue;
    g.save();
    g.clip('evenodd');
    strokes(look.beds, 2.2, GARDEN_SURFACES.bed);
    strokes(look.terraces, 2.8, GARDEN_SURFACES.paving);
    const path = gardenPath(a);
    if (path) strokes([path], 1.2, GARDEN_SURFACES.paving);
    g.restore();
    // Masku nejde oříznout obrysem zahrady, dlažba proto dostane jen vnitřní polovinu pruhu.
    if (mask) for (const [ax, az, bx, bz] of look.terraces) {
      const l = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / l, nz = (ax - bx) / l;
      const x = (ax + bx) / 2 + nx * 0.1, z = (az + bz) / 2 + nz * 0.1; // dům může stát i v díře zahrady
      const k = pointInRing(x, z, a.p) && !a.holes.some((h) => pointInRing(x, z, h)) ? 0.7 : -0.7;
      mask.stroke([ax + nx * k, az + nz * k, bx + nx * k, bz + nz * k], 1.4, GROUND_MATERIAL.paving, false);
    }
    if (path) mask?.stroke(path, 1.2, GROUND_MATERIAL.paving, false);
  }
}

function fillSurfacePaving(g: Ctx2D, rect: Rect, sx: number, sz: number): CanvasPattern | string {
  return groundPattern(g, 'square-paving', GROUND_SURFACE_COLORS.paving, rect.minX, rect.minZ, sx, sz);
}

/** Kreslí jen skutečně zatopené pixely. Nad hladinou se zachová dříve namalovaný břeh; těsně nad ní se
 * jeho vlastní materiál ztmaví jako mokrý okraj. Ořezáváme do obálky vody, nikoli do celé textury města. */
function paintWater(g: Ctx2D, areas: AreaRec[], rect: Rect, S: number, sx: number, sz: number,
  _tx: (x: number) => number, _tz: (z: number) => number, heightAt: PaintLayers['heightAt'],
  waterLevelAt: PaintLayers['waterLevelAt'], fallback: string | CanvasPattern, mask?: GroundMaterialMask): void {
  if (!heightAt || !waterLevelAt) {
    g.fillStyle = fallback;
    drawWaterAreas(g, areas, _tx, _tz);
    for (const a of areas) mask?.polygon(a.p, a.holes ?? [], GROUND_MATERIAL.none);
    return;
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const a of areas) for (let i = 0; i < a.p.length; i += 2) {
    minX = Math.min(minX, a.p[i]); maxX = Math.max(maxX, a.p[i]);
    minZ = Math.min(minZ, a.p[i + 1]); maxZ = Math.max(maxZ, a.p[i + 1]);
  }
  const x0 = Math.max(0, Math.floor((minX - rect.minX) * sx)), y0 = Math.max(0, Math.floor((minZ - rect.minZ) * sz));
  const x1 = Math.min(S, Math.ceil((maxX - rect.minX) * sx)), y1 = Math.min(S, Math.ceil((maxZ - rect.minZ) * sz));
  const width = x1 - x0, height = y1 - y0;
  if (width <= 0 || height <= 0) return;
  let canvas: OffscreenCanvas | HTMLCanvasElement;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(width, height);
  else {
    const doc = (g.canvas as HTMLCanvasElement).ownerDocument;
    if (!doc) { g.fillStyle = fallback; drawWaterAreas(g, areas, _tx, _tz); return; }
    canvas = doc.createElement('canvas'); canvas.width = width; canvas.height = height;
  }
  const w = canvas.getContext('2d', { willReadFrequently: true }) as Ctx2D | null;
  if (!w) { g.fillStyle = fallback; drawWaterAreas(g, areas, _tx, _tz); return; }
  const waterRect = { minX: rect.minX + x0 / sx, minZ: rect.minZ + y0 / sz };
  const wx = (x: number) => (x - waterRect.minX) * sx, wz = (z: number) => (z - waterRect.minZ) * sz;
  w.fillStyle = groundPattern(w, 'water', AREA_COLORS.water, waterRect.minX, waterRect.minZ, sx, sz);
  drawWaterAreas(w, areas, wx, wz);
  const image = w.getImageData(0, 0, width, height), under = g.getImageData(x0, y0, width, height), rgba = image.data, base = under.data;
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const i = (py * width + px) * 4;
    if (!rgba[i + 3]) continue;
    const x = waterRect.minX + (px + 0.5) / sx, z = waterRect.minZ + (py + 0.5) / sz;
    const level = waterLevelAt(x, z);
    if (level === undefined) {
      if (mask && rgba[i + 3] >= 128) mask.data[(y0 + py) * S + x0 + px] = GROUND_MATERIAL.none;
      continue;
    }
    const ground = heightAt(x, z), rise = ground - level;
    if (rise > WET_BANK_HEIGHT) rgba[i + 3] = 0;
    else if (isWetBank(ground, level) || rise > -SHALLOW) {
      // Zachová kámen, půdu nebo trávu pod vodním polygonem místo modře namalovaného břehu.
      rgba[i] = Math.round(base[i] * 0.62);
      rgba[i + 1] = Math.round(base[i + 1] * 0.62);
      rgba[i + 2] = Math.round(base[i + 2] * 0.62);
      // pod vodou tráva neroste
      if (rise <= 0 && mask && rgba[i + 3] >= 128) mask.data[(y0 + py) * S + x0 + px] = GROUND_MATERIAL.none;
    } else if (mask && rgba[i + 3] >= 128) mask.data[(y0 + py) * S + x0 + px] = GROUND_MATERIAL.none;
  }
  w.putImageData(image, 0, 0);
  g.drawImage(canvas, x0, y0);
}

function drawWaterAreas(g: Ctx2D, areas: AreaRec[], tx: (x: number) => number, tz: (z: number) => number): void {
  for (const a of areas) {
    g.beginPath();
    g.moveTo(tx(a.p[0]), tz(a.p[1]));
    for (let i = 2; i < a.p.length; i += 2) g.lineTo(tx(a.p[i]), tz(a.p[i + 1]));
    g.closePath();
    for (const h of a.holes ?? []) {
      g.moveTo(tx(h[0]), tz(h[1]));
      for (let i = 2; i < h.length; i += 2) g.lineTo(tx(h[i]), tz(h[i + 1]));
      g.closePath();
    }
    g.fill('evenodd');
  }
}
