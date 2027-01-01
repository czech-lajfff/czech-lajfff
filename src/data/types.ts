import type { GardenRec } from './gardenCodec.mjs';
import type { FuelStationRec } from './fuelStations';
import type { RoofColour } from './roofColoursFile.mjs';

// Formáty herních dat v public/data/ (generuje tools/*, kodek src/data/worldCodec.mjs).
// Všechny souřadnice jsou lokální metry (viz src/geo/proj.ts): x = východ, z = jih.
// Polyline / polygon = ploché pole [x0, z0, x1, z1, ...] s přesností 0,1 m (po dekódování Float32Array).
//
// ---------- Binární formát (verze 1) ----------
// public/data/
//   terrain.bin            TerrainData: hlavička (magic 'PLTR', x0, z0, cell, nx, nz, hladina, měřítko 0,1)
//                          + Int16 výšky v decimetrech, řádky po z (ČÚZK DMR 5G, CC BY 4.0)
//   transit*.json          TransitData po spojení GTFS, OSM a rozpisu přívozů v paměti
//   world/index.json       WorldManifest: mřížka dlaždic, bbox, seznam dlaždic s velikostmi a počty (OSM, ODbL)
//   world/base.bin         BaseData: vrstva načtená vždy celá (voda, mosty, průchody, vstupy metra)
//   world/t_{tx}_{tz}.bin  TileData: obsah dlaždice 500 × 500 m (tx = floor(x / 500), tz = floor(z / 500))
//   world/lod.bin          LodData: zjednodušené obrysy budov celého města pro vzdálený LOD
//   world/overview.bin     OverviewData: zjednodušené plochy a silnice pro mapu celého města
// Společné kódování (viz worldCodec.mjs): magic + verze, tabulka řetězců, souřadnice v dm jako první bod i32
// a delty i16, záznamy s pevnými poli (id f64, výšky u16 v dm, řetězce jako index u16).
// Dlaždice obsahuje budovy a POI podle těžiště/polohy (budova tedy může přesahovat okraj dlaždice),
// silnice, koleje a plochy jsou rozdělené na kusy po dlaždicích (plochy oříznuté obdélníkem dlaždice + 2 m).
// Volitelný konec dlaždice za střešními tagy (v případě adres případně prázdný seznam tagů):
// u32 počet adres; po 13 B: u32 index budovy, u16 index vnější hrany, u16 zlomek hrany,
// u8 výška v cm, u16 index červeného a u16 index modrého čísla ve sdílené tabulce řetězců.

/** souřadnice po dekódování (metry); pipeline pracuje s number[] */
export type Coords = Float32Array;

/** public/data/terrain.bin, tools/build-terrain.mjs (ČÚZK DMR 5G, záloha Copernicus GLO-30) */
export interface TerrainData {
  /** lokální x, z rohu mřížky s indexem [0,0] (jihozápad = min x, min z) */
  x0: number;
  z0: number;
  /** velikost buňky v metrech */
  cell: number;
  nx: number;
  nz: number;
  /** nadmořská výška hladiny Vltavy (m n. m.), y = 0 ve hře */
  waterLevelAsl: number;
  /** výšky v metrech relativně k hladině, řádky po z: h[iz * nx + ix] (v souboru Int16 v dm) */
  heights: Float32Array;
  /** ulice v zářezu (world/streetCut.ts): tady je zem níž, než říká mřížka, a terén se nekreslí */
  cut?: import('../world/streetCut').StreetCut;
}

export type TransitMode = 'tram' | 'metro' | 'funicular' | 'ferry' | 'bus' | 'trolleybus' | 'rail';

export interface TransitStop {
  /** GTFS stop_id */
  id: string;
  name: string;
  /** vzdálenost podél shape v metrech */
  s: number;
  x: number;
  z: number;
  // --- MHD a vlaky (větev E) ---
  /** jízdní doba od první zastávky ve výřezu v sekundách (reprezentativní spoj) */
  t?: number;
}

