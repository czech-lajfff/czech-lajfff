/** Sdílený střed panoramatu a malé pomocné funkce pro jeho proud dlaždic. */
export const TITLE_FOCUS = Object.freeze({ x: -720, z: 0 });
export const TITLE_TILE_RADIUS = 500;
export const TITLE_STREAM_INTERVAL_MS = 120;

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
