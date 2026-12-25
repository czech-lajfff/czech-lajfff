import bridgeTiles from './iprBridgeTiles.json';
import catalogParts from './iprCatalogParts.json';
import { iprCatalogFiles } from './iprCatalogParts.mjs';
import { iprBuildingFile, iprTileRecord } from './iprTileFiles.mjs';
import rawBuildingTiles from './iprBuildingTiles.json';
import { unpackIprRegistry, type IprBuildingRegistry } from './iprRegistryPack.mjs';
import { tileFile, unpackWorld } from './worldCodec.mjs';
import { networkDeadline } from './networkDeadline';
import { iprDigest } from './iprDigest';

import { bindIprBuildingTile, decodeIprTile, IPR3_QUANTIZATION, IPR3_VERSION, type IprFace } from './ipr3dCodec.mjs';
import { unpackIprFile } from './iprPack.mjs';

export { decodeIprTile } from './ipr3dCodec.mjs';
export { iprDigest } from './iprDigest';
export type { IprFace, RoofPoint } from './ipr3dCodec.mjs';

const parts: Readonly<Record<string, string | undefined>> = catalogParts;
let buildingSelectionCache: IprBuildingRegistry | null = null;
function getBuildingSelection(): IprBuildingRegistry {
  if (!buildingSelectionCache) {
    const raw = rawBuildingTiles as unknown;
    buildingSelectionCache = typeof raw === 'string' ? unpackIprRegistry(raw) : raw as IprBuildingRegistry;
  }
  return buildingSelectionCache;
}

export const isIprBuildingTile = (file: string): boolean => !!getBuildingSelection()[file]?.length;
export const isSelectedIprBuilding = (file: string, id: number): boolean => !!getBuildingSelection()[file]?.some(item => item.id === id);

export class IprFetchError extends Error {
  constructor(readonly file: string, readonly status: number | null, cause?: unknown) {
    const reason = cause && typeof cause === 'object' && 'name' in cause ? cause.name : 'chyba sítě';
    super(status === null ? `IPR3: ${file}, ${reason}.` : `IPR3: ${file}, HTTP ${status}.`, { cause });
  }
  get temporary(): boolean {
    return this.status === null || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

/**
 * Lhůty načítání IPR (#260, D186). Katalogy mají desítky KiB (JSON do 31 KiB), BIN do 16 KiB gzip
 * (nejvýš asi 18 KiB bez komprese). Přerušit se smí jen zaseknutý přenos, nikoli pomalý:
 * - IPR_HEADERS_MS: od odeslání do hlaviček, jako dosud;
 * - IPR_IDLE_MS: nejdelší doba bez příchozích bajtů těla. I při 128 kbit/s dorazí blok 16 KiB do 1 s,
 *   3 s bez jediného bajtu je tedy zaseknutí. Celkovou dobu přenosu neomezujeme.
 * Měříme jen čas, kdy vlákno skutečně běželo: časovač opožděný o víc než IPR_LAG_MS znamená zahlcené
 * vlákno (pomalý stroj, Mesa), nikoli přenos, a kontrola se jen odloží, aby dostaly přednost čekající
 * části těla. Zobrazení náhrady řídí nezávisle waitForIpr.
 */
export const IPR_HEADERS_MS = 3000;
export const IPR_IDLE_MS = 3000;

/** Jediný způsob čtení souboru IPR (katalogy oddílů, BIN dlaždic i mostu): lhůta na hlavičky
 * a lhůta nečinnosti těla. Chyba sítě, lhůta a stav HTTP vedou na IprFetchError. */
export async function readIprFile(base: string, file: string): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const { signal } = controller;
  const fail = (cause: unknown) => { throw new IprFetchError(file, null, signal.aborted ? signal.reason : cause); };
  const watch = networkDeadline(IPR_HEADERS_MS, () => new DOMException('Vypršela lhůta pro načtení IPR.', 'TimeoutError'));
  const timeout = watch.timeout.catch(cause => {
    controller.abort(cause);
    throw new IprFetchError(file, null, cause);
  });
  try {
    const response = fetch(`${base}ipr-3d/${file}`, { signal }).then(res => {
      if (signal.aborted) {
        void res.body?.cancel().catch(() => {});
        throw signal.reason;
      }
      return res;
    }).catch(fail);
    const res = await Promise.race([response, timeout]);
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new IprFetchError(file, res.status);
    }
    watch.touch();
    if (!res.body) return await Promise.race([res.arrayBuffer().catch(fail), timeout]);
    const reader = res.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read().catch(fail), timeout]);
      if (done) break;
      watch.touch();
      chunks.push(value);
      length += value.byteLength;
    }
    const out = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
    return out.buffer;
  } finally {
    watch.stop();
  }
}

export async function readIprJson(base: string, file: string): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await readIprFile(base, file)));
}

type CatalogTile = { file: string; slots: number[]; bytes: number; sha256: string };
type CatalogObject = { slot: number; id: number; second?: { id: number }; members?: string[] };
type Catalog = { objects?: CatalogObject[]; tiles: CatalogTile[]; sources: Record<string, string>; buildings: unknown[] };