export interface TransitVariant {
  /** GTFS direction_id */
  dir: 0 | 1;
  headsign: string;
  /** polyline trasy oříznutá na herní oblast (± okraj) */
  shape: number[];
  /** celková délka shape v metrech */
  length: number;
  stops: TransitStop[];
  /** typický denní interval v sekundách (medián odjezdů 7–19 h k datu služby) */
  headwaySec: number;
  /** jízdní doba mezi první a poslední zastávkou ve výřezu v sekundách (z stop_times) */
  runSec: number;
  // --- MHD a vlaky (větev E) ---
  /** první a poslední odjezd z první zastávky ve výřezu (s od půlnoci dne služby, po půlnoci > 86 400) */
  span?: [number, number];
  /** všechny odjezdy z první zastávky ve výřezu (jen noční linky, vlaky a přívozy) */
  deps?: number[];
  /** úseky trasy v tunelu [s0, s1] v metrech (vlaky, podle OSM railway=rail tunnel=yes) */
  tunnels?: [number, number][];
  /**
   * posun koleje vpravo od shape po úsecích (vlaky): lomená čára [s0, off0, s1, off1, …], s = staničení shape (m),
   * off = posun (m) podle kolejí z OSM (jednokolejka ~0, dvoukolejka ~+2), `src/transit/railOffset.mjs`
   */
  railOff?: number[];
}

// --- MHD a vlaky (větev E) ---
/** sezóna linky (přívozy): MM-DD od a do včetně */
export interface TransitSeason { from: string; to: string }
/** zdokumentovaná provozní doba (s od půlnoci); endByMonth = konec podle denního světla po měsících */
export interface TransitHours { weekday: [number, number]; weekend: [number, number]; endByMonth?: number[] }
/** nádraží s odjezdovou tabulí: [čas s od půlnoci, linka, cíl, směr (direction_id), nástupiště] */
export interface RailStation {
  id: string;
  name: string;
  x: number;
  z: number;
  lines: string[];
  departures: [number, string, string, number, string][];
}

export interface TransitRoute {
  /** GTFS route_id */
  id: string;
  /** číslo či písmeno linky, např. "22", "A", "LD", "P5" */
  short: string;
  long: string;
  mode: TransitMode;
  /** #rrggbb */
  color: string;
  textColor: string;
  variants: TransitVariant[];
  // --- MHD a vlaky (větev E) ---
  /** noční linka (GTFS is_night) */
  night?: boolean;
  /** sezónní linka; bez sezóny = celoroční */
  season?: TransitSeason;
  hours?: TransitHours;
  /** linka doplněná ze zdokumentovaného rozpisu (není ve feedu) */
  synthetic?: boolean;
}

export interface MetroStation {
  /** GTFS parent station id */
  id: string;
  name: string;
  /** linky, které stanicí projíždějí, např. ["A","B"] */
  lines: string[];
  x: number;
  z: number;
  /** vstupy z GTFS, jinak z OSM railway=subway_entrance (nejbližší ke stanici, max. 350 m) */
  entrances: { x: number; z: number; name?: string }[];
  /** pořadí stanice na každé lince (index podél linky v rámci výřezu) */
  order: Record<string, number>;
}

/** MHD ve hře: PID GTFS a volitelné doplňky z OSM a rozpisu PID; viz public/data/LICENSE-DATA.md. */
export interface TransitData {
  /** datum služby použité pro výběr spojů, YYYYMMDD */
  serviceDate: string;
  feedVersion: string;
  routes: TransitRoute[];
  metroStations: MetroStation[];
  /** nádraží s odjezdy vlaků S a R (větev E) */
  railStations?: RailStation[];
}

// ---------- world (OSM) ----------

export type AreaKind =
  | 'water' | 'park' | 'grass' | 'forest' | 'cemetery' | 'pitch' | 'playground' | 'vineyard' | 'square' | 'orchard' | 'scrub' | 'flowerbed' | 'plaza'
  | 'railway' | 'industrial' | 'construction' | 'brownfield' | 'allotments' | 'parking' | 'parking_gravel' | 'pitch_turf' | 'pitch_clay' | 'pitch_rubber' | 'pitch_hard' | 'pitch_sand';

export interface BuildingRec {
  id: number;
  /** vnější obrys (CCW nebo CW, runtime normalizuje) */
  p: Coords;
  /** obrys před rozdělením zdi průrazem (doplní se za běhu, src/world/wallGaps.ts): díly zůstanou v jedné čtvrtině dlaždice */
  whole?: Coords;
  /** díry (dvory) */
  holes?: Coords[];
  /** výška střechy nad terénem v metrech */
  h: number;
  /** výška `h` je známá kóta: dům v ní vždy skončí; doplní se až za běhu, src/world/roofHeights.ts */
  fixedTop?: true;
  /** výška střechy nad okapem z IPR (0 = plochá); doplní se až za běhu, src/world/roofHeights.ts */
  rise?: number;
  /** Zaměřený hřeben musí zůstat vidět i v běžném LOD1. */
  keepRidge?: true;
  /** Počet řad průčelí včetně přízemí, který se nesmí odvodit z nové kóty střechy. */
  facadeRows?: number;
  /** barva střechy z ortofota ČÚZK; doplní se až za běhu, src/world/roofHeights.ts */
  roofColour?: RoofColour;
  /** spodní hrana (building:part min_height) */
  minH?: number;
  /** barva fasády #rrggbb, pokud je v OSM */
  c?: string;
  /** barva střechy */
  rc?: string;
  rm?: string;  // roof:material
  built?: string;  // start_date
  /** roof:shape */
  roof?: string;
  name?: string;
  /** typ budovy (building=*) */
  t?: string;
}

