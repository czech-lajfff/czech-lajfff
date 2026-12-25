// Komerční kategorie ze zdrojových tagů i z binárních dlaždic.
const businesses = new Set((
  'shop mall supermarket kiosk retail commercial restaurant pub bar cafe fast_food food_court ice_cream ' +
  'fuel bank atm bureau_de_change pharmacy chemist hotel hostel guest_house botel motel ' +
  'cinema bicycle_rental car_rental boat_rental ski_rental dive_centre taxi nightclub casino gambling ' +
  'coworking_space vehicle_inspection car_wash payment_centre internet_cafe money_transfer'
).split(' '));

export const commercialKind = k => businesses.has(k);

// Muzeum/galerie/divadlo může být veřejnou institucí i názvem prodejny či placené atrakce.
// Staré dlaždice nemají tagy provozovatele. Vlastní jméno přebíráme jen u známých institucí
// a památek, jinak Places použije přeloženou kategorii. Nejde o hledání značek v textu.
// Městské instituce: https://praha.eu/documents/d/praha/brozura-pusobnost-clenu-rady-hmp-cerven-2024 (str. 11).
const culturalNames = new Set([
  'Museum Kampa', 'Archa', 'Galerie Rudolfinum', 'Galerie hlavního města Prahy', 'Galerie Akademie múzických umění',
  'Dům fotografie', 'Galerie Josefa Sudka', 'Moderní galerie AVU', 'Galerie Roberta Guttmanna',
  'Židovské muzeum', 'Náprstkovo muzeum', 'Národní muzeum', 'Národní technické muzeum',
  'Národní zemědělské muzeum', 'Muzeum Bedřicha Smetany', 'Muzeum Antonína Dvořáka',
  'Muzeum Policie ČR', 'Muzeum města Prahy', 'Poštovní muzeum', 'Muzeum městské hromadné dopravy v Praze',
  'Muzeum hlavního města Prahy - Dům U Zlatého prstenu', 'Národopisné muzeum - Musaion',
  'Obrazárna Pražského hradu', 'Císařská konírna', 'Strahovská obrazárna', 'Lobkovický palác',
  'Národní galerie v Praze - Salmovský palác', 'Národní galerie v Praze - Schwarzenberský palác',
  'Národní galerie v Praze - Šternberský palác', 'Národní galerie v Praze - Palác Kinských',
  'Národní galerie v Praze - Klášter sv. Anežky České', 'Národní galerie v Praze - Veletržní palác',
  'Kryt Folimanka', 'Colloredo - Mansfeldský palác', 'Památník Jaroslava Ježka (Modrý pokoj)',
  'Gorlice', 'Vyšehradské kasematy', 'Gotický sklep', 'Podskalská celnice na Výtoni',
  'Galerie Vyšehrad', 'Památník národního písemnictví', 'Historie Karlovy Univerzity',
  'Hrdličkovo muzeum člověka', 'Chlupáčovo muzeum historie Země', 'Mapová sbírka Přírodovědecké fakulty UK',
  'Vojenský historický ústav Praha', 'CAMP - Centrum architektury a městského plánování', 'CNB Visitor Centre',
  'Národní divadlo', 'Divadlo Na zábradlí', 'Divadlo V Dlouhé', 'Divadlo Minor', 'Divadlo Disk',
  'Divadlo Spejbla a Hurvínka', 'Studio Ypsilon', 'Hudební divadlo Karlín', 'Dejvické divadlo',
  'Žižkovské divadlo Járy Cimrmana', 'Divadlo Karla Hackera', 'Divadlo pod Palmovkou', 'Divadlo Gong',
  'Divadlo ABC', 'Divadlo Komedie', 'Rokoko', 'Činoherní klub', 'Švandovo divadlo',
]);

const culturalKind = k => k === 'museum' || k === 'theatre' || k === 'gallery';

// Dlaždice z mezipaměti mohou být starší než manifest. V běžící hře proto
// nebereme seznam exportu jako důkaz původu jednotlivého jména.
export function poiName(k, name) {
  if (!name || commercialKind(k)) return undefined;
  if (culturalKind(k) && !culturalNames.has(name)) return undefined;
  return name;
}

export function commercialTags(tags) {
  return Boolean(tags.brand || tags['brand:wikidata'] || (tags.shop && tags.shop !== 'no') ||
    (tags.craft && tags.craft !== 'no') || tags.office === 'company' ||
    commercialKind(tags.amenity) || commercialKind(tags.tourism) || tags.tourism === 'apartment' ||
    commercialKind(tags.building) || commercialKind(tags['building:part']) || commercialKind(tags.landuse));
}

export function sourceName(tags, poiKind) {
  if (!tags.name || commercialTags(tags) || commercialKind(poiKind)) return undefined;
  // Jméno stavby či plochy patří k obrysu, není to popisek dveří. Neznámé
  // jméno divadla nebo muzea samo o sobě nedokládá komerční provoz.
  if (poiKind === undefined) return tags.name;
  // POI mohou pojmenovat dveře. U kulturní kategorie bez doloženého
  // provozovatele tam dál používáme konzervativní pravidlo pro názvy.
  const publicInstitution = ['public', 'government', 'municipal', 'university'].includes(tags['operator:type']);
  return publicInstitution ? tags.name : poiName(poiKind, tags.name);
}
