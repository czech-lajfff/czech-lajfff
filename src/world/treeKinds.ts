// Druhy stromů ve hře: katalog sdílený s pipeline (data/treeKinds.mjs) a za ním druhy, které v dlaždicích nejsou a přidává
// je až výsadba (planting.ts). Katalog pipeline se kvůli nim nemění, jeho změna by zneplatnila otisk vydaných dat.
import { KIND as TILE_KIND, TREE_KINDS as TILE_KINDS, type TreeKind as TileKind } from '../data/treeKinds.mjs';

export { BROAD, NEEDLE, UNKNOWN } from '../data/treeKinds.mjs';
export type TreeKind = TileKind | 'kulovity';
/** pořadí = číslo druhu; druhy z dlaždic mají stejná čísla jako v pipeline */
export const TREE_KINDS: TreeKind[] = [...TILE_KINDS, 'kulovity'];
export const KIND: Record<TreeKind, number> = { ...TILE_KIND, kulovity: TILE_KINDS.length };
/** živý plot: díl s vlastním tvarem, ne strom */
export const isHedge = (kind: number): boolean => kind === KIND.plot || kind === KIND.plot_zeleny;
