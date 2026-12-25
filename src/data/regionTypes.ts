// Formáty dat low-detail okolí Prahy a letiště (public/data/region/, generuje tools/build-region.mjs).
// Souřadnice jsou lokální metry (src/geo/proj.ts), polyline / polygon = ploché pole [x0, z0, x1, z1, ...].
//
// public/data/region/
//   terrain.bin     TerrainData (stejný formát jako terrain.bin, buňka 50 m), Copernicus GLO-30 DEM;
//                   uvnitř a kolem herní oblasti napojeno na DMR 5G (ČÚZK), areál letiště zarovnaný do roviny
//   landcover.png   indexovaný PNG REGION_TEX² px (řádek 0 = sever), ESA WorldCover 2021 (CC BY 4.0)
//   lines.bin       hlavní silnice, železnice, řeky (OSM, ODbL), kodek src/data/regionCodec.mjs
//   airport.json    AirportData: dráhy, pojezdové dráhy, odbavovací plochy a budovy letiště (OSM, ODbL)

export interface RunwayEnd {
  /** označení konce dráhy, např. "06" */
  id: string;
  /** práh dráhy (lokální m) */
  x: number;
  z: number;
  /** zeměpisný kurz přistání na tento práh v radiánech (0 = sever, π/2 = východ) */
  course: number;
}

export interface RunwayRec {
  /** např. "06/24" */
  ref: string;
  /** šířka v m */
  w: number;
  /** délka v m */
  length: number;
  /** dva konce dráhy */
  ends: [RunwayEnd, RunwayEnd];
}

export interface AirportBuilding {
  p: number[];
  holes?: number[][];
  /** výška v m */
  h: number;
  /** terminal | hangar | tower | building */
  k: 'terminal' | 'hangar' | 'tower' | 'building';
  name?: string;
}

export interface AirportData {
  /** datum snapshotu OSM (ISO) */
  snapshot: string;
  /** nadmořská výška roviny letiště nad hladinou Vltavy ve hře (y) v referenčním bodě a sklon */
  plane: { x0: number; z0: number; y0: number; gx: number; gz: number };
  /** vnější obrys areálu (aerodrome) */
  aerodrome: number[];
  runways: RunwayRec[];
  /** pojezdové dráhy: osa a šířka */
  taxiways: { w: number; p: number[] }[];
  /** odbavovací plochy (apron) a obratiště (blast pad) */
  aprons: { p: number[]; holes?: number[][] }[];
  buildings: AirportBuilding[];
  /** stání letadel: poloha nosu a kurz (rad, směr ven ze stání) */
  stands: { x: number; z: number; h: number }[];
}
