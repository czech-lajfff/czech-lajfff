import { TERRAIN_UPLOAD_BYTES } from '../world/Terrain';

/** Sdílený střed panoramatu a malé pomocné funkce pro jeho proud dlaždic. */
export const TITLE_FOCUS = Object.freeze({ x: -720, z: 0 });
export const TITLE_TILE_RADIUS = 500;
export const TITLE_STREAM_INTERVAL_MS = 120;
/** Úvod a konec načítání nahrávají textury po stejných dílech jako snímek hry. */
export const TITLE_UPLOAD_BYTES = TERRAIN_UPLOAD_BYTES;
export const TITLE_UPLOAD_WAIT_MS = 12_000;

/** První snímek úvodu až po nahrání terénu; po limitu kreslit i s nedodělkem, ať nabídka nezůstane prázdná. */
export function titleDrawReady(uploading: boolean, patching: boolean, waitedMs: number): boolean {
  return (!uploading && !patching) || waitedMs >= TITLE_UPLOAD_WAIT_MS;
}

/** Ponechá připravený start světa v paměti, i když se během nabídky načítá centrum panoramatu. */
export function titleUnloadRadius(
  currentRadius: number,
  loadedExtent: number,
  loadRadius: number,
): number {
  return Math.max(currentRadius, loadedExtent + loadRadius + 1);
}

export function titleStreamDue(now: number, last: number): boolean {
  return now - last >= TITLE_STREAM_INTERVAL_MS;
}
