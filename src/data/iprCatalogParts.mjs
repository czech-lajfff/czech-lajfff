// iprCatalogParts.json: logické jméno světa → stálý název oddílu střech.
// Např. {"t_2_-2.bin":"p1-01"}. Bez záznamu platí původní dvojice.
export function iprCatalogFiles(part) {
  if (part === undefined) return ['manifest.json', 'osm-links.json'];
  if (typeof part !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(part)) {
    throw new Error('Neplatný název oddílu IPR3.');
  }
  return [`manifest.${part}.json`, `osm-links.${part}.json`];
}
