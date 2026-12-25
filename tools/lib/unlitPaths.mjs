// Výběr cest bez veřejného osvětlení z prvků OSM (čistá logika pro tools/build-unlit-paths.mjs).
const PATHS = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'service']);

/** seřazená id cest s výslovným `lit=no`, podél kterých se nemají stavět lampy; bez údaje cesta lampy má */
export function unlitPaths(elements) {
  const ids = elements.filter((e) => e.type === 'way' && e.geometry?.length && PATHS.has(e.tags?.highway) && e.tags.lit === 'no').map((e) => e.id);
  return [...new Set(ids)].sort((a, b) => a - b);
}
