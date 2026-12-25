import { CATALOG_TOWERS } from '../attractions/catalogTowers';
// Kurátorovaný seznam míst pro fotopas, mapu a interakce (podmnožina docs/ATTRACTIONS.md).
// Souřadnice WGS84. 3D modely na míru jen pro historická volná díla (autorské právo, § 33 AZ).
// Strahov a NTM nemají `interior`: vlastní interiéry se vstupným řeší src/attractions.
import { loc, t } from '../i18n';
import { ATTRACTION_LANDMARKS } from './attractionLandmarks';

export type LandmarkKind = 'landmark' | 'viewpoint' | 'museum' | 'church' | 'park' | 'activity' | 'transport' | 'shop';

export interface Landmark {
  id: string;
  name: string;
  lat: number;
  lon: number;
  kind: LandmarkKind;
  /** odměna za první fotku ve fotopasu (Kč) */
  photo?: number;
  /** výška cíle pro fotopas nad terénem, výchozí 12 m */
  photoHeight?: number;
  /** Excludes a site from rewarded objectives and taxi destinations (e.g. memorial sites). */
  noGameplayTarget?: boolean;
  /** krátký popis do telefonu / mapy */
  info: string;
  /** typ interiéru, pokud jde vejít */
  interior?: 'church' | 'museum' | 'tower' | 'shop' | 'pub' | 'cafe' | 'mall' | 'theatre' | 'municipal-house';
  /** pevná poloha dveří [východ, jih] v metrech od počátku, když nejbližší stěna z OSM leží uvnitř modelu */
  door?: readonly [number, number];
  /** vyhlídka: výška kamery nad terénem při výstupu */
  viewHeight?: number;
}

/** Oficiální základní vstupné na Petřínskou rozhlednu; Prague City Tourism, ověřeno 22. 12. 2026. */
export const PETRIN_TOWER_PRICE = 250;

/** Vstupné na věžové vyhlídky; Petřín má doložené základní vstupné, ostatní věže herní paušál. */
export const towerAdmissionFee = (lm: Pick<Landmark, 'id'>): number => lm.id === 'petrin' ? PETRIN_TOWER_PRICE : 120;

