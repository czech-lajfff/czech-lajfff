import { drawSgraffito } from './smetanaSgraffito';
// Doplněk Ultra „fasády“: stáhne povrchy a předá Buildings.ts kusy shaderu (docs/ULTRA-POVRCHY.md).
import type { IUniform } from 'three';
import { dataPath } from '../../data/dataPath';
import { decodeFetchJson, fetchIdleBytes } from '../../data/idleFetch';
import { FACADE_SURFACES, SHUTTER_SLOT, facadeGlsl } from './facadeShader';
import { arcadeTrim, nearArcades } from './arcadeTrim';
import { ultraVaults } from './arcadeVaults';
import { addGableFrames } from './gableFrames';
import { paintHouses } from './houseTones';
import { roofProps } from './roofProps';
import { addShopKinds, frontShops, openFronts, readShops, shopVertex, type ShopFile, type ShopTable } from './shopKinds';
import { loadSurfaceArrays } from './surfaceArrays';
import { retryDelay } from '../tileRetry';

export interface FacadeKit {
  glsl: typeof facadeGlsl;
  shutterSlot: string;
  uniforms: Record<string, IUniform>;
  paintHouses: typeof paintHouses;
  addGableFrames: typeof addGableFrames;
  shops: ShopTable;
  shopVertex: string;
  addShopKinds: typeof addShopKinds;
  frontShops: typeof frontShops;
  openFronts: typeof openFronts;
  roofProps: typeof roofProps;
  nearArcades: typeof nearArcades;
  arcadeTrim: typeof arcadeTrim;
  vaults: typeof ultraVaults;
}

async function loadShops(): Promise<ShopTable> {
  const res = await fetchIdleBytes(`${dataPath}ultra/shops.json`, { idleMs: 4000, label: 'shops.json' });
  if (!res.ok) throw new Error(`shops.json: HTTP ${res.status}`);
  return readShops(decodeFetchJson<ShopFile>(res.bytes!));
}

/** Bez seznamu provozoven mají výlohy obvyklou směs druhů; kvůli výpadku nesmí chybět celé fasády. */
export async function shopsOrNone(): Promise<ShopTable> {
  try { return await loadShops(); } catch { await new Promise((done) => setTimeout(done, retryDelay(1))); }
  try { return await loadShops(); } catch (e) { console.warn('Seznam provozoven se nestáhl, výlohy mají obvyklou směs druhů.', e); return new Map(); }
}

export async function loadFacadeKit(): Promise<FacadeKit> {
  const plaster = FACADE_SURFACES.indexOf('plaster');
  const [{ a, b }, shops] = await Promise.all([
    loadSurfaceArrays(FACADE_SURFACES, undefined, (pixels, size, layer) => { if (layer === plaster) drawSgraffito(pixels, size); }),
    shopsOrNone(),
  ]);
  return { glsl: facadeGlsl, shutterSlot: SHUTTER_SLOT, uniforms: { uSurfA: { value: a }, uSurfB: { value: b } }, paintHouses, addGableFrames, shops, shopVertex, addShopKinds, frontShops, openFronts, roofProps, nearArcades, arcadeTrim, vaults: ultraVaults };
}
