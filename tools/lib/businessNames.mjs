// Jména firem a provozoven, která OSM vede u obrysu budovy bez značky obchodu nebo firmy (#1223).
// Přehled vyřazených jmen a jmen k posouzení: docs/pravo/jmena-v-dlazdicich.md.
import { sourceName } from '../../src/data/placeNames.mjs';

/** Právní forma obchodní společnosti; velkými písmeny jen na konci a bez mezer, ať nezmizí iniciály. Obecně prospěšné společnosti, spolky a státní podniky sem nepatří. */
const LEGAL_FORM = /,?\s*(?<![\p{L}.])(?:spol\.?\s*(?:s\s*)?r\.\s?o\.?|(?:spol\.?\s*)?s\.\s?r\.\s?o\.?|a\.\s?s\.?|v\.\s?o\.\s?s\.?|k\.\s?s\.?|GmbH|Ltd\.?|LLC|Inc\.|akciová společnost|spol(?:\.|ečnost)\s*s\s+ručením\s+omezeným|(?:S\.R\.O\.|A\.S\.|AG)\s*$)(?!\p{L})/u;

/** Titul před jménem člověka. „Dr.“ chybí záměrně, je i v názvech ulic a škol. */
const PERSON_TITLE = /(?<!\p{L})(?:Mgr|MUDr|MDDr|MVDr|PharmDr|JUDr|PhDr|RNDr|Ing|Bc)(?:\.\s*(?:arch\.\s*)?|\s+)\p{Lu}/u;

/** Ručně ověřený seznam: nájemce, provozovna nebo firma, ne vlastní jméno domu. */
export const BUSINESS_NAMES = new Set([
  'Alpha gym Prague', 'B-CAR', 'Betonárka Metrostav', 'Biofilms Lowfat studios', 'Biofilms rental Praha',
  'Břevnovské řeznictví', 'CLINIQ Dejvice', 'Cordeus', 'DC Vega', 'Dialyzační středisko B-Braun',
  'ERSTE Premier centrum Gestin', 'Elektroline', 'Eurovia', 'FUJIFILM', 'Ferona', 'Fitness Victory',
  'Gallery Of Steel Figures', 'HID Global, branch', 'Hauch gallery', 'Helfi, pohřební služba', 'Hotel Élite',
  'Huricane Factory', 'Husky – centrální sklad', 'Ipodec', 'Klinika JL', 'KodlContemporary', 'Medicom', 'Metrostav',
  'PROTETIKA', 'PVK', 'Pneuservis - Pankrác', 'Prague Fear House', 'Pražská Teplárenská', 'Pražská energetika',
  'Pražské služby', 'Pronto STK', 'Renault', 'River Boats Prague', 'Sauna Spot Dvorce', 'Second Culture',
  'ShowPark Market', 'Surf arena', 'TOP Trans', 'Thrill Park', 'Veolia', 'Veolia voda', 'Wolf Prefa', 'iSure.cz',
  'uniclinic', 'České Radiokomunikace', 'Отель АBE', 'Швейк-тур - экскурсии',
  // Praha 21 a okolí (#1419)
  'Kossuth Rezidence & Wellness Blatov', 'Tvrz Hummer', 'Zákaznické centrum T-LED', 'tankodrom Hummer klubu',
]);

/** Běžně známé jméno místa, ke kterému OSM připsal i provozovatele. */
const PLACE_NAMES = new Map([['Poliklinika Budějovická - MEDICON, a.s.', 'Poliklinika Budějovická']]);

const SCHOOL = /^(?:school|college|university|kindergarten|language_school|music_school)$/;
const isSchool = t => SCHOOL.test(t.amenity ?? '') || SCHOOL.test(t.building ?? '');
/** památky, pomníky (i kameny zmizelých), díla, informační tabule a kostely nesou jméno člověka právem */
const isMemorial = t => Boolean((t.historic && t.historic !== 'no') || t.memorial || t.heritage || t.wikidata || t.wikipedia ||
  t.tourism === 'artwork' || t.tourism === 'information' || t.amenity === 'place_of_worship');

export const isBusinessName = name => BUSINESS_NAMES.has(name) || LEGAL_FORM.test(name);

/** Jméno, které smí do dlaždic. Škola o jméno nepřijde, zmizí z něj jen právní forma. */
export function tileName(tags, poiKind, area = false) {
  const name = sourceName(tags, poiKind);
  if (!name) return undefined;
  if (PLACE_NAMES.has(name)) return PLACE_NAMES.get(name);
  if (BUSINESS_NAMES.has(name)) return undefined;
  if (LEGAL_FORM.test(name)) return isSchool(tags) ? name.replace(LEGAL_FORM, '').trim() || undefined : undefined;
  // náměstí a park se po člověku jmenují běžně
  if (!area && PERSON_TITLE.test(name) && !isMemorial(tags) && !isSchool(tags)) return undefined;
  return name;
}
