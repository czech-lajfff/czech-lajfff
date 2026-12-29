// Pravidla, které OSM budovy nahrazují vlastní modely památek (sdílí Landmarks, kolize i worker světa).
import { CLAM_DATUM, CLAM_FRAME } from './clamGallasPlan';
import { toLocal } from '../geo/proj';
import { pointInRing } from '../core/util';
import { BUTTRESS_SITE } from './castle/cathedralPiers';
import { isMooredShip } from './shipShape';
import { GATE_AT } from './brickGatePlan';
import { ZOFIN } from './zofinLayout';
import { ST_URSULA_ANGLE, ST_URSULA_CENTER, ST_URSULA_DEPTH, ST_URSULA_WIDTH } from './stUrsulaLayout';

/**
 * Petřínská rozhledna: v OSM plné jehlany 0–40 a 35–60 m, nahrazuje je příhradová konstrukce. Platí pro dlaždice,
 * kolize i LOD bloky (geometrické pravidlo, jehlany nemají v LOD stabilní tvar).
 */
const REPLACED: [number, number][] = [
  [50.08351, 14.39509], // Petřínská rozhledna
].map(([lat, lon]) => toLocal(lat, lon));

/**
 * Gotické věže (#45): OSM je modeluje po částech (tělo, ochoz, nárožní věžičky, střecha), ale střechy kreslí
 * hrubě (valbová střecha nejvýš 4,5 m, jehlan jen do 1,2 × šířky), takže z věží zbyly hranaté bloky. Vlastní
 * model stojí na místě a v natočení OSM části `ref` a všechny části `ids` skrýváme v dlaždicích (LOD0), LOD
 * blocích, vzdáleném LOD i v kolizích (kolizi dodá vlastní model).
 *
 * Rámec věže (lokální ENU, x = východ, z = jih): `c` střed a `a` úhel lokální osy x (směr [cos a, sin a] v rovině
 * x–z) podle nejmenšího opsaného obdélníku části `ref`, `w` × `d` jeho rozměry. Ověřuje `tests/unit/towers.test.ts`
 * proti datům dlaždic.
 */
export interface TowerSite {
  key: string;
  /** jméno věže v OSM (Landmarks.sites, tests/dev/landmarks.mjs) */
  name: string;
  /** Mimo Ultra vrhá podrobný model stín úrovní 1. Jen tam, kde snímky před a po neukázaly rozdíl (tests/dev/landmark-shadows.mjs). */
  coarseShadow?: boolean;
  /** OSM část, podle které je rámec (pomník Jana Husa nemá v OSM budovu, rámec je podle uzlu sochy) */
  ref?: number;
  c: [number, number];
  a: number;
  w: number;
  d: number;
  /** OSM části, které vlastní model nahrazuje */
  ids: number[];
  /** poloměr kontroly polohy skrytých budov, když první bod obrysu leží daleko od rámce */
  reach?: number;
  /** Shodná silueta a pata zástupce i modelu, přechody bez prolnutí. */
  discreteLod?: boolean;
  /** pata = povrch ve středu rámce (pomník bez OSM částí na svažitém náměstí; stupně sahají `under` pod patu) */
  onGround?: boolean;
  /** Nevytvářet zástupce drobné památky před načtením dlaždice. */
  noProxy?: boolean;
  /** Měřítko prahů pro stavby drobné nebo sevřené mezi domy, jejichž fasádní členění mizí dříve. */
  detailScale?: number;
  /** Na vodě je y = 0 modelu hladina, základy nadále sahají pod terén. */
  atWaterLevel?: boolean;
  /** Pata z výškového modelu budov IPR (m nad počátkem), když ji svah pod budovou nedovolí odhadnout z terénu. */
  datum?: number;
}

export const LORETA_CENTER: [number, number] = [-2131.4, -194.7];

