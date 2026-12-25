// Po zúžení průhledu nesmí prořídnutí na nízkou/střední kvalitu dosadit jiné stromy.
// Pole clearings drží vynechané pozice v původním (již zamíchaném) pořadí procedurální výsadby.
export function treeCountAtDensity(total: number, fixed: number, density: number, clearings?: Uint32Array): number {
  const cutoff = Math.round((total - fixed + (clearings?.length ?? 0)) * density);
  let removed = 0;
  if (clearings) while (removed < clearings.length && clearings[removed] < cutoff) removed++;
  return Math.min(total, fixed + cutoff - removed);
}
