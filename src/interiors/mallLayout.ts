import type { TKey } from '../i18n';

export const MALL = 'shopping-centre';
// OSM 4739515581 (hlavní vstup), bod na předprostoru u fasády (bez kolize modelu OSM).
export const MALL_ENTRANCE = [50.072114, 14.4026545] as const;
export type MallFloor = 0 | 1;
export const UPPER_Y = 4.65;
export const yOf = (floor: MallFloor) => floor * UPPER_Y;
export const ROOM = { x0: -15, x1: 15, z0: -14, z1: 14 };
export const ATRIUM = { x0: -3.4, x1: 3.4, z0: -6, z1: 6 };
export const EXIT = { x: 0, z: 12.1 };
export const LIFT = { x: -1.6, z: -12.1 };
export const RAMP_SOUTH = 5.4;
export const RAMP_NORTH = -6.1;
export const LANDING = [7.05, -7.7] as const;
export const ESC_X = [-1.12, 1.12] as const;

export interface MallProduct { key: TKey; price: number }
export interface MallShop {
  floor: MallFloor;
  side: -1 | 1;
  z: number;
  key: TKey;
  tint: string;
  product?: MallProduct;
}

// Ceny: výslovně herní odhady v Kč, v měřítku existujících podniků.
export const SHOPS: readonly MallShop[] = [
  { floor: 0, side: -1, z: 8.7, key: 'mall.grocery', tint: '#397456', product: { key: 'item.rollCheese', price: 45 } },
  { floor: 0, side: -1, z: 0, key: 'mall.clothes', tint: '#b17458' },
  { floor: 0, side: -1, z: -8.7, key: 'mall.drugstore', tint: '#627cac' },
  { floor: 0, side: 1, z: 8.7, key: 'mall.cafe', tint: '#76533e', product: { key: 'item.espresso', price: 59 } },
  { floor: 0, side: 1, z: 0, key: 'mall.electronics', tint: '#506374' },
  { floor: 1, side: -1, z: 8.7, key: 'mall.books', tint: '#296a71' },
  { floor: 1, side: -1, z: 0, key: 'mall.shoes', tint: '#876958' },
  { floor: 1, side: -1, z: -8.7, key: 'mall.home', tint: '#8b7660' },
  { floor: 1, side: 1, z: 8.7, key: 'mall.fastFood', tint: '#ad5b47', product: { key: 'item.cheeseBun', price: 140 } },
  { floor: 1, side: 1, z: 0, key: 'mall.sports', tint: '#475f81' },
];