export const LANDMARKS: Landmark[] = [
  { id: 'orloj', name: 'Staroměstský orloj a radnice', lat: 50.08700, lon: 14.42078, kind: 'landmark', photo: 300, get info() { return loc('Astronomický orloj z roku 1410. Každou celou hodinu od 8:00 do 23:00 se v okénkách objevují apoštolové.', 'The Astronomical Clock from 1410. The Apostles appear in the windows on the hour from 08:00 to 23:00.'); }, interior: 'tower', viewHeight: 60 },
  { id: 'tyn', name: 'Týnský chrám', lat: 50.08778, lon: 14.42275, kind: 'church', photo: 250, get info() { return loc('Gotický chrám Matky Boží před Týnem s věžemi vysokými 80 m.', 'The Gothic Church of Our Lady before Týn, with towers 80 m tall.'); } },
  { id: 'hus', name: 'Pomník mistra Jana Husa', lat: 50.08773, lon: 14.42113, kind: 'landmark', photo: 150, get info() { return loc('Secesní pomník od Ladislava Šalouna (1915).', 'Art Nouveau memorial by Ladislav Šaloun (1915).'); } },
  { id: 'karluv-most', name: 'Karlův most', lat: 50.08645, lon: 14.41140, kind: 'landmark', photo: 300, get info() { return loc('Kamenný most ze 14. století s 30 sochami. Sáhni na sv. Jana Nepomuckého pro štěstí.', 'A 14th-century stone bridge lined with 30 statues. Touch St John of Nepomuk for luck.'); } },
  { id: 'stm-vez', name: 'Staroměstská mostecká věž', lat: 50.08627, lon: 14.41385, kind: 'viewpoint', photo: 150, get info() { return loc('Gotická věž na staroměstském konci Karlova mostu.', 'The Gothic tower at the Old Town end of Charles Bridge.'); }, interior: 'tower', viewHeight: 32 },
  { id: 'mm-vez', name: 'Malostranská mostecká věž', lat: 50.08648, lon: 14.40618, kind: 'viewpoint', photo: 150, get info() { return loc('Vyhlídka nad střechami Malé Strany.', 'A viewpoint overlooking the rooftops of Malá Strana.'); }, interior: 'tower', viewHeight: 30 },
  { id: 'hrad', name: 'Pražský hrad', lat: 50.09040, lon: 14.39860, kind: 'landmark', photo: 400, get info() { return loc('Hradní komplex na Hradčanech. Střídání stráží od 9:00 do 18:00 vždy v celou hodinu.', 'The castle complex in Hradčany. The guard changes on the hour from 09:00 to 18:00.'); } },
  { id: 'vit', get name() { return t('visit.cathedral'); }, lat: 50.09088, lon: 14.40050, kind: 'church', photo: 400, get info() { return t('visit.cathedralInfo'); } },
  { id: 'zlata', name: 'Zlatá ulička', lat: 50.09200, lon: 14.40450, kind: 'landmark', photo: 150, get info() { return loc('Drobné domky v hradbách Hradu.', 'Tiny houses built into the castle walls.'); } },
  { id: 'prasna', name: 'Prašná brána', lat: 50.08710, lon: 14.42750, kind: 'viewpoint', photo: 200, get info() { return loc('Pozdně gotická věž z roku 1475, začátek Královské cesty.', 'A late-Gothic tower from 1475, marking the start of the Royal Route.'); }, interior: 'tower', viewHeight: 37 },
  { id: 'obecni', name: 'Obecní dům', lat: 50.08765, lon: 14.42815, kind: 'landmark', photo: 200, get info() { return t('municipal.catalogue'); }, interior: 'municipal-house' },
  { id: 'vaclavak', name: 'Václavské náměstí, socha sv. Václava', lat: 50.07978, lon: 14.42972, kind: 'landmark', photo: 200, get info() { return loc('Bulvár dlouhý 750 m, místo dějinných událostí.', 'A 750 m boulevard and the scene of historic events.'); } },
  { id: 'nm', name: 'Národní muzeum', lat: 50.07895, lon: 14.43075, kind: 'museum', photo: 250, get info() { return loc('Historická budova z roku 1891. V geologické expozici jsou minerály a meteorit.', 'The historic building dates from 1891. Its geology exhibition features minerals and a meteorite.'); }, interior: 'museum' },
  { id: 'nd', name: 'Národní divadlo', lat: 50.08105, lon: 14.41355, kind: 'landmark', photo: 250, get info() { return loc('Zlatá kaplička nad Vltavou. „Národ sobě“.', 'The Golden Chapel above the Vltava, bearing the motto “The Nation to Itself”.'); }, interior: 'theatre' },
  { id: 'tancici', name: 'Tančící dům', lat: 50.07548, lon: 14.41397, kind: 'landmark', photo: 200, get info() { return loc('Dekonstruktivistická stavba z let 1992–1996.', 'A deconstructivist building from 1992–1996.'); } },
  { id: 'rudolfinum', name: 'Rudolfinum', lat: 50.08998, lon: 14.41538, kind: 'landmark', photo: 150, get info() { return loc('Neorenesanční koncertní síň, sídlo České filharmonie.', 'A Neo-Renaissance concert hall, home to the Czech Philharmonic.'); }, interior: 'theatre' },
  { id: 'staronova', get name() { return t('visit.oldNew'); }, lat: 50.09009, lon: 14.41861, kind: 'church', photo: 200, get info() { return t('visit.oldNewNote'); } },
  { id: 'klementinum', name: 'Klementinum', lat: 50.08635, lon: 14.41643, kind: 'museum', photo: 200, get info() { return loc('Barokní knihovní sál, do kterého se při prohlídce nahlíží ode dveří.', 'The Baroque Library Hall, viewed from the doorway on tours.'); }, interior: 'museum' },
  { id: 'lennon', name: 'Lennonova zeď', lat: 50.08618, lon: 14.40672, kind: 'activity', photo: 150, get info() { return loc('Zeď plná vzkazů a graffiti na Kampě.', 'A wall covered in messages and graffiti on Kampa.'); } },
  { id: 'kampa', name: 'Kampa a Čertovka', lat: 50.08560, lon: 14.40750, kind: 'park', photo: 150, get info() { return loc('Ostrov s parkem, pěšími cestami podél Čertovky a otáčejícím se kolem Velkopřevorského mlýna.', 'An island with a park, footpaths along the Čertovka channel and the turning wheel of the Grand Priory Mill.'); } },
  { id: 'mikulas-ms', name: 'Kostel sv. Mikuláše (Malá Strana)', lat: 50.08801, lon: 14.40342, kind: 'church', photo: 200, get info() { return loc('Vrchol pražského baroka se zelenou kopulí.', 'A high point of Prague Baroque, crowned by a green dome.'); }, interior: 'church', door: [-1331.3, -52.2] },
  { id: 'mikulas-sm', name: 'Kostel sv. Mikuláše (Staré Město)', lat: 50.08826, lon: 14.41962, kind: 'church', photo: 120, get info() { return loc('Barokní kostel K. I. Dientzenhofera na Staroměstském náměstí.', 'A Baroque church by K. I. Dientzenhofer on Old Town Square.'); }, interior: 'church' },
  { id: 'petrin', name: 'Petřínská rozhledna', lat: 50.08353, lon: 14.39508, kind: 'viewpoint', photo: 300, photoHeight: 58, get info() { return loc('Ocelová rozhledna z roku 1891 inspirovaná Eiffelovou věží. Za vstupné se dostaneš na vyhlídku.', 'A steel tower from 1891 inspired by the Eiffel Tower. A ticket gives access to the viewpoint.'); }, interior: 'tower', viewHeight: 52.7 },
  { id: 'strahov', name: 'Strahovský klášter', lat: 50.08608, lon: 14.38950, kind: 'museum', photo: 200, get info() { return loc('Premonstrátský klášter s proslulou knihovnou.', 'A Premonstratensian abbey famous for its historic library.'); } },
  { id: 'loreta', name: 'Loreta', lat: 50.08914, lon: 14.39187, kind: 'church', photo: 150, get info() { return loc('Poutní místo se zvonkohrou.', 'A pilgrimage site known for its carillon.'); } },
  { id: 'valdstejn', name: 'Valdštejnská zahrada', lat: 50.08960, lon: 14.40620, kind: 'park', photo: 120, get info() { return loc('Barokní zahrada se sala terrenou a pávy.', 'A Baroque garden with a sala terrena and peacocks.'); } },
  { id: 'vysehrad', name: 'Vyšehrad, bazilika sv. Petra a Pavla', lat: 50.06440, lon: 14.41780, kind: 'church', photo: 300, get info() { return loc('Bájné sídlo kněžny Libuše, Slavín a kasematy.', 'The legendary seat of Princess Libuše, with the Slavín cemetery and casemates.'); } },
  { id: 'naplavka', name: 'Náplavka', lat: 50.07000, lon: 14.41430, kind: 'activity', photo: 120, get info() { return loc('Nábřeží podél Vltavy s pěší cestou a běžeckým okruhem.', 'A stretch of the Vltava riverbank with a footpath and a running loop.'); } },
  { id: 'slovansky', name: 'Slovanský ostrov – šlapadla', lat: 50.07900, lon: 14.41180, kind: 'activity', photo: 100, get info() { return loc('Půjčovna šlapadel a lodiček.', 'Pedal boat and rowing boat hire.'); } },
  { id: 'letna', name: 'Letenské sady', lat: 50.09500, lon: 14.41900, kind: 'park', photo: 150, get info() { return loc('Park nad Vltavou s výhledem na mosty a pivní zahrádkou.', 'A park above the Vltava with bridge views and a beer garden.'); } },
  { id: 'ntm', name: 'Národní technické muzeum', lat: 50.09760, lon: 14.42580, kind: 'museum', photo: 150, get info() { return loc('Hala dopravy s auty, lokomotivami a letadly.', 'The Transport Hall with cars, locomotives and aircraft.'); } },
  { id: 'hlavak', name: 'Hlavní nádraží (Fantova budova)', lat: 50.08310, lon: 14.43520, kind: 'transport', photo: 120, get info() { return loc('Secesní nádražní budova od Josefa Fanty.', 'The Art Nouveau station building designed by Josef Fanta.'); } },
  { id: 'lanovka', name: 'Lanovka na Petřín (Újezd)', lat: 50.08085, lon: 14.40405, kind: 'transport', photo: 100, get info() { return loc('Lanová dráha Újezd – Nebozízek – Petřín, provoz obnoven 22. 9. 2026.', 'The Újezd – Nebozízek – Petřín funicular, back in service since 22 September 2026.'); } },
];

/** Memorial sites remain on the map but are not reward or mission targets. */
export const isGameplayTarget = (landmark: Landmark): boolean => !landmark.noGameplayTarget;

// atrakce (Troja, Výstaviště, Stromovka, Vítkov…): src/data/attractionLandmarks.ts
LANDMARKS.push(...ATTRACTION_LANDMARKS);

LANDMARKS.push({
  id: 'spanelska-synagoga', lat: 50.09036, lon: 14.42085, kind: 'church', photo: 200,
  get name() { return t('landmark.spanishSynagogue'); },
  get info() { return t('landmark.spanishSynagogueInfo'); },
});

LANDMARKS.push({ id: 'zofin', lat: 50.079010, lon: 14.412857, kind: 'landmark', photo: 150,
  get name() { return t('photo.zofin'); }, get info() { return t('photo.zofin.info'); } });
LANDMARKS.push(...CATALOG_TOWERS);