/** Jedna dvojice katalogů na vyžádaný oddíl ve workeru. Dočasný výpadek uvolní pouze neúspěšný soubor. */
export function buildingIprLoader(base: string, datum: number, terrainSha: string | null) {
  const files = new Map<string, Promise<unknown>>();
  function readJson(file: string): Promise<unknown> {
    let result = files.get(file);
    if (!result) {
      result = readIprJson(base, file).catch(error => {
        if (error instanceof IprFetchError && error.temporary) files.delete(file);
        throw error;
      });
      files.set(file, result);
    }
    return result;
  }
  const catalogs = new Map<string, Promise<Catalog | null>>();
  function getCatalog(file: string): Promise<Catalog | null> {
    const [manifestFile, linksFile] = iprCatalogFiles(parts[file]);
    const cached = catalogs.get(manifestFile);
    if (cached) return cached;
    const catalog = Promise.all([readJson(manifestFile), readJson(linksFile)]).then(([rawManifest, rawLinks]) => {
      const manifest = rawManifest as {
        version: number; waterLevelAsl: number; terrainSha256: string; unitsPerMeter: number;
        horizontalEpsg: number; verticalEpsg: number; objects?: CatalogObject[]; tiles: CatalogTile[];
      } | null;
      const links = rawLinks as { version: number; sources: Record<string, string>; buildings: unknown[] } | null;
      if (manifest?.version !== IPR3_VERSION || manifest.waterLevelAsl !== datum || manifest.terrainSha256 !== terrainSha ||
        manifest.unitsPerMeter !== IPR3_QUANTIZATION || manifest.horizontalEpsg !== 5514 || manifest.verticalEpsg !== 5705 ||
        !Array.isArray(manifest.tiles) || links?.version !== 1 || !links.sources || !Array.isArray(links.buildings)) return null;
      return { objects: manifest.objects, tiles: manifest.tiles, sources: links.sources, buildings: links.buildings };
    }).catch(error => {
      if (error instanceof IprFetchError && error.temporary) { catalogs.delete(manifestFile); throw error; }
      return null;
    });
    catalogs.set(manifestFile, catalog);
    return catalog;
  }
  return async (tx: number, tz: number, osmDigest: () => Promise<string | null>): Promise<Map<number, IprFace[]> | null> => {
    const file = tileFile(tx, tz), selection = getBuildingSelection()[file];
    if (!terrainSha || !selection?.length) return null;
    const catalog = await getCatalog(file);
    if (!catalog) return null;
    const path = iprBuildingFile(tx, tz, bridgeTiles);
    const tile = iprTileRecord(catalog.tiles, path), osmSha = catalog.sources[`world/${file}`];
    const approved = new Map(selection.map(({ slot, id }) => [slot, id]));
    if (!tile || !Array.isArray(tile.slots) || tile.slots.length !== approved.size ||
      new Set(tile.slots).size !== approved.size || !tile.slots.every((slot: number) => approved.has(slot)) ||
      !tile.sha256 || !osmSha) return null;
    // Oba objekty mají společný slot a jediný otisk BIN. Neúplný
    // katalog nesmí aktivovat ani jednu část.
    for (const row of selection) if (row.secondIprId !== undefined) {
      if (!Array.isArray(catalog.objects)) return null;
      const matches = catalog.objects.filter(o => o?.slot === row.slot);
      if (matches.length !== 1 || matches[0].id !== row.iprId || matches[0].second?.id !== row.secondIprId) return null;
    }
    for (const row of selection) if (row.secondOsmId !== undefined) {
      if (!Array.isArray(catalog.objects)) return null;
      const source = catalog.objects.filter(o => o?.slot === row.slot);
      const links = catalog.buildings as { slot: number; id: number; secondOsmId?: number }[];
      const link = links.find(l => l?.slot === row.slot);
      if (source.length !== 1 || source[0].id !== row.iprId || source[0].second ||
          JSON.stringify(source[0].members) !== '["id","secondOsmId"]' ||
          link?.id !== row.id || link.secondOsmId !== row.secondOsmId ||
          links.some(l => l !== link && (l?.id === row.secondOsmId || l?.secondOsmId === row.secondOsmId))) return null;
    }
    // Obal IPRZ nejdřív rozbalit: délka a SHA-256 v katalogu patří rozbaleným bajtům.
    const fetched = await readIprFile(base, path);
    let tileBytes: ArrayBuffer;
    try { tileBytes = unpackIprFile(fetched); } catch { return null; }
    if (tileBytes.byteLength !== tile.bytes || await iprDigest(tileBytes) !== tile.sha256 || await osmDigest() !== osmSha) return null;
    try {
      return bindIprBuildingTile(decodeIprTile(tileBytes, tx, tz), approved, catalog.buildings);
    } catch { return null; }
  };
}

/** Jednorázové načtení pro samostatné kontroly. Worker používá sdílený katalog a rozlišuje dočasné chyby. */
export async function loadBuildingIpr(base: string, tx: number, tz: number, datum: number, terrainSha: string | null,
  osmTile: () => Promise<ArrayBuffer>): Promise<Map<number, IprFace[]> | null> {
  try { return await buildingIprLoader(base, datum, terrainSha)(tx, tz, async () => iprDigest(await unpackWorld(await osmTile()))); }
  catch { return null; }
}
