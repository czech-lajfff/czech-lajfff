import type { FuelStationRec } from '../../src/data/fuelStations';

type Ring = ArrayLike<number>;
type Poly = { p: Ring; holes?: Ring[] };
type Site = { x: number; z: number } & (Poly | { p?: undefined });
type Building = Poly & { id?: number; t?: string; h?: number; minH?: number };
type Road = { p: Ring; w?: number; t?: string; bridge?: number; tunnel?: number };
export function fuelSiteContains(site: Poly, x: number, z: number): boolean;
export function layoutFuelStations(pois: Site[], buildings: Building[], roads: Road[], noBuild?: Poly[],
  isShop?: (b: Building) => boolean, onPlacement?: (roof: Building, shop?: Building) => void, isRoof?: (b: Building) => boolean): FuelStationRec[];