export const TOWERS: TowerSite[] = [
  // Východní část 179183377 zůstává v dlaždici se střechou IPR 84959.
  { key: 'betlemskaKaple', name: 'Betlémská kaple', c: [-273.15, 350.85], a: -0.09066, w: 35.76, d: 34.13,
    ids: [173149696] },
  // Rámec podél křídel; +z čelem k výstavišti. Nízké OSM přístavky jsou sokl křídel a vstupní hala.
  { key: 'industrialPalace', name: 'Průmyslový palác', c: [611.05, -2121.55], a: -0.4207, w: 242.6, d: 88,
    ids: [9113424, 167050653, 949629835, 464768020, 464768021, 464768023, 464768024, 464768025, 464768026,
      464768027, 464768028, 464768029, 464768030, 464768031, 464768032, 464768033, 464768034,
      662061835, 662061836, 662061837, 662061838] },
  { key: 'hanauPavilion', name: 'Hanavský pavilon', c: [-621, -685], a: -0.553, w: 16, d: 14,
    ids: [28701169], onGround: true },
  // Havlíčkovy sady: altán nad vinicí a umělá jeskyně s kašnou (rámec podle rovné strany nádrže 211273222, +z do parku).
  { key: 'vineyardPavilion', detailScale: 0.3, name: 'Viniční altán', ref: 28253095, c: [1648.42, 2095.75], a: 0.278, w: 6.94, d: 11.02, ids: [28253095] },
  { key: 'grotto', detailScale: 0.3, name: 'Grotta v Havlíčkových sadech', c: [1583.1, 1951.8], a: -0.7355, w: 19, d: 17,
    ids: [341324473, 341324474], onGround: true },
  // Anežský klášter: oba kostely, křídlo klarisek a ambit ve společném rámci (bez ref); výšky modelu jsou světové.
  { key: 'agnesConvent', name: 'Anežský klášter', c: [200, -545],
    a: -0.31, w: 120, d: 90, datum: 0, ids: [28552826, 28552825, 179178963, 2390824] },
  // Sv. František u křižovníků: loď, kupole a lucerna; přilehlý klášter zůstává z OSM.
  { key: 'krizovnici', detailScale: 0.8, name: 'Kostel svatého Františka z Assisi', ref: 420538054, c: [-499.96, 115.36],
    a: 0.266, w: 24.23, d: 34.01, datum: 6.5, ids: [420538054, 420538053, 420756825] },
  // Historická budova včetně lodžie a bočního portálu; Nová scéna zůstává z OSM.
  { key: 'nationalTheatre', name: 'Národní divadlo', ref: 7649971, c: [-555.46, 741.16], a: -0.02, w: 43.55, d: 96.55, datum: 4.69,
    ids: [7649971, 379386264, 379386266, 454893462, 481972519, 481972520, 565056632, 565056633] },
  { key: 'nationalMuseum', name: 'Historická budova Národního muzea', ref: 3366506, c: [689.94, 955.75], a: 2.4086, w: 104.61, d: 80.73, datum: 29.41,
    ids: [3366506, 31518628, 31518629, 454864679, 454893465, 483435052, 483435053, 483435054, 483435055, 483435056, 483435057, 490886760, 490886761, 654980944, 654980945, 654980946, 654980947, 655674130] },
  // Jednolodní barokní kostel nahrazuje půdorysnou way i vyšší stavební část; rámec vychází z OSM 642220815.
  { key: 'stUrsula', name: 'Kostel sv. Voršily', ref: 642220815, c: ST_URSULA_CENTER, a: ST_URSULA_ANGLE,
    w: ST_URSULA_WIDTH, d: ST_URSULA_DEPTH, ids: [28517376, 642220815], onGround: true },
  { key: 'rudolfinum', name: 'Rudolfinum', ref: 668207433, c: [-417.96, -269.80], a: 0.2705, w: 57.35, d: 95.60, datum: 5.84,
    ids: [380044480, 497192157, 497192158, 497192159, 497192160, 497192161, 665521497, 665521498, 666627099, 666627100, 668207433, 1366644296] },
  { key: 'oldTownBridge', name: 'Staroměstská mostecká věž', ref: 93479848, c: [-550.56, 147.88], a: 0.2623, w: 10.99, d: 11.18,
    ids: [93479848, 482247472, 482247473, 482247474, 482247475, 482247476, 482247477, 482247478, 482247479, 482310110] },
  { key: 'lesserBridge', name: 'Malostranská mostecká věž', ref: 389652949, c: [-1033.8, 21.41], a: 0.0392, w: 10, d: 10.41,
    // větší věž a oblouk brány s pilíři mezi ní a Juditinou věží
    ids: [389652949, 482310111, 482310112, 482310113, 482310114, 482310115, 482310116, 460016964, 460016965, 460016966] },
  { key: 'judith', name: 'Juditina věž', ref: 482310118, c: [-1034, 39.85], a: 0, w: 8.8, d: 10.3, ids: [389652950, 482310118] },
  { key: 'powder', name: 'Prašná brána', ref: 482524681, c: [462.04, 28.31], a: 0.3066, w: 14.17, d: 14.58, datum: 9.31,
    ids: [27124370, 225234255, 482524681, 482524682, 482524683, 482524684, 482524685, 482524686, 482524687, 482524688, 482524689] },
  { key: 'belfry', name: 'Svatomikulášská městská zvonice', ref: 421068716, c: [-1264.85, -37.55], a: 0.0194, w: 10.3, d: 10.3, datum: 11.66, ids: [26426951, 421068716] },
  { key: 'vitusSouth', name: 'Katedrála svatého Víta, Václava a Vojtěcha', ref: 279535799, c: [-1539.95, -365.6], a: -0.3612, w: 9.64, d: 9.4,
    ids: [279535799, 762259522, 762259525, 762259526, 762259530, 762259531, 762259532, 762259533] },
  { key: 'vitusNorth', name: 'Katedrála svatého Víta, Václava a Vojtěcha', ref: 279535800, c: [-1532.47, -345.51], a: -0.3635, w: 9.84, d: 9.97,
    ids: [279535800, 762259523, 762259524, 762259527, 762259528, 762259529, 762259534, 762259535] },
  // Staroměstská radniční věž celá i s kaplí 321115101 a arkýřem 482235437 (townHall.ts): těleso z OSM mělo ve shaderu
  // oken fasádu činžovního domu. K modelu patří i torzo novogotického křídla 462411198 (v OSM 18 m, ve skutečnosti asi
  // 24 m). Zástupce na dálku má stejnou siluetu.
  { key: 'townHall', coarseShadow: true, name: 'Radniční věž', ref: 481986574, c: [-45.16, 50.47], a: -0.4252, w: 12.17, d: 11.72,
    ids: [391354925, 321115101, 462411198, 482235437, 481986569, 481986570, 481986571, 481986572, 481986573, 481986574] },
  // Dům U Kamenného zvonu (Staroměstské náměstí 605/13): část 20–32 m je v OSM střecha, hra z ní stavěla patra s okny;
  // dvorní křídlo 10437481 zůstává z OSM. +z k náměstí, viz stoneBell.ts
  { key: 'stoneBell', coarseShadow: true, name: 'U Kamenného zvonu', ref: 462411200, c: [44.0, -31.85], a: 1.1217, w: 13.2, d: 11.9, ids: [462411200, 462411201] },
  // Staroměstský orloj (F5 B2, #57): skříň orloje před jižní stěnou věže, v OSM část 481986568 (0–16 m, pultová
  // střecha, půdorys 11,37 × 3,09 m mezi stěnou věže a lícem orloje; pata = terén náměstí) a fiála nad ní 482235438
  // (kruh r ≈ 1,1 m, 14–25 m, jehlan). Rámec má natočení rámce townHall (jižní stěna věže, a = −0,4252 rad), střed
  // a rozměry podle obalového obdélníku části 481986568 v tomto natočení; model v orlojModel.ts
  { key: 'orloj', coarseShadow: true, name: 'Staroměstský orloj', ref: 481986568, c: [-42.28, 56.76], a: -0.4252, w: 11.37, d: 3.09, ids: [481986568, 482235438] },
  // Týnský chrám (F5 B1, #56): v OSM 27 částí „Matka Boží před Týnem“, stav dat před změnou (výšky od terénu,
  // pata věží = nejnižší terén pod tělesy: severní 7,6 m, jižní 8,3 m nad hladinou pod jezem):
  // - severní věž Eva: těleso 455314030 0–55 m (8,85 × 9,84 m), ochoz 492321213 55–58 m (plochý), osmiboký jehlan
  //   492321218 55–80 m (8 × 7,5 m), nárožní věžičky 492321216, 492486635, 492486636, 492486637 53–67 m (r 0,9 m,
  //   v rozích tělesa), horní věžičky 492486642, 492486643, 492486644, 492486646 64–72 m (r 0,8 m, 2,1 m od osy ve
  //   směrech os rámce, tedy uprostřed stěn helmice),
  // - jižní věž Adam: těleso 455314031 0–55 m (9,46 × 9,77 m, širší ve směru sever–jih), jehlan 492321205 55–60 m,
  //   osmiboký jehlan 492486647 55–80 m, nárožní věžičky 492486638, 492486639, 492486640, 492486641 53–67 m, horní
  //   492486648, 492486649, 492486650, 492486651 64–72 m,
  // - zůstávají: loď 455314032 (sedlová střecha, okap 43,5 m, hřeben 48 m), sanktusník na lodi 462196624 (cibule
  //   43,5–55 m) a drobné části u jižní věže 950050198, 951078829 (0–20 m) a 950050199 (0–3,3 m).
  // Vlastní model nahrazuje 22 částí věží; jižní věž je o 1 m vyšší (Praha 1: Adam 81 m, Eva 80 m). Štít průčelí
  // mezi věžemi je součástí modelu severní věže (rámec jižní věže v něm určuje šířku štítu).
  { key: 'tynNorth', coarseShadow: true, name: 'Matka Boží před Týnem', ref: 455314030, c: [77.21, -27.19], a: -0.3314, w: 9.84, d: 8.85,
    ids: [455314030, 492321213, 492321218, 492321216, 492486635, 492486636, 492486637, 492486642, 492486643, 492486644, 492486646] },
  { key: 'tynSouth', coarseShadow: true, name: 'Matka Boží před Týnem', ref: 455314031, c: [83.7, -7.9], a: -0.3117, w: 9.77, d: 9.46,
    ids: [455314031, 492321205, 492486647, 492486638, 492486639, 492486640, 492486641, 492486648, 492486649, 492486650, 492486651] },
  // Velká jižní věž katedrály sv. Víta (F5 B3, #58): rámec podle renesančního patra 462765679, model nahrazuje těleso,
  // patro, báň, cibuli helmice a nárožní věžičky (8 částí, půdorysy a výšky v komentáři vitusMainTower v towerModels.ts);
  // loď 565398669 a příčná loď 279536188 zůstávají
  { key: 'vitusMain', name: 'Katedrála svatého Víta, Václava a Vojtěcha', ref: 462765679, c: [-1493.53, -353.57], a: -0.3743, w: 14.5, d: 15.05,
    ids: [1568419065, 462765679, 462765680, 462765681, 462765675, 462765676, 462765677, 462765678] },
  // Opěrný systém katedrály (#1411): 80 částí OSM (pilíře a plné klíny místo oblouků), v Ultra je střídá cathedral.ts
  BUTTRESS_SITE,
  // Pomníky (F5 B4, #59), modely v monumentModels.ts. Socha sv. Václava: v OSM podstavec 462522672 (0–5 m,
  // 7,93 × 3,55 m, pata = terén náměstí) a jezdec 462522674 (5–10 m, 4 × 1,4 m), obrys plošiny 172997075 (h 1) zůstává
  // od #100 v dlaždicích jako zbytek mimo části (plošinu má model), proto je skrytý také. Rámec podle podstavce, +x čelem k SZ dolů po náměstí; model nahrazuje obě části. Dřív stál
  // provizorní model o 13,5 m dál k muzeu ([606,2; 872,0]) a na náměstí byly dva pomníky.
  { key: 'wenceslas', name: 'Pomník svatého Václava', ref: 462522672, c: [603.03, 858.83], a: -2.3027, w: 7.93, d: 3.55, ids: [462522672, 462522674, 172997075] },
  // Pomník mistra Jana Husa: v OSM jen uzel sochy 8798184462 (height 8, min_height 4), žádná budova; rámec ve středu
  // uzlu, osa z podle schodů za pomníkem (cesta 405440205), w × d = rozměr podstavce (25 × 15,6 m)
  { key: 'hus', coarseShadow: true, name: 'Pomník mistra Jana Husa', c: [-12.52, -25.15], a: -0.327, w: 25, d: 15.6, ids: [], onGround: true },
  { key: 'trinityColumn', name: 'Sloup Nejsvětější Trojice', ref: 94117986, c: [-1347.9, -89.3], a: 0, w: 7.8, d: 6.8,
    ids: [94117986, 482512400, 482512402], onGround: true, noProxy: true },
  // Mariánský sloup: OSM má podstavec 815041625 (`building=yes`, height 0,5) s náhradní výškou 6–10 m a části 815041620
  // až 815041622, vznikal z nich bílý domek s okny. Všechny nahrazuje model v marianColumn.ts, −z čelem k Pařížské.
  { key: 'marianColumn', name: 'Mariánský sloup', ref: 815041625, c: [1.78, 14.70], a: -0.3176, w: 7.37, d: 7.65,
    ids: [815041620, 815041621, 815041622, 815041625], onGround: true, noProxy: true },
  // Pomník Karla IV. na Křižovnickém náměstí: v OSM jen uzel sochy 1239562332, rámec v něm, +x čelem k západu ke
  // Karlovu mostu, w × d = mříž kolem pomníku (odhad z fotografií)
  { key: 'charles4', name: 'Karel IV.', c: [-529.38, 133.12], a: Math.PI, w: 6.4, d: 6.4, ids: [], onGround: true },
  // bazilika sv. Petra a Pavla na Vyšehradě (#58, #1412): celý kostel včetně lodí, v OSM dva hranoly 0–60 m a nízké lodě;
  // +x k závěru (východ), −x k průčelí, viz vysehradChurch.ts
  { key: 'vysehradChurch', name: 'svatý Petr a Pavel', c: [-245.1, 2567.7], a: 0.0605, w: 52.6, d: 28.2, datum: 41.9,
    ids: [454748868, 454748869, 454748870, 511065344, 511065345] },
  // vyšehradské brány (#1412): +x ven z pevnosti, pata = vozovka v průjezdu, viz vysehradGates.ts
  { key: 'leopoldGate', detailScale: 0.35, name: 'Leopoldova brána', c: [30.09, 2707.23], a: 0.7, w: 3.3, d: 14.5, datum: 44.95, ids: [51718887] },
  { key: 'taborGate', detailScale: 0.35, name: 'Táborská brána', c: [206.5, 2868.55], a: 0.3709, w: 14.2, d: 10.4, datum: 51, ids: [49811189, 457038757, 457038758] },
  // Cihelná brána s přilehlou hradbou (hradba není v OSM budova): pata = vozovka u vnějšího portálu, viz brickGatePlan.ts
  { key: 'brickGate', name: 'Cihelná brána', c: GATE_AT.c, a: GATE_AT.a, w: 20.1, d: 28.6, datum: GATE_AT.datum, ids: [51700613] },
  // Celý areál včetně ambitu, Svaté chýše a kostela; model nahrazuje všech sedm částí OSM i jejich kolize (#1412).
  { key: 'loreta', name: 'Loreta', c: LORETA_CENTER, a: 1.3963, w: 56, d: 58, datum: 83, ids: [28550218, 28550219, 42743295, 477687439, 477687440, 477687441, 477687442] },
  // Novoměstská radnice: gotické jižní křídlo se třemi štíty a věž; rámec v ose věže, +z k jihu na Karlovo náměstí.
  // Severní křídla 76777 a 755190003 zůstávají z OSM se střechami IPR.
  { key: 'newTownHall', name: 'Novoměstská věž', ref: 30986186, c: [0.6, 1039.2], a: 0.063, w: 11.1, d: 10.7, datum: 18.5,
    ids: [30986186, 456579938, 482529252, 482529253, 482529254, 482529255, 482529256, 641270577, 641270578, 641270579, 641270580, 762894232] },
  // Valdštejnský palác: západní průčelí do náměstí v ose z, sala terrena na východě do zahrady (OSM včetně kamenného portálu).
  { key: 'wallenstein', detailScale: 0.75, name: 'Valdštejnský palác', ref: 73471, c: [-1115.55, -279.9], a: 0, w: 51.3, d: 102.8, datum: 6.8, ids: [73471, 481458188] },
  // Schwarzenberský palác: +x podél jižního křídla k východu, pata = dlažba před severním štítem; 1132256524 je přízemní
  // vstupní budova za okrovou zdí na východním nádvoří.
  { key: 'schwarzenberg', name: 'Schwarzenberský palác', ref: 15317893, c: [-1756.15, -170.72], a: -0.2325, w: 67.77, d: 44.87, datum: 75.3, ids: [15317893, 1132256524] },
  // Palác Kinských: +x podél průčelí k jihu, +z do náměstí; zadní trakty kolem dvorů (127987) zůstávají z OSM.
  { key: 'kinsky', coarseShadow: true, name: 'palác Kinských', ref: 479284818, c: [30.24, -51.02], a: 1.3114, w: 39.76, d: 22.72, datum: 6.6, ids: [479284818, 479284815, 479284816, 479284830, 479284832, 479284834, 479284836] },
  // Státní opera: +z hlavním průčelím k Wilsonově, rámec podle střechy hlediště (489758872).
  { key: 'stateOpera', name: 'Státní opera Praha', ref: 489758872, c: [831.1, 776.45], a: 2.416, w: 30.65, d: 30.05, datum: 24.9, ids: [489758872, 456415617, 456415618, 489754199, 489754202, 489754209, 489754212, 489754216, 489754219, 652777712, 652777713] },
  // Černínský palác: +x podél průčelí k severu do zahrady, +z do Loretánského náměstí; rámec podle střechy předního křídla (576304437).
  // Letenská a Josefská: +z ze západního průčelí, osa x k Letenské na jihu.
  { key: 'tomas', name: 'Kostel svatého Tomáše', ref: 30765613, c: [-1123.79, -137.82], a: 1.4746, w: 31.3, d: 63, datum: 8, ids: [30765613, 456778880, 456778881, 456778882, 456778883, 462781893, 1341480555] },
  { key: 'czernin', name: 'Černínský palác', ref: 576304437, c: [-2201.14, -139.34], a: -1.6823, w: 138.2, d: 18.46, datum: 91, ids: [576304437, 2403951, 576304434, 576304436], reach: 130 },
  // Osa x podél Jeruzalémské, +z k ulici; jediný obrys zahrnuje i zadní trakt.
  { key: 'jubileeSynagogue', name: 'Jubilejní synagoga', ref: 30094075, c: [777.918, 302.095],
    a: 0.888708, w: 21.405, d: 45.694, ids: [30094075] },
  { key: 'estatesTheatre', name: 'Stavovské divadlo', ref: 5012258, c: [166, 172.7], a: 0.8639, w: 25.8, d: 76.7, datum: 8.3, ids: [5012258] },
  // Staronová: osa střechy k západní předsíni, jediný obrys OSM zahrnuje i nízké lodě.
  { key: 'staronovaSynagogue', name: 'Staronová synagoga', ref: 27376006, c: [-193.65, -285.76],
    a: 1.5, w: 20.48, d: 24.00, ids: [27376006], noProxy: true },
  // Pinkas Synagogue (1535): model the late-Gothic exterior only; its interior and Holocaust memorial stay schematic.
  { key: 'pinkasSynagogue', name: 'Pinkasova synagoga', ref: 179183380, c: [-306.89, -196.04],
    a: -0.06584, w: 22.03, d: 22.50, datum: 0, ids: [179183380] },
  // Klausen Synagogue: three adjacent OSM parts form one early-Baroque complex.
  { key: 'klausSynagogue', name: 'Klausová synagoga', c: [-290.75, -266.10],
    a: 0, w: 29.30, d: 18.00, datum: 0, ids: [640315996, 640315997, 640315998] },
  // Maisel Synagogue (1590–1592): model the historic building, not the modern exhibition fittings.
  { key: 'maiselSynagogue', detailScale: 0.28, name: 'Maiselova synagoga', ref: 28518987, c: [-173.85, -144.41],
    a: -0.24498, w: 33.62, d: 26.78, datum: 0, ids: [28518987] },
  // Town hall and attached High Synagogue; the Hebrew clock hands turn counter-clockwise.
  { key: 'jewishTownHall', name: 'Židovská radnice', ref: 30825232, c: [-196.08, -250.76],
    a: -0.08551, w: 20.93, d: 41.92, datum: 0, ids: [30825232, 27376007] },
  { key: 'ludmila', name: 'svatá Ludmila', ref: 455314026, c: [1136.54, 1338.12], a: -0.223, w: 55.78, d: 27.73,
    ids: [27854653, 455314026, 455314027, 455314028, 455314029, 458453993, 1030443422] },
  // Pouze historická výpravní budova, nikoli nová hala nebo přístřešky nástupišť.
  { key: 'fantaStation', name: 'Fantova budova', c: [1004, 481], a: -1.134, w: 217.2, d: 32,
    ids: [458091993, 456119697, 456119698, 456119699, 456119700, 456119701, 456119702, 456119703, 458092749] },
  // Kolejová hala za ní: rámec podle okapů modelu IPR, pata = temeno kolejnic (stationHallPlan.ts). Zastřešení nástupišť zůstává.
  { key: 'stationHall', name: 'Kolejová hala hlavního nádraží', c: [1056.56, 500.66], a: -1.1286, w: 233.2, d: 68.4, datum: 24.7,
    ids: [446087193, 446087195], reach: 130 },
  { key: 'mikulas', name: 'svatý Mikuláš', ref: 421068711, c: [-1311.60, -51.79], a: 0.021, w: 28.96, d: 31.39, datum: 13.16,
    ids: [421068711, 420783556, 421068712, 854167599, 420783554, 420783555, 420783558, 421068713, 421068714, 421068715, 421068717, 421068718, 421068720, 421068721], reach: 60 },
  // Palác, tři střešní části, balkon a jeho dvě podpěry; spojovací chodba k Prašné bráně zůstává.
  { key: 'municipalHouse', name: 'Obecní dům', ref: 27124435, c: [459.2, -22.75], a: 0, w: 83.4, d: 79.1, datum: 9.13,
    ids: [27124435, 482524690, 482524691, 482524692, 482524693, 482524694, 482524695] },
  { key: 'klementinum', detailScale: 0.13, name: 'Astronomická věž', ref: 382636013, c: [-344.65, 93.75], a: -0.01449, w: 7, d: 6.6, datum: 3.49, ids: [382636013, 462196623] },
  // Kostel Nejsvětějšího Salvátora u Karlova mostu: rámec v ose lodi, průčelí na −x.
  { key: 'salvator', name: 'Nejsvětější Salvátor', ref: 420533162, c: [-465.09, 150.06], a: 0.0407, w: 32.91, d: 22.98, datum: 5.4,
    ids: [420533160, 420533161, 420533162, 420533163, 334314630, 334314631, 1269006776], reach: 60 },
  // Uliční křídlo do Husovy: rámec v přímce líce křídel, +z do ulice. Tělo z OSM (2318358) zůstává.
  { key: 'clamGallas', name: 'Clam-Gallasův palác', c: CLAM_FRAME.c, a: CLAM_FRAME.a, datum: CLAM_DATUM, w: 52, d: 12, ids: [], detailScale: 0.4, noProxy: true },
  // Rámec konventu 6268801 v ose hlavní lodi. Nízké přístavky a sousední sv. Roch zůstávají.
  { key: 'strahovMonastery', name: 'Strahovský klášter', ref: 6268801, c: [-2262.07, 136.52], a: -0.19, w: 153.4, d: 118.9, datum: 104.78,
    ids: [6268801, 34638497, 455093460, 455093461, 489603274, 489603275, 489603276, 489603277, 641487690] },
  // Dlažba ochozu v 60,1 m: hřeben (21 m nad ní), okap i terasa pak sedí na 3D data IPR (objekt 65396, CC BY 4.0).
  { key: 'belvedere', name: 'Letohrádek královny Anny', ref: 251243578, c: [-1142.49, -690.69], a: 1.40357, datum: 60.1,
    w: 55.27, d: 22.29, ids: [251243578, 455283563, 1138679705] },
  // Bez building v dlaždici; zaměření fontány v giardinettu viz docs/visuals/vlna4-letohradek.md.
  { key: 'singingFountain', name: 'Zpívající fontána', c: toLocal(50.093619, 14.404818), a: 0,
    w: 5.4, d: 5.4, ids: [], onGround: true, noProxy: true },
  // III. nádvoří Hradu: obruba kolem hladiny 317356456 z OSM, podstavec a socha ve směru průčelí (castlePlan.ts FRAME).
  { key: 'svJiri', name: 'Kašna se sochou svatého Jiří', c: [-1496.65, -313.53], a: -0.36, w: 5.5, d: 5.5, ids: [], onGround: true, noProxy: true },
  // II. nádvoří: obrysy podle otvorů v dlažbě plochy 3367923 a hladiny 317359892 z OSM (castle/courtyardModels.ts).
  { key: 'kohlFountain', name: 'Kohlova kašna', c: [-1595.5, -317.2], a: -0.36, w: 10.7, d: 10.7, ids: [], onGround: true, noProxy: true },
  { key: 'holyCrossSaints', name: 'Sochy na kapli sv. Kříže', c: [-1574.55, -297.02], a: -0.36, w: 6, d: 2, datum: 72, ids: [], noProxy: true },
  { key: 'castleWell', name: 'Studna na II. nádvoří', c: [-1590.8, -329.3], a: -0.36, w: 3.1, d: 3.1, ids: [], onGround: true, noProxy: true },
  // vstup do I. nádvoří: pilíře ve výřezech obrysu 1568419063, rozměry GATE v castle/courtyardModels.ts
  { key: 'courtyardGate', name: 'Vstup do I. nádvoří', c: [-1643.94, -246.33], a: -0.36, w: 16, d: 50, datum: 71.7, ids: [], noProxy: true },
  // Sv. Prokop na Žižkově: obal celého kostela podle OSM, +x k presbytáři. Jen obrys, věž, loď a sanktusník.
  { key: 'svProkop', name: 'svatý Prokop', ref: 27895500, c: [2095.67, 377.68], a: 0.19,
    w: 54.44, d: 31.87, ids: [27895500, 456737335, 456737336, 456737337] },
  // Obrys kostela včetně předsíně a bočních kaplí. Samostatné obrysy koleje se nenahrazují.
  { key: 'svIgnac', name: 'svatý Ignác', ref: 27113302, c: [-14.3, 1343.7], a: 0.157, w: 62.99, d: 37,
    ids: [27113302] },
  // Jen vysoký chór a sanktusník; klášter, kaple a stěny okolo nádvoří zůstávají z OSM.
  { key: 'pannaMarieSnezna', name: 'Panna Maria Sněžná', ref: 421231845, c: [166.8835, 499.5308],
    a: -0.16244, w: 37.94, d: 15.89, ids: [421231845, 421231844] },
  // Břevnov: kostel a věž, +x k závěru. Konvent a prelatura na severu zůstávají z městských dat.
  { key: 'brevnovMargaret', name: 'svatá Markéta', c: [-4640, 315], a: -0.15743, w: 62, d: 28,
    ids: [432791319, 123144897] },
  // Kostel Emauz: osa lodi podle OSM, +x k závěru. Klášterní křídla jižně zůstávají z OSM.
  { key: 'emauzy', name: 'Panna Marie na Slovanech', c: [-268.4734, 1685.6872], a: -0.118958, w: 57, d: 26,
    ids: [28518985, 455777824, 455777825, 455777826, 595147677, 595147680, 595147682, 595147685, 595147688] },
  // Průčelí k Dušní, nízká stavba v bloku nepotřebuje zástupce před načtením dlaždice.
  { key: 'spanishSynagogue', name: 'Španělská synagoga', ref: 28517451, c: [-32.365, -317.945], a: 1.249045,
    w: 22.262, d: 22.8, datum: 2.9, ids: [28517451, 479259766, 479259767, 479259768], noProxy: true },
  // Staré Město: rámec obrysu 27859115 podle osy dvojice zvonic, +z k náměstí. Pouze kostel, ne přilehlý dům.
  { key: 'mikulasOldTown', name: 'Svatý Mikuláš na Starém Městě', ref: 27859115, c: [-99.81, -44.75], a: -0.186058, w: 42.64, d: 25.80,
    ids: [27859115, 462411202, 462411203, 462411204, 462411205, 462411206, 462411207] },
  // Osa loď → presbytář podle jižní stěny 462196626; počátek uprostřed hmoty (obálka včetně částí).
  { key: 'svJakub', name: 'svatý Jakub Větší', c: [272.5, -93], a: -0.09773, w: 77.22, d: 27.93, discreteLod: true,
    ids: [28517340, 462196625, 462196626, 462196627, 462196628, 462196629, 462196630] },
  // Vltavské vodárenské věže: rámce jádra z dlaždic. Nezahrnují přilehlé mlýny, lávky ani Mánes.
  { key: 'sitkovWater', name: 'Šítkovská vodárenská věž', ref: 574697893, c: [-542.60, 1143.07],
    a: -0.42419, w: 10.10, d: 10.20, ids: [574697893, 574421394], atWaterLevel: true },
  { key: 'oldTownWater', name: 'Staroměstská vodárenská věž', ref: 30619195, c: [-559.80, 229.70],
    a: 0.06808, w: 8.83, d: 9.02, ids: [30619195, 492321197, 492321198, 563266898] },
  { key: 'petrzilkaWater', name: 'Malostranská vodárenská věž', ref: 88827045, c: [-859.50, 1265.95],
    a: -0.23646, w: 8.67, d: 9.53, ids: [88827045] },
  ZOFIN,
  { key: 'stGeorge', detailScale: 0.20, name: 'Bazilika svatého Jiří', c: [-1340, -415], a: -0.34, w: 49, d: 28, datum: 68.9,
    ids: [1568419057, 456778884, 456778885, 456778886, 456778887, 480145480, 1034784278, 1034784279] },
  { key: 'jindrisskaTower', detailScale: 0.34, name: 'Jindřišská věž', ref: 482009486, c: [627.2, 265.05], a: 0.76722, w: 11.76, d: 10.75,
    ids: [482009486, 482009488, 482009489, 482009492, 482009493, 482009494] },
];