export interface RoadRec {
  id: number;
  p: Coords;
  /** šířka v metrech */
  w: number;
  /** highway=* */
  t: string;
  bridge?: 1;
  /** úsek na souvislé ploše u Malovanky (roads/malovankaPlates.ts): povrch kreslí silniční síť jako na zemi, ve výšce plochy */
  plate?: 1;
  tunnel?: 1;
  layer?: number;
  name?: string;
  /** tramvajové koleje v ulici */
  tram?: 1;
  /** průchod budovou / podloubí (tunnel=building_passage, covered) */
  bp?: 1;
  /** podloubí (covered=arcade/colonnade nebo poznámka „podloubí“): budova má v přízemí oblouky, viz world/arcades.ts */
  arc?: 1;
  /** stání podél ulice vlevo / vpravo od směru cesty (chodník je o kus dál od vozovky) */
  pkL?: 1;
  pkR?: 1;
  /** pěší cesta v parku nebo lese (nastaví worker, `world/woodland.ts`; v datech není): sníh na ní nikdo neuklízí */
  green?: 1;
  /** pěší cesta po náměstí (nastaví worker): kolem pásu je stejně vyšlapaná dlažba */
  square?: 1;
  /** auta jsou odsunutá od tramvajových kolejí k chodníku (chodník ještě o metr dál) */
  pkT?: 1;
}

export interface RailRec {
  id: number;
  p: Coords;
  /** railway=* */
  t: string;
  bridge?: 1;
  tunnel?: 1;
}

export type PitchSport = 'soccer' | 'basketball' | 'tennis' | 'volleyball' | 'beachvolleyball' | 'futnet';

/**
 * Rozměry lajnování v m, střed ve světě, dlouhá osa v lokálním +z jako u mobiliáře.
 * Bit 0 v rezervované u16 hlavičce dlaždice značí příponu mimo poziční dodatky:
 * u32 index plochy, u8 sport, f32 × 5 (x, z, h, délka, šířka); na konci u32 počet záznamů.
 * Dlaždice bez hřišť zůstávají bajtově stejné.
 */
export interface PitchRec {
  sport: PitchSport;
  x: number;
  z: number;
  h: number;
  length: number;
  width: number;
}

export interface AreaRec {
  id: number;
  k: AreaKind;
  p: Coords;
  holes?: Coords[];
  name?: string;
  /** Stejný obdélník ve všech oříznutých částech této plochy. */
  pitch?: PitchRec;
  /** park převážně na svahu = zalesněný (nastaví worker podle terénu, `world/woodland.ts`; v datech není) */
  wooded?: boolean;
}

export interface PoiRec {
  id: number;
  x: number;
  z: number;
  /** kategorie: shop, pub, cafe, restaurant, fast_food, museum, attraction, viewpoint, church, theatre, hotel, ... */
  k: string;
  name?: string;
}

export interface SubwayEntrance { x: number; z: number; name?: string }

/** Adresa na vnější hraně budovy téže dlaždice; y je střed horní tabulky nad terénem. */
export interface HouseNumberRec {
  building: number;
  edge: number;
  u: number;
  y: number;
  red: string;
  blue: string;
}

