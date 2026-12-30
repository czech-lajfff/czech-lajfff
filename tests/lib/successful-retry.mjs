export const isStartupSupplement = pathname => /\/data\/(transit-osm|transit-ferries|unlit-paths)\.json$/.test(pathname);

export function needsRoadRecovery(failed) {
  return failed.status === null && failed.webkitCanceled === true && failed.pathname.endsWith('/data/roads.bin');
}

export function canVerifyCanceledDownload(failed) {
  // WebKit může při lhůtě hlaviček ohlásit požadavek až zároveň se zrušením.
  // Před hlavičkami je u roads.bin nutné navíc ověřit graf i geometrii obou workerů.
  const river = /\/data\/river(-levels)?\.json$/.test(failed.pathname);
  const iprTile = /\/data\/ipr-3d\/t_-?\d+_-?\d+\.bin$/.test(failed.pathname);
  const iprCatalogPart = /\/data\/ipr-3d\/(?:manifest|osm-links)\.[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(failed.pathname);
  return failed.status === 200 || (failed.status === null && (iprTile || iprCatalogPart || river || isStartupSupplement(failed.pathname) || needsRoadRecovery(failed)));
}

/** Přerušené stahování je očekávané jen po úspěšném opakování téhož souboru v téže relaci stránky. */
/** @param {{ sequence: number, generation: number, pathname: string, status: number | null, webkitCanceled?: boolean }} failed
 * @param {{ sequence: number, generation: number, pathname: string, status: number | null }[]} completed
 * @param {ReadonlySet<number>} [verifiedRoads] */
export function hasSuccessfulRetry(failed, completed, verifiedRoads) {
  return canVerifyCanceledDownload(failed) &&
    (!needsRoadRecovery(failed) || verifiedRoads?.has(failed.generation) === true) && completed.some(success =>
    success.sequence > failed.sequence && success.status === 200 &&
    success.generation === failed.generation && success.pathname === failed.pathname);
}
