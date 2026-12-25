/**
 * Cesty bez veřejného osvětlení podle OSM (`public/data/unlit-paths.json`, sestavuje tools/build-unlit-paths.mjs):
 * `d` = seřazená id, každé jako rozdíl od předchozího. Chybějící nebo poškozený soubor = prázdná množina.
 */
export function decodeUnlitPaths(file: unknown): ReadonlySet<number> {
  const deltas = (file as { v?: number; d?: unknown } | null)?.d, ids = new Set<number>();
  if (!Array.isArray(deltas)) return ids;
  let id = 0;
  for (const d of deltas) {
    if (!Number.isInteger(d) || d < 0) return new Set();
    ids.add(id += d as number);
  }
  return ids;
}