/**
 * Obrys zahrady kolem Husova pomníku (OSM relace 6829643 `leisure=garden`, vnější hranice) v rámci `hus` (x podél osy
 * podstavce, z ke schodům za pomníkem je záporné): lomená čára od vstupu ke schodům (mezera mezi koncovými body, cesta
 * 405440205) kolem dokola zpět. Po obvodu je nízká žulová obruba záhonu, na které lidé za tepla vysedávají.
 */
export const HUS_GARDEN: readonly number[] = [
  -1.6, -11, -5.9, -9.7, -9, -7.7, -11.7, -4.6, -12.9, -1.4, -13.2, 1.7, -12.8, 9.9, -11.5, 9.9, -9.3, 11.9, -6.2, 13.4,
  -2.7, 14.3, 0.7, 14.7, 4, 14.1, 7.4, 13.2, 9.7, 11.7, 13.2, 9.1, 14.4, 9.1, 13.7, -2, 11.4, -6, 8.3, -8.9, 4.8, -10.2, 1.9, -11.1,
];
/** obruba záhonu: šířka (m, od obrysu dovnitř) a výška horní plochy nad počátkem modelu */
export const HUS_KERB = { w: 0.4, top: 0.45 } as const;

/** jednotková normála úsečky obrysu zahrady (HUS_GARDEN) směrem dovnitř, k pomníku */
export function gardenInward(ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
  let nx = -dz / l, nz = dx / l;
  if (nx * -(ax + bx) / 2 + nz * (1.75 - (az + bz) / 2) < 0) { nx = -nx; nz = -nz; } // střed zahrady je v (0; 1,75)
  return [nx, nz];
}


