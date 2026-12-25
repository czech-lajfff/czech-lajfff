// Body na veřejné straně vstupů podle adres provozovatelů a obrysů OSM (docs/ATTRACTIONS.md).
export const CATALOG_VISIT_DOORS = [
  { venue: 'cathedral', lat: 50.090674, lon: 14.399698, interior: 'vit-cathedral', ticketKey: 'hrad' },
  { venue: 'southTower', lat: 50.090555, lon: 14.400585, interior: 'vit-tower' },
  // Červená: odbočka OSM 335561955 u Staronové synagogy.
  { venue: 'oldNew', lat: 50.0899517, lon: 14.4184802, interior: 'josefov-old-new', ticketKey: 'josefov' },
  { venue: 'spanish', lat: 50.090203, lon: 14.421129, interior: 'josefov-spanish', ticketKey: 'josefov' },
  // Pěší přístup ze Široké k nádvoří Pinkasovy synagogy (OSM 1569568056). Bod je před průčelím: nádvoří samo leží
  // uvnitř obdélníkového modelu synagogy.
  { venue: 'jewishCemetery', lat: 50.0891425, lon: 14.4171151, interior: 'josefov-cemetery', ticketKey: 'josefov' },
  // Visitor centre at Maiselova 15 (OSM 296651277); site ticket offices sell the same combined admission.
  { venue: 'jewishMuseum', lat: 50.0895038, lon: 14.4181915, ticketKey: 'josefov' },
] as const;

/** Muzejní POI v tomtéž bloku nemá nabízet neplacený obecný interiér vedle vstupu do Španělské synagogy. */
export const SPANISH_SYNAGOGUE_MUSEUM_POI = 1269502274;