/** public/data/world/t_{tx}_{tz}.bin: obsah jedné dlaždice (OSM, ODbL) */
export interface TileData {
  tx: number;
  tz: number;
  buildings: BuildingRec[];
  /** kusy silnic v dlaždici (dlouhé cesty jsou rozdělené, id se opakuje) */
  roads: RoadRec[];
  rails: RailRec[];
  /** plochy oříznuté na dlaždici (bez vody, ta je v BaseData) */
  areas: AreaRec[];
  pois: PoiRec[];
  /** stromy z OSM: jednotlivé, ze stromořadí (natural=tree_row) a ze sadů [x0, z0, x1, z1, ...] */
  trees: Coords;
  /** ke každému stromu [druh (data/treeKinds.mjs), výška v m nebo 0], výška po 0,2 m */
  treeInfo: Float32Array;
  /** úseky živých plotů z OSM po [x0, z0, x1, z1, výška, druh] */
  hedges: Float32Array;
  /** zahrady a dvorky podle katastru (RÚIAN, vlastní soubor `gardens/`, world/gardens.ts); bez dat chybí */
  gardens?: GardenRec[];
  /** ploty a zdi z OSM po [x0, z0, x1, z1, výška, druh (data/fenceCodec.mjs)], vlastní soubor `fences/` */
  fences?: Float32Array;
  /** stromy v zahradách z modelu povrchu IPR po [x, z, výška, průměr koruny], nejvyšší první; před sázením `gardenTrees()` */
  gardenTrees?: Float32Array;
  /** mobiliář z OSM po [x, z, druh (FURN_KINDS v worldCodec.mjs), natočení v rad]; model hledí do +z */
  furn?: Float32Array;
  /** zaparkovaná auta podél ulic po [x, z, natočení v rad] (obsazená místa, tools/lib/parking.mjs) */
  cars?: Float32Array;
  /** Runtime baseline after mapped-tree filtering, before temporary lamp exclusions. */
  parkingBase?: Float32Array;
  /** Source tile contained mapped slots, including if all were subsequently excluded. */
  parkingMapped?: boolean;
  /** 13 B/záznam + řetězce: u = Uint16/65535, y = Uint8 v cm, prázdné číslo znamená chybějící tabulku. */
  houseNumbers?: HouseNumberRec[];
}

/** public/data/world/base.bin: globální vrstva (OSM, ODbL) */
export interface BaseData {
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** vodní plochy celé (Vltava, rybníky) */
  water: AreaRec[];
  /** silnice na mostech celé (výška desky se interpoluje mezi předmostími) */
  bridges: RoadRec[];
  bridgeRails: RailRec[];
  /** průchody budovami (tunnel=building_passage, podloubí) pro kolize */
  passages: RoadRec[];
  subwayEntrances: SubwayEntrance[];
}

/** zjednodušená budova pro vzdálený LOD: obrys do 8 bodů, velké členité budovy do 32, hradební zdi celý; bez dvorů */
export interface LodBuilding {
  /** OSM id (dolních 32 bitů, jen pro barvu) */
  id: number;
  h: number;
  /** viz BuildingRec.fixedTop */
  fixedTop?: true;
  /** viz BuildingRec.rise */
  rise?: number;
  /** viz BuildingRec.keepRidge */
  keepRidge?: true;
  /** viz BuildingRec.roofColour */
  roofColour?: RoofColour;
  p: Coords;
  c?: string;
  rc?: string;
  rm?: string;  // roof:material
  built?: string;  // start_date
  roof?: string;
  t?: string;
}

/** public/data/world/lod.bin */
export interface LodData { tiles: { tx: number; tz: number; buildings: LodBuilding[] }[] }

/** public/data/world/overview.bin: zjednodušené plochy a silnice celého města (mapa, vzdálený terén) */
export interface OverviewData {
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number };
  areas: AreaRec[];
  roads: RoadRec[];
  rails: RailRec[];
}

/** public/data/world/index.json */
export interface WorldManifest {
  /** Přesné OSM `stars` hotelů; oddělené od bajtů dlaždic, na nichž závisejí otisky IPR. */
  hotelStars?: Record<string, 2 | 3 | 4 | 5>;
  /** Modely čerpacích stanic z OSM; ve starším výřezu mohou chybět. */
  fuelStations?: FuelStationRec[];
  /** Strany cest s doloženým parkovacím pásem; nevytvářet odvozenou pěší trasu. Bit 1 vlevo, 2 vpravo ve směru OSM. */
  parkingNoWalk?: Record<string, number>;
  /** Veřejné výběhy a stojany na sáčky z OSM; koše jsou ve furn. Starší svět tato data nemá. */
  dogPlaces?: { parks: { p: number[]; holes?: number[][] }[]; parkNodes: [number, number][]; bags: [number, number][] };
  version: number;
  /** velikost dlaždice v metrech */
  tileSize: number;
  /** oblast dat v lokálních metrech (bbox + okraj) */
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** rozsah indexů dlaždic (včetně) */
  tiles: { minTx: number; minTz: number; maxTx: number; maxTz: number };
  /** dlaždice s daty: [tx, tz, bajty, budovy] */
  list: [number, number, number, number][];
  /** datum snapshotu OSM (ISO) */
  snapshot: string;
  files: { base: number; lod: number; overview: number };
  counts: Record<string, number>;
}