/** půdorys památky z TOWERS jako zóna nasvícení (floodlight.ts), o metr větší kvůli římsám; osa x zóny leží na ose x modelu */
export function siteZone(key: string): { name: string; x: number; z: number; angle: number; hx: number; hz: number } | null {
  const t = TOWERS.find((q) => q.key === key);
  return t ? { name: t.name, x: t.c[0], z: t.c[1], angle: t.a, hx: t.w / 2 + 1, hz: t.d / 2 + 1 } : null;
}

/** půdorys podstavce Husova pomníku: elipsa s polosami rx (podél osy rámce `hus`) a rz (monumentModels.ts) */
export const HUS_FOOTPRINT = { rx: 12.5, rz: 7.8 } as const;
const HUS_SITE = TOWERS.find((t) => t.key === 'hus')!;
const HUS_C = Math.cos(HUS_SITE.a), HUS_S = Math.sin(HUS_SITE.a);
/** true, když bod (x, z) leží v podstavci Husova pomníku zvětšeném o `margin` m (stánky trhu, silvestrovský dav) */
export function inHusMonument(x: number, z: number, margin = 0): boolean {
  const dx = x - HUS_SITE.c[0], dz = z - HUS_SITE.c[1];
  return ((dx * HUS_C + dz * HUS_S) / (HUS_FOOTPRINT.rx + margin)) ** 2 + ((-dx * HUS_S + dz * HUS_C) / (HUS_FOOTPRINT.rz + margin)) ** 2 < 1;
}

