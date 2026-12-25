// Památky, parky a muzea přidané s atrakcemi (Troja, Výstaviště, Stromovka, Letná, Vítkov, Vinohrady).
// Připojují se na konec LANDMARKS (fotopas, mapa, taxi). Vchody s vstupným řeší src/attractions (nemají `interior`).
// Moderní chráněná díla (Metronom, 1991) nemají vlastní model, jen bod ve fotopasu.
import { loc, t } from '../i18n';
import { districtLandmark } from '../attractions/districtVisitSites';
import type { Landmark } from './landmarks';

import { HOLESOVICE_LANDMARKS } from '../attractions/holesovice';
import { RIVER_BEACH_LANDMARKS } from '../attractions/riverBeachLogic';
import { MUSEUM_LANDMARKS } from '../attractions/catalogMuseums';

export const ATTRACTION_LANDMARKS: Landmark[] = [
  { id: 'zoo', name: 'Zoo Praha (Troja)', lat: 50.11676, lon: 14.41135, kind: 'park', photo: 250, get info() { return loc('Zoologická zahrada v Troji z roku 1931: Údolí slonů, Rezervace Dja, Indonéská džungle, sedačková lanovka.', 'Prague Zoo in Troja, opened in 1931: Elephant Valley, Dja Reserve, Indonesian Jungle and a chairlift.'); } },
  { id: 'troja', name: 'Trojský zámek', lat: 50.11652, lon: 14.41300, kind: 'landmark', photo: 250, get info() { return loc('Barokní letohrádek hraběte Šternberka (1679–1685) s Císařským sálem a francouzskou zahradou.', 'Baroque summer château of Count Sternberg (1679–1685) with the Imperial Hall and formal French garden.'); } },
  { id: 'botanicka', name: 'Botanická zahrada – Fata Morgana', lat: 50.12211, lon: 14.41402, kind: 'park', photo: 200, get info() { return loc('Tropický skleník ve tvaru písmene S v Botanické zahradě Praha v Troji.', 'An S-shaped tropical greenhouse in Prague Botanical Garden in Troja.'); } },
  { id: 'vinice-klara', name: 'Vinice sv. Kláry', lat: 50.11800, lon: 14.41417, kind: 'park', photo: 120, get info() { return loc('Vinice s kaplí sv. Kláry nad Trojou, součást Botanické zahrady.', 'A vineyard with St Clare’s Chapel overlooking Troja, part of the Botanical Garden.'); } },
  { id: 'prumyslovy', name: 'Průmyslový palác', lat: 50.10662, lon: 14.42990, kind: 'landmark', photo: 200, get info() { return t('exhibition.palace.info'); } },
  { id: 'krizik', name: 'Křižíkova fontána', lat: 50.10739, lon: 14.42954, kind: 'activity', photo: 150, get info() { return loc('Hudební fontána Františka Křižíka (1891). Pravidelná show se od roku 2026 nekoná, fontánu lze pronajmout.', 'František Křižík’s musical fountain (1891). Regular shows have not run since 2026; the fountain is available for hire.'); } },
  { id: 'lapidarium', name: 'Lapidárium Národního muzea', lat: 50.10578, lon: 14.43098, kind: 'museum', photo: 100, get info() { return loc('Originály soch z Karlova mostu a pražských kašen. Zavřeno z technických důvodů do odvolání.', 'Original sculptures from Charles Bridge and Prague fountains. Closed for technical reasons until further notice.'); } },
  { id: 'planetarium', name: 'Planetárium Praha', lat: 50.10548, lon: 14.42759, kind: 'museum', photo: 120, get info() { return loc('Kopule s hvězdnou oblohou ve Stromovce, před ní přistávací modul Apollo (model).', 'A star-dome planetarium in Stromovka, with a model Apollo lunar module outside.'); } },
  { id: 'stromovka', name: 'Stromovka (Královská obora)', lat: 50.10500, lon: 14.41900, kind: 'park', photo: 120, get info() { return loc('Bývalá královská obora z roku 1268, největší park v centru Prahy.', 'A former royal game reserve dating from 1268, the largest park in central Prague.'); } },
  { id: 'metronom', name: 'Letenská pláň – Metronom', lat: 50.09490, lon: 14.41590, kind: 'viewpoint', photo: 150, get info() { return loc('Vyhlídka nad Vltavou na místě bývalého Stalinova pomníku. Metronom (1991) je chráněné dílo, v simulaci bez modelu.', 'A viewpoint above the Vltava on the site of the former Stalin monument. The Metronome (1991) is protected by copyright, so it has no 3D model in the simulation.'); } },
  { id: 'vitkov', name: 'Národní památník na Vítkově', lat: 50.08882, lon: 14.44930, kind: 'landmark', photo: 250, get info() { return loc('Funkcionalistický památník (1928–1938) s jezdeckou sochou Jana Žižky. Vstup zdarma.', 'A Functionalist memorial (1928–1938) with the equestrian statue of Jan Žižka. Free admission.'); } },
  { id: 'hydropolis', name: 'Vinohradská vodárna (Hydropolis)', lat: 50.07536, lon: 14.45012, kind: 'landmark', photo: 150, get info() { return loc('Bývalá vodárna z roku 1882, přestavba na vzdělávací centrum Hydropolis (otevření plánované na jaro 2028).', 'A former waterworks from 1882 being converted into the Hydropolis education centre (planned opening spring 2028).'); } },
  ...MUSEUM_LANDMARKS,
  ...HOLESOVICE_LANDMARKS,
  ...RIVER_BEACH_LANDMARKS,
  { id: 'grebovka', lat: 50.06866, lon: 14.44433, kind: 'viewpoint', photo: 150,
    get name() { return t('grebovka.pavilion'); }, get info() { return t('grebovka.pavilionInfo'); } },
  { id: 'grebovka-grotta', lat: 50.06992, lon: 14.44347, kind: 'landmark', photo: 150,
    get name() { return t('grebovka.grotto'); }, get info() { return t('grebovka.grottoInfo'); } },
  { id: 'jewish-museum', get name() { return t('visit.jewishMuseum'); }, lat: 50.08950, lon: 14.41819, kind: 'museum', photo: 150, get info() { return t('visit.jewishMuseumNote'); } },
  { id: 'maisel-synagogue', get name() { return t('visit.maisel'); }, lat: 50.08882, lon: 14.41887, kind: 'church', photo: 150, get info() { return t('visit.maiselNote'); } },
  { id: 'pinkas-synagogue', get name() { return t('visit.pinkas'); }, lat: 50.08928, lon: 14.41700, kind: 'church', photo: 150, get info() { return t('visit.pinkasNote'); } },
  { id: 'klaus-synagogue', get name() { return t('visit.klaus'); }, lat: 50.08987, lon: 14.41721, kind: 'church', photo: 150, get info() { return t('visit.klausNote'); } },
  { id: 'jewish-town-hall', get name() { return t('visit.jewishTownHall'); }, lat: 50.08944, lon: 14.41861, kind: 'landmark', photo: 150, get info() { return t('visit.jewishTownHallNote'); } },
  { id: 'stary-zidovsky-hrbitov', get name() { return t('visit.cemetery'); }, lat: 50.08964, lon: 14.41711, kind: 'landmark', photoHeight: 3, noGameplayTarget: true, get info() { return t('visit.cemeteryNote'); } },
  { id: 'strelecky', lat: 50.08232, lon: 14.40987, kind: 'park', photo: 120,
    get name() { return t('park.strelecky'); }, get info() { return t('park.strelecky.info'); } },
  districtLandmark('savarin'), districtLandmark('celnice'),
  { id: 'hanavsky', lat: 50.09366, lon: 14.41263, kind: 'landmark', photo: 150,
    get name() { return t('exhibition.hanau.name'); }, get info() { return t('exhibition.hanau.info'); } },
];