const COLUMN_SITE = TOWERS.find((t) => t.key === 'marianColumn')!;
/** bod odsunutý od stupňů Mariánského sloupu tak, aby od nich měl aspoň `clear` m (stánky trhu) */
export function awayFromColumn(x: number, z: number, clear: number): [number, number] {
  const c = Math.cos(COLUMN_SITE.a), s = Math.sin(COLUMN_SITE.a), dx = x - COLUMN_SITE.c[0], dz = z - COLUMN_SITE.c[1];
  let u = dx * c + dz * s, v = -dx * s + dz * c;
  const need = Math.max(COLUMN_SITE.w, COLUMN_SITE.d) / 2 + clear;
  if (Math.max(Math.abs(u), Math.abs(v)) >= need) return [x, z];
  if (Math.abs(u) > Math.abs(v)) u = Math.sign(u) * need; else v = Math.sign(v || 1) * need;
  return [COLUMN_SITE.c[0] + u * c - v * s, COLUMN_SITE.c[1] + u * s + v * c];
}

/** stánky běžného vánočního trhu kolem stromu: elipsa mimo Husův pomník (podstavec + 3 m) a stupně Mariánského sloupu */
export function marketStallPlaces(cx: number, cz: number): { i: number; x: number; z: number; heading: number }[] {
  const out: { i: number; x: number; z: number; heading: number }[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, r = 26 + (i % 2) * 6;
    // půl stánku a volný průchod kolem stupňů Mariánského sloupu
    const [x, z] = awayFromColumn(cx + Math.cos(a) * r, cz + Math.sin(a) * r * 0.8, 2.75);
    if (!inHusMonument(x, z, 3)) out.push({ i, x, z, heading: Math.atan2(cx - x, cz - z) });
  }
  return out;
}

/** Celá Petřínská rozhledna včetně nízké podezdívky 27337091 (h=2), kterou pravidlo h <= 20 nechávalo jako šedou zeď. */
const PETRIN_TOWER = { c: toLocal(50.08351, 14.39509), w: 30, d: 30, ids: [27337091, 453258654, 456174848, 467431208, 467431211] };
/** Domky mostu Legií u divadla kreslí model mostu (historicBridgeModels.ts). */
const LEGII_HOUSES = { c: toLocal(50.081386, 14.412434), w: 24, d: 5, ids: [1295684794, 1295684795, 1295684796, 1295684797] };
/** Duté haly konečných lanovky na Petřín staví transit/funicularHalls.ts. */
const FUNICULAR_HALLS = [
  { c: [-1279, 539] as [number, number], w: 14, d: 10, ids: [1132281855, 323237901, 390797488] },
  { c: [-1757, 616] as [number, number], w: 37, d: 24, ids: [159477031] },
];
/**
 * Stavby pod mostem Spojovací na Proseku: mostovka je v modelu 0,65 m nad terénem, třímetrový dům by stál přes vozovku.
 * Část 114314602 i obrys čerpací stanice 662624853 ve skutečnosti stojí; skryté jsou jen do opravy výšky mostovky.
 */
const PROSEK_UNDERPASS = { c: [4307, -1918] as [number, number], w: 18, d: 16, ids: [114314602, 662624853] };
/** Přízemní pavilon pod estakádou Wilsonovy na Florenci: části bez výšky kreslí hra přes nízkou mostovku. */
const FLORENC_UNDERPASS = { c: [1176, -320] as [number, number], w: 24, d: 44, reach: 24, ids: [531416365, 531416368, 531416370] };
/** Dveře skrytých staveb pod mostovkou na Florenci a Proseku. Památky s vlastním modelem dveře dál drží. */
export const UNDERPASS_HIDDEN_DOORS: ReadonlySet<number> = new Set([...FLORENC_UNDERPASS.ids, ...PROSEK_UNDERPASS.ids]);
const HIDDEN = new Map<number, Pick<TowerSite, 'c' | 'w' | 'd' | 'reach'>>();
for (const t of [...TOWERS, PETRIN_TOWER, LEGII_HOUSES, ...FUNICULAR_HALLS, PROSEK_UNDERPASS, FLORENC_UNDERPASS]) for (const id of t.ids) HIDDEN.set(id, t);

/** true, když budovu skrýváme, protože ji nahrazuje vlastní model památky, přístřešek zastávky nebo zakotvená loď (MooredShips) */
export function isHiddenBuilding(b: { id?: number; t?: string; p: ArrayLike<number>; h: number }): boolean {
  // Násyp za Starým purkrabstvím kryje obvodová hradba ve vysehradRock.
  if (b.id === 486836710 && Math.abs(b.p[0]+276)<24 && Math.abs(b.p[1]-2737)<9) return true;
  // Zbytky cimbuří u portálů Vyšehradského tunelu nejsou samostatné patrové domy.
  if ((b.id === 546612751 || b.id === 546612750) && Math.abs(b.p[0]+375)<10 && Math.abs(b.p[1]-2670)<20) return true;
  if (isMooredShip(b)) return true;
  // id je v LOD jen dolních 32 bitů: shoda id a poloha poblíž rámce (ochrana proti kolizi id)
  const site = b.id !== undefined ? HIDDEN.get(b.id) : undefined;
  if (site) {
    const reach = site.reach ?? Math.max(40, Math.hypot(site.w, site.d) / 2 + 10);
    if (Math.abs(b.p[0] - site.c[0]) < reach && Math.abs(b.p[1] - site.c[1]) < reach) return true;
  }
  if (b.h <= 20) return false;
  for (const [x, z] of REPLACED) {
    if (Math.abs(b.p[0] - x) > 80 || Math.abs(b.p[1] - z) > 80) continue;
    if (pointInRing(x, z, b.p)) return true;
    for (let i = 0; i < b.p.length; i += 2) if (Math.hypot(b.p[i] - x, b.p[i + 1] - z) < 6) return true;
  }
  return false;
}

/**
 * Kostely z OSM (F5 B5, #60): budovy `building=church|cathedral|chapel` a části (`building:part=yes`, jméno
 * po kostele) lodí památek, které stojí vedle vlastních modelů věží. Stěny dostanou ve shaderu oken vysoká
 * lomená okna místo pater obytného domu (`buildingGeometry.addBuilding`).
 */
/** Kód plné stěny kostela bez kreslených oken v atributu fasády. */
export const CHURCH_SOLID_WALL_FLAG = 2000;
/** Věž: zeď s malými otvory po 5 m a zvukovým oknem pod okapem místo lomených oken. */
export const TOWER_FLAG = 4000;
/** rozteč otvorů věže podél stěny (m); stěna je začíná v ose */
export const TOWER_PITCH = 9;
const CHURCH_TYPES = new Set(['church', 'cathedral', 'chapel']);
/** jména kostelů, jejichž OSM části (loď, kaple, opěráky, sanktusník) mají vzhled kostela */
export const CHURCH_NAMES = new Set(['Matka Boží před Týnem', 'Katedrála svatého Víta, Václava a Vojtěcha', 'svatý Petr a Pavel']);
/** Barevnost a půlkruhové záklenky OSM částí malostranského kostela, ne jeho staroměstského jmenovce. */
export const BAROQUE_CHURCH_NAMES = new Set(['svatý Mikuláš']);
const LESSER_MIKULAS = TOWERS.find((t) => t.key === 'mikulas')!;

type ChurchBuilding = { t?: string; name?: string; p?: ArrayLike<number> };

/** true, když má budova stěny kostela (bez pater obytného domu) */
export function isChurchBuilding(b: ChurchBuilding): boolean {
  return CHURCH_TYPES.has(b.t ?? '') || (b.name !== undefined && CHURCH_NAMES.has(b.name)) || isBaroqueChurch(b);
}

const SACRED_NAME = /^(svat[ýáéí]|nejsvětější|panna maria|nanebevzetí|narození|povýšení|zvěstování|matka boží|(kostel|kaple|bazilika|rotunda) )/i;
const SACRED_TYPES = new Set(['yes', 'civic', 'temple', 'tower']);
const TOWER_NAME = /(^|\s)(věž|zvonice)(\s|$)/i;
const TOWER_TYPES = new Set(['tower', 'bell_tower', 'water_tower']);
/** věže bez barvy v OSM: bloky LOD jméno nenesou, barva se nesmí při přechodu změnit */
const TOWER_IDS = new Set([94482862, 455101370]);
/** Hrad má vlastní modely věží: Bílá, Prašná a Černá věž. */
const CASTLE_TOWERS = new Set([1568419097, 1568419103, 422194036, 422194037]);

/**
 * Zděná stavba bez pater obytného domu. OSM vede části kostelů (loď, věž, opěráky) a samostatné věže často jen jako
 * `building=yes`; pozná je jméno a štíhlost, jinak by věž dostala řady bytových oken (věž Biskupského dvora, #1345).
 */
export function stoneWalls(b: ChurchBuilding & { id: number; h: number; minH?: number }, area: number): '' | 'church' | 'tower' {
  if (isChurchBuilding(b)) return 'church';
  if (CASTLE_TOWERS.has(b.id)) return '';
  if (TOWER_IDS.has(b.id)) return 'tower';
  const type = b.t ?? 'yes', slim = b.h / Math.sqrt(Math.max(area, 1)), name = b.name ?? '';
  if (TOWER_TYPES.has(type) || (SACRED_TYPES.has(type) && TOWER_NAME.test(name) && slim > 1.4)) return 'tower';
  if (!SACRED_TYPES.has(type) || !SACRED_NAME.test(name)) return '';
  return b.h >= 15 && area >= 12 && slim > 2.2 ? 'tower' : 'church';
}

/** OSM oběma kostelům dává stejné jméno; samotné jméno proto nestačí ani u building:part. */
export function isBaroqueChurch(b: ChurchBuilding): boolean {
  return b.name !== undefined && BAROQUE_CHURCH_NAMES.has(b.name) && b.p !== undefined
    && Math.hypot(b.p[0] - LESSER_MIKULAS.c[0], b.p[1] - LESSER_MIKULAS.c[1]) < 68;
}

/** Rámec Valdštejnské zahrady: metry od 50,090° N, 14,405° E (OSM, x východ, z jih). */
export const WALLENSTEIN_ORIGIN = toLocal(50.090, 14.405);

/** OSM vodní plochy Venušiny (419693393, čtverec r ≈ 4,1 m přesahující kruhový lem r = 3,0 m) a Herkulovy kašny (419693392,
 * max r = 2,70 m vs. horní okraj r = 2,65 m); jejich hladinu kreslí přímo `createWallensteinGarden`. */
export const WALLENSTEIN_FOUNTAIN_WATER: ReadonlySet<number> = new Set([419693393, 419693392]);

/** Zvětralý pískovec sv. Víta, nikoli světlá omítka palácových křídel (pohled 08).
 * LOD bloky nemají jméno; tři hlavní hmoty lodi v nich poznáme podle OSM ID. */
export const VITUS_STONE = '#8f8370';
export function vitusMasonry(b: { id: number }): boolean {
  return b.id === 565398669 || b.id === 279536188 || b.id === 565398673;
}
