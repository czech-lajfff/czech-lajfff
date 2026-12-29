// Památky v úrovni Ultra (world/ultra/landmarks): pevné kamery na detail, z úrovně očí a z dálky, den, soumrak, noc a déšť.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/landmark-ultra-shots.mjs [výstupní složka] [filtr míst]
//   [--quality=ultra|high] [--states=den,soumrak,noc,dest,snih] [--date=2026-06-15]; bez GPU PW_GL=mesa pod xvfb-run
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// knihovna má výchozí střední kvalitu, tyto záběry Ultra
if (!process.argv.some((a) => a.startsWith('--quality='))) process.argv.push('--quality=ultra');
const date = arg('date', '2026-06-15'), out = pos[0] ?? `test-results/pamatky/${arg('quality', 'ultra')}`;
const states = [
  { label: 'den', date, hour: Number(arg('hour', '15')) }, { label: 'soumrak', date, hour: 21.35 }, { label: 'noc', date, hour: 23 },
  { label: 'dest', date, hour: 15, weather: 'rain', wet: 1 }, { label: 'snih', date, hour: 12, snow: 1 },
  // zima: --date=2026-12-23 --states=zima-den,zima-snezeni,zima-soumrak
  { label: 'zima-den', date, hour: 12.5, snow: 1 }, { label: 'zima-snezeni', date, hour: 14, snow: 1, weather: 'snow' }, { label: 'zima-soumrak', date, hour: 16.4, snow: 1 },
];
const wanted = arg('states', 'den,soumrak,noc,dest').split(',');
/** oko a cíl [východ, výška, jih] v metrech od počátku mapy; výška nad zemí v místě oka, u cíle nad zemí v místě cíle; `fov` svislý zorný úhel */
const CAMERAS = {
  'tyn-detail': { eye: [38, 31, -12], target: [77, 40, -17] },
  'tyn-vez': { eye: [57, 52, -12], target: [78, 60, -10] },
  'tyn-namesti': { eye: [6, 1.7, 14], target: [78, 34, -18] },
  'mikulas-detail': { eye: [-90, 1.7, -14], target: [-99, 9, -32] },
  'mikulas-namesti': { eye: [-46, 1.7, 14], target: [-97, 20, -38] },
  'zvon-detail': { eye: [22, 1.7, -14], target: [42, 13, -30] },
  'zvon-namesti': { eye: [-14, 1.7, 8], target: [44, 14, -30] },
  'radnice-namesti': { eye: [-24, 1.7, 65], target: [-45, 27, 50] },
  'radnice-sever': { eye: [-35.2, 1.7, -0.2], target: [-43.9, 17, 41.1], fov: 52 },
  'radnice-torzo': { eye: [-11.5, 1.7, 26], target: [-41.5, 15, 42], fov: 60 },
  'radnice-roh': { eye: [-14.2, 1.7, 60.4], target: [-42, 14, 50], fov: 60 },
  'orloj-detail': { eye: [-38.2, 1.7, 65.5], target: [-41.9, 7, 57.6] },
  'orloj-deska': { eye: [-39.4, 1.7, 63.4], target: [-41.86, 4.8, 57.67], fov: 52 },
  'orloj-cifernik': { eye: [-39.6, 8.4, 62.6], target: [-41.85, 8.7, 57.7] },
  'hus-detail': { eye: [-11, 1.7, -8.5], target: [-11.5, 4, -24] },
  'hus-postavy': { eye: [-3, 2.2, -17], target: [-7.5, 3, -26] },
  'hus-namesti': { eye: [-34, 1.7, 8], target: [-12, 5, -25] },
  'sloup-namesti': { eye: [-13.5, 1.7, 1], target: [1.8, 6.6, 14.7] },
  'sloup-detail': { eye: [-4.6, 1.7, 6.6], target: [1.8, 4.2, 14.7] },
  // tatáž kamera jako „ulicka“ v market-shots.mjs (věž radnice v ose uličky trhu)
  ulicka: { eye: [26.6, 2.15, 17.5], target: [10.3, 2.3, 25.2] },
  'radnice-vychod': { eye: [6, 1.7, 34], target: [-42, 27, 50] },
  dalka: { eye: [-330, 75, 330], target: [0, 20, 0] },
  strechy: { eye: [-60, 62, 130], target: [30, 30, -20] },
  // Letohrádek královny Anny: zahrada, nároží, ochoz, svah a střecha
  'letohradek-zahrada': { abs: true, fov: 55, eye: [-1175.9, 61.8, -698.4], target: [-1150.4, 66.5, -689.4] },
  'letohradek-roh': { abs: true, eye: [-1155.7, 61.6, -655.0], target: [-1147.4, 66.2, -665.5] },
  'letohradek-ochoz': { abs: true, fov: 60, eye: [-1154.9, 61.8, -713.5], target: [-1149.4, 62.4, -685.5] },
  'letohradek-detail': { abs: true, eye: [-1158.3, 61.7, -681.9], target: [-1149.9, 65, -680.3] },
  'letohradek-svah': { fov: 60, eye: [-1099.4, 1.7, -723.3], target: [-1142.5, 8, -690.7] },
  'letohradek-strecha': { abs: true, eye: [-1060, 100, -760], target: [-1142.5, 66, -690.7] },
  // Karlův most: `deck` = výšky nad mostovkou, `abs` = nad hladinou pod mostem
  // Staroměstská mostecká věž: z mostu, z Křižovnického náměstí, klenba průjezdu a střecha s ochozem
  // v těchto dvou vzdálenostech se střídá běžný a podrobný model: jas v noci nesmí skočit
  'vez-dalka-uvnitr': { abs: true, fov: 9, eye: [-1121.5, 75, 414.1], target: [-550.6, 25, 147.9] },
  'vez-dalka-vne': { abs: true, fov: 9, eye: [-1239.4, 75, 469.1], target: [-550.6, 25, 147.9] },
  'vez-most': { deck: true, eye: [-590.5, 1.7, 139.5], target: [-555.9, 21, 146.5] },
  'vez-namesti': { eye: [-514.5, 1.7, 159.5], target: [-545.3, 19, 149.3] },
  'vez-sochy': { eye: [-526, 9, 156], target: [-545.3, 18, 149.3] },
  'vez-klenba': { eye: [-544, 1.7, 149.6], target: [-551.5, 9, 147.6] },
  'vez-vyska': { eye: [-585, 40, 175], target: [-550.6, 33, 147.9] },
  'most-paluba': { deck: true, eye: [-745, 1.7, 108.5], target: [-860, 2.6, 84] },
  'most-nepomuk': { deck: true, eye: [-788.5, 1.7, 99], target: [-790.9, 3.1, 91.2] },
  'most-xaver': { deck: true, eye: [-703.5, 1.7, 112.6], target: [-702.2, 3.1, 120.6] },
  'most-cyril': { deck: true, eye: [-701.6, 1.7, 116.4], target: [-700.2, 3.1, 108.2] },
  'most-parapet': { deck: true, eye: [-752, 1.75, 105], target: [-762, 0.5, 109] },
  'most-kampa': { eye: [-868, 1.7, 118], target: [-882, 5, 84] },
  'most-certovka': { abs: true, eye: [-949, 1.8, 82], target: [-943, 4, 62] },
  'most-pilir': { abs: true, eye: [-752, 1.6, 142], target: [-731, 6.5, 112] },
  'most-bok': { abs: true, eye: [-690, 3, 175], target: [-790, 7, 100] },
  'most-klenba': { abs: true, eye: [-747, 1.8, 121], target: [-758, 5.2, 96] },
  // podhledy plochých a klenutých mostů od hladiny
  'podhled-manes': { abs: true, eye: [-620, 2.2, -208], target: [-642, 6, -236] },
  'podhled-stefanik': { abs: true, eye: [446, 2.4, -682], target: [414, 7.5, -706] },
  'podhled-legii': { abs: true, eye: [-712, 3.4, 706], target: [-730, 8, 680] },
  'podhled-cech': { abs: true, eye: [-270, 2.4, -608], target: [-306, 7, -631] },
  'podhled-palackeho': { abs: true, eye: [-685, 3, 1659], target: [-666.5, 7.5, 1634] },
  // Čechův most: žebra od hladiny, pilíř s hydrou a pilíř s volutou, čelo z nábřeží
  'cech-podhled': { abs: true, eye: [-293.9, 1.8, -602.3], target: [-309.7, 7, -621.6] },
  'cech-hydra': { abs: true, eye: [-269.5, 3.6, -597.5], target: [-278, 5.4, -585.5] },
  'cech-voluta': { abs: true, eye: [-328.0, 3, -585.6], target: [-297.6, 5, -577.9] },
  'cech-celo': { abs: true, eye: [-270.8, 4.5, -599.1], target: [-287.1, 7.5, -596.5] },
  'legii-klenba': { abs: true, eye: [-712, 3.4, 706], target: [-730, 8, 680] },
  'legii-pilir': { abs: true, eye: [-900, 2.2, 669], target: [-885, 6.5, 699] },
  'legii-celek': { abs: true, eye: [-904, 2.5, 631], target: [-850, 5, 692] },
  'legii-dalka': { deck: true, eye: [-700, 1.7, 118], target: [-775, 1.5, 686], fov: 22 },
  // výměna modelu: 215 m ještě celý podrobný, 305 m už celý běžný
  'legii-pred-vymenou': { abs: true, eye: [-724.1, 6, 301.9], target: [-774.6, 6, 686.3], fov: 30 },
  'legii-po-vymene': { abs: true, eye: [-712.4, 6, 212.7], target: [-774.6, 6, 686.3], fov: 24.7 },
  'manes-podhled': { abs: true, eye: [-575, 2.4, -165], target: [-540, 6, -205] },
  'most-kampa': { eye: [-868, 1.7, 118], target: [-852, 6, 93] },
  'most-muzeum': { abs: true, eye: [-640, 3, 290], target: [-585, 14, 205] },
  // vánoční záběry se sněhem: s Hradem z nábřeží, z mostu na obě strany, ze středu řeky a z výšky
  'zima-nabrezi': { abs: true, eye: [-616, 7.5, 240], target: [-850, 17, 45] },
  'zima-hrad': { deck: true, eye: [-742, 1.8, 104.5], target: [-900, 9, 52] },
  'zima-vez': { deck: true, eye: [-668, 1.8, 121], target: [-552, 13, 148] },
  'zima-stred': { abs: true, eye: [-668, 9, 176], target: [-790, 15, 98] },
  'zima-vyska': { abs: true, eye: [-610, 62, 330], target: [-880, 12, 40] },
  // Pražský hrad: stejná místa jako u fotografií v docs/ultra-hrad.md
  'hrad-most': { deck: true, eye: [-700, 1.7, 113], target: [-1400, 62, -330] },
  'hrad-nabrezi': { abs: true, eye: [-600, 8, 300], target: [-1450, 72, -330] },
  'hrad-petrin': { abs: true, eye: [-1700, 122, 420], target: [-1480, 76, -300] },
  'hrad-jih': { abs: true, eye: [-1420, 118, 30], target: [-1480, 72, -330] },
  'hrad-ustav': { abs: true, eye: [-1160, 80, -160], target: [-1290, 66, -420] },
  'hrad-palac': { abs: true, eye: [-1330, 74, -210], target: [-1420, 72, -360] },
  'hrad-vyska': { abs: true, eye: [-1500, 300, 260], target: [-1470, 60, -350] },
  // hrubé hmoty LOD1 shora (běžná kvalita)
  'hrad-lod1': { abs: true, fov: 20, eye: [-1250, 430, 700], target: [-1450, 80, -300] },
  // Lobkowiczký palác: celek jako od Mostecké věže, lodžie ze zahrady, portály v Jiřské, líc u východní brány
  'lobk-celek': { abs: true, fov: 28, eye: [-1040.0, 72, -325.1], target: [-1173.3, 63, -452.3] },
  'lobk-lodzie': { abs: true, fov: 55, eye: [-1164.2, 54, -410.9], target: [-1185.1, 62, -438.3] },
  'lobk-jihozapad': { abs: true, fov: 50, eye: [-1199.8, 40, -366.5], target: [-1179.5, 62, -440.4] },
  'lobk-jirska': { abs: true, fov: 62, eye: [-1218.3, 61.8, -469.6], target: [-1182.6, 64, -471.3] },
  'lobk-portal': { abs: true, fov: 60, eye: [-1206.0, 61.2, -475.3], target: [-1200.4, 62.2, -465.6] },
  'lobk-prujezd': { abs: true, fov: 70, eye: [-1179.3, 59.4, -479.5], target: [-1168.2, 60.5, -475.6] },
  'lobk-vychod': { abs: true, fov: 55, eye: [-1126.6, 55, -487.0], target: [-1154.4, 63, -470.1] },
  'lobk-most': { abs: true, fov: 16, eye: [-696.9, 14, -208.5], target: [-1173.3, 63, -452.3] },
  // Černá věž, předhradba s ochozem a východní brána: z Opyše, z Jiřské, zblízka u brány, shora a z Mánesova mostu
  'vez-vychod': { abs: true, fov: 58, eye: [-1117.8, 55, -480.7], target: [-1157.1, 68, -483.0] },
  'vez-jirska': { abs: true, fov: 58, eye: [-1203.6, 61.4, -470.2], target: [-1166.9, 72, -483.6] },
  'vez-brana': { abs: true, fov: 62, eye: [-1131.8, 54.2, -479.5], target: [-1143.8, 57.5, -478.9] },
  'vez-pruchod': { abs: true, fov: 66, eye: [-1153.2, 56.8, -477.0], target: [-1141.9, 55.6, -476.6] },
  'vez-strecha': { abs: true, fov: 50, eye: [-1131.2, 92, -476.7], target: [-1163.9, 84, -486.9] },
  'vez-sever': { abs: true, fov: 46, eye: [-1149.4, 66, -553.2], target: [-1164.7, 74, -491.9] },
  'hrad-ludvik': { abs: true, eye: [-1384, 76, -262], target: [-1412, 74, -306] },
  'hrad-okna': { abs: true, eye: [-1458, 74, -232], target: [-1466.6, 80, -266] },
  'hrad-brana': { abs: true, eye: [-1646, 75.5, -247], target: [-1614.4, 80, -266] },
  'hrad-sal': { abs: true, eye: [-1386.6, 80, -303.6], target: [-1387, 79, -338.7] },
  'hrad-kominy': { eye: [-1499, 1.7, -323], target: [-1474, 26, -271] },
  'prujezd-celo': { eye: [-1622.4, 1.7, -261.9], target: [-1597.4, 3.6, -274.9], fov: 62 },
  'prujezd-uvnitr': { eye: [-1610, 1.7, -268.4], target: [-1595.6, 2.6, -275.9], fov: 62 },
  'prujezd-zpet': { eye: [-1607.1, 1.7, -269.9], target: [-1621.5, 2.6, -262.3], fov: 62 },
  'prujezd-nadvori': { eye: [-1593.9, 1.7, -279], target: [-1614.4, 4, -266], fov: 62 },
  'oblouk-celo': { eye: [-1620.2, 1.7, -325.6], target: [-1644.3, 2.4, -312.5], fov: 62 },
  'hrad-brana-nadvori': { eye: [-1645, 1.7, -264], target: [-1609, 3, -244] },
  'hrad-brana-celo': { eye: [-1645, 1.7, -248], target: [-1614, 7, -266] },
  'hrad-brana-dalka': { abs: true, eye: [-1960, 140, -66], target: [-1614, 80, -266], fov: 14 },
  'hrad-vstup': { abs: true, eye: [-1682.6, 74.8, -235.9], target: [-1643.9, 80, -247.7] },
  // Ústav šlechtičen od Malé Strany a vikýře v atice zblízka
  'hrad-ustav': { abs: true, fov: 44, eye: [-1202.0, 62, -306.9], target: [-1268.5, 74, -393.0] },
  'hrad-vikyre': { abs: true, fov: 26, eye: [-1193.3, 86, -369.0], target: [-1218.9, 79, -420.2] },
  'hrad-zapad': { abs: true, eye: [-1649.7, 74, -170.5], target: [-1601, 80, -226] },
  'hrad-terasy': { abs: true, eye: [-1292, 66, -342], target: [-1282, 71, -386] },
  'hrad-druhe': { eye: [-1576.2, 1.7, -279.3], target: [-1613.6, 9, -356], fov: 62 },
  'hrad-druhe-vychod': { eye: [-1596.6, 1.7, -282.3], target: [-1577, 9, -332.4], fov: 62 },
  'hrad-druhe-kasna': { eye: [-1609, 1.7, -306], target: [-1595.5, 4, -317] },
  'hrad-druhe-kaple': { eye: [-1602, 1.7, -300], target: [-1575, 8, -290] },
  'hrad-druhe-studna': { eye: [-1599, 1.7, -331], target: [-1590.8, 2.6, -329.3] },
  'hrad-druhe-nosici': { eye: [-1600.2, 1.7, -312.6], target: [-1595.5, 4.3, -317.2], fov: 46 },
  'hrad-druhe-svetci': { eye: [-1577.5, 1.7, -308], target: [-1574.6, 8.6, -297], fov: 40 },
  'chodba-dvur': { eye: [-1462, 1.7, -322], target: [-1439, 10, -354], fov: 70 },
  'chodba-spodek': { eye: [-1453, 1.7, -345], target: [-1438, 7.5, -356], fov: 62 },
  // celá chodba z východu od náměstí U Svatého Jiří a její spodek z průchodu
  'chodba-vychod': { eye: [-1422.3, 1.7, -375.7], target: [-1442.3, 8, -361.5], fov: 52 },
  'chodba-zespodu': { eye: [-1440.9, 1.7, -364.4], target: [-1444.7, 5, -360.6], fov: 82 },
  'hrad-treti': { eye: [-1504, 1.7, -300], target: [-1450, 6, -318] },
  'kated-zaver': { abs: true, eye: [-1402, 68.5, -389.8], target: [-1433.5, 88, -393.9] },
  'kated-letecky': { abs: true, eye: [-1527.9, 150, -216.3], target: [-1490.6, 98, -358.5] },
  'kated-sever': { abs: true, eye: [-1484.3, 118, -441], target: [-1469.6, 96, -387.8] },
  'kated-jih': { abs: true, eye: [-1435.1, 78, -330.3], target: [-1458.8, 92, -370.5] },
  'kated-brana': { abs: true, eye: [-1449.9, 74, -318.3], target: [-1477.8, 88, -352.7] },
  'kated-vez': { abs: true, eye: [-1474, 112, -272], target: [-1493, 118, -352] },
  'kated-helmice': { abs: true, eye: [-1470, 146, -308], target: [-1493.5, 148, -353] },
  'kated-portaly': { abs: true, fov: 75, eye: [-1556.2, 78.2, -348], target: [-1541.3, 93, -353.7] },
  'kated-mozaika': { abs: true, fov: 40, eye: [-1456, 78.6, -318], target: [-1468.5, 86.5, -347] },
  'kated-zapad': { abs: true, eye: [-1592, 96, -334], target: [-1536, 112, -355.5] },
  // střechy v nasvícených zónách mimo Hrad (floodlight.ts)
  'noc-namesti': { eye: [20, 48, 95], target: [-85, 12, 10] },
  'noc-krizovnicke': { eye: [-540, 48, 230], target: [-475, 8, 105] },
  // Národní muzeum: `namesti` má polohu a zorný úhel fotografie z roku 2018 (docs/ultra-pamatky-2.md)
  'muzeum-namesti': { abs: true, fov: 36.7, eye: [610.9, 25.39, 849.4], target: [670.6, 56.3, 929.7] },
  'muzeum-pruceli': { eye: [646.2, 1.7, 871.3], target: [663.2, 18, 926.0] },
  'muzeum-rampa': { eye: [667.2, 1.7, 876.7], target: [664.7, 13, 924.7] },
  'muzeum-kasna': { eye: [636.1, 1.7, 901.9], target: [656.5, 11, 918.6] },
  'muzeum-bok': { eye: [589.5, 1.7, 981.6], target: [646.7, 20, 970.5] },
  'muzeum-zadni': { eye: [702.7, 1.7, 1062.6], target: [702.6, 18, 984.7] },
  'muzeum-bane': { eye: [651.6, 52, 877.3], target: [671.2, 45, 934.9] },
  'muzeum-vyska': { eye: [678.8, 72, 764.0], target: [683.2, 18, 948.3] },
  // Národní divadlo: z Národní třídy, z mostu Legií, ze Střeleckého ostrova, z nábřeží, z piazzetty a z výšky
  'divadlo-narodni': { eye: [-597, 1.7, 662], target: [-562, 17, 705] },
  'divadlo-legie': { abs: true, eye: [-640, 11.1, 684], target: [-562, 21, 706] },
  'divadlo-ostrov': { abs: true, fov: 19, eye: [-772, 5.1, 764], target: [-563.5, 25, 734.3] },
  'divadlo-nabrezi': { abs: true, eye: [-642, 3, 792], target: [-565.5, 21, 739.4] },
  'divadlo-piazzetta': { eye: [-518.8, 1.7, 674.4], target: [-543.9, 17, 718.9] },
  'divadlo-trigy': { eye: [-592.9, 34, 671.9], target: [-566.3, 31, 699.4] },
  'divadlo-strecha': { eye: [-649.2, 62, 803.0], target: [-555.6, 26, 733.2] },
  // kostel na Vyšehradě: průčelí a jižní strana z míst fotografií, závěr ze hřbitova, zblízka, z výšky a od řeky
  'vysehrad-pruceli': { eye: [-309, 1.7, 2562], target: [-271, 25, 2565.5] },
  'vysehrad-sady': { eye: [-222, 1.7, 2632], target: [-247, 19, 2572] },
  'vysehrad-zaver': { eye: [-196, 1.7, 2551], target: [-226, 17, 2567] },
  'vysehrad-portal': { eye: [-287, 1.7, 2561], target: [-272, 8, 2566.5] },
  'vysehrad-stit': { eye: [-296, 24, 2560], target: [-271, 24, 2566] },
  'vysehrad-vez': { eye: [-300, 45, 2595], target: [-268, 42, 2570] },
  'vysehrad-vyska': { eye: [-330, 60, 2640], target: [-250, 18, 2566] },
  'vysehrad-reka': { abs: true, eye: [-560, 3, 2480], target: [-255, 62, 2566] },
  'leopoldova-venku': { eye: [49.1, 1.7, 2721.9], target: [30, 8, 2707.2] },
  'leopoldova-stit': { eye: [42.6, 1.7, 2712.5], target: [30.5, 11, 2707.2] },
  'leopoldova-uvnitr': { eye: [11.3, 1.7, 2695.4], target: [30, 7, 2707.2] },
  'taborska-venku': { eye: [238.6, 1.7, 2879.9], target: [209.5, 5, 2871.5] },
  'taborska-uvnitr': { eye: [186.4, 1.7, 2859.6], target: [206, 5, 2868] },
  'cihelna-venku': { eye: [-134.5, 1.7, 2449.6], target: [-150.4, 7, 2462.4] },
  'cihelna-ulice': { eye: [-97, 1.7, 2461.5], target: [-150, 6, 2462] },
  'cihelna-uvnitr': { eye: [-160.5, 1.7, 2499.5], target: [-155.3, 5, 2481.6] },
  'cihelna-koruna': { abs: true, eye: [-198.3, 42.9, 2455.8], target: [-151.8, 40.6, 2468.0] },
  'cihelna-hradba': { abs: true, eye: [-70, 48, 2440], target: [-150, 36, 2464] },
  'radnice-nove-celo': { eye: [-39.7, 1.7, 1074.7], target: [-3.4, 27, 1038.9], fov: 60 },
  'radnice-nove-sikmo': { eye: [-16.0, 1.7, 1080.2], target: [-2.4, 30, 1039.0], fov: 62 },
  'radnice-nove-stity': { eye: [-11.9, 1.7, 1062.5], target: [-13.4, 11, 1038.3], fov: 60 },
  'radnice-nove-vodickova': { eye: [29, 1.7, 1000], target: [0.6, 27, 1039.2], fov: 50 },
  'radnice-nove-vstup': { eye: [21.1, 1.7, 1031.5], target: [3.8, 8, 1036.4] },
  'radnice-nove-vyska': { eye: [-74.0, 60, 1109.6], target: [-5.1, 26, 1034.8] },
  'valdstejn-celo': { eye: [-1163, 1.7, -272], target: [-1140, 9, -282], fov: 66 },
  'valdstejn-portal': { eye: [-1156, 1.7, -274], target: [-1140, 6, -281], fov: 62 },
  'valdstejn-nadvori': { eye: [-1106, 1.7, -294], target: [-1120, 8, -311], fov: 72 },
  'valdstejn-sala': { eye: [-1046, 1.7, -268], target: [-1091, 8, -268], fov: 50 },
  'valdstejn-vyska': { eye: [-1215, 55, -215], target: [-1118, 6, -285], fov: 46 },
  'schwarzenberg-namesti': { eye: [-1806.4, 1.7, -205.0], target: [-1761.3, 9, -179.7], fov: 66 },
  'schwarzenberg-stit': { eye: [-1760.8, 1.7, -220.9], target: [-1750.5, 13, -194.6], fov: 62 },
  'schwarzenberg-nadvori': { eye: [-1778.1, 2.4, -180.9], target: [-1756.9, 9, -169.4], fov: 76 },
  'schwarzenberg-jih': { eye: [-1704.5, 1.7, -115.0], target: [-1742.5, 24, -152.3], fov: 62 },
  'schwarzenberg-vyska': { eye: [-1698.3, 34, -256.3], target: [-1752.1, 8, -166.5], fov: 46 },
  // Palác Kinských: průčelí od Husova pomníku, z rohu náměstí, balkon a štít zblízka, střecha
  'opera-celo': { eye: [779.5, 1.7, 739.4], target: [815.2, 11, 758.5], fov: 44 },
  'opera-sikmo': { eye: [774.8, 1.7, 770.2], target: [810.2, 9, 770.9], fov: 58 },
  'opera-stit': { eye: [794.8, 1.7, 744.5], target: [812.9, 18.5, 756.5], fov: 30 },
  'opera-portikus': { eye: [811.3, 1.7, 740.6], target: [813.1, 6, 757.7], fov: 62 },
  'opera-zadni': { eye: [850.7, 1.7, 846.8], target: [853.3, 11, 807.5], fov: 58 },
  'opera-vyska': { eye: [767.9, 58, 744.3], target: [835.1, 12, 780.9], fov: 46 },
  'cernin-celo': { eye: [-2153.1, 1.7, -66.2], target: [-2190.9, 11, -120.3], fov: 66 },
  'cernin-portal': { eye: [-2173.3, 1.7, -129.3], target: [-2190.4, 5, -138.5], fov: 72 },
  'cernin-sloupy': { eye: [-2174, 1.7, -82], target: [-2186.9, 15, -84.5], fov: 70 },
  'cernin-zahrada': { eye: [-2238.2, 1.7, -253.9], target: [-2232.6, 14, -204.2], fov: 52 },
  'cernin-vyska': { abs: true, eye: [-2085.6, 150, -91.9], target: [-2217, 100, -142.5], fov: 52 },
  'cernin-dalka': { abs: true, eye: [-2183, 110, -332.5], target: [-2227, 103, -186.7], fov: 30 },
  'mikulas-ms-celo': { eye: [-1366.7, 1.7, -48.9], target: [-1321.6, 17, -52], fov: 56 },
  'mikulas-ms-portal': { eye: [-1345.5, 1.7, -45], target: [-1325.6, 7, -52.1], fov: 66 },
  'mikulas-ms-bok': { eye: [-1330, 34, 28], target: [-1290, 26, -45], fov: 60 },
  'mikulas-ms-ulice': { eye: [-1342, 1.7, -26.5], target: [-1288, 19, -38], fov: 74 },
  'mikulas-ms-kupole': { eye: [-1345, 44, 12], target: [-1279.6, 48, -51.1], fov: 40 },
  'mikulas-ms-zvonice': { eye: [-1251.5, 1.7, 2], target: [-1264.9, 34, -37.5], fov: 74 },
  'mikulas-ms-hodiny': { eye: [-1236, 50, -8], target: [-1264.9, 56, -37.5], fov: 36 },
  'mikulas-ms-most': { deck: true, eye: [-715, 1.7, 112], target: [-1280, 40, -45], fov: 24 },
  'mikulas-ms-nabrezi': { eye: [-604, 1.7, 600], target: [-1280, 42, -45], fov: 18 },
  'mikulas-ms-alsovo': { eye: [-519, 1.7, -25], target: [-1280, 48, -45], fov: 20 },
  // bazilika sv. Jiří: průčelí z náměstí, kaple, Jiřská s jižním portálem, závěr, výška a pohled zdálky
  'jiri-celo': { eye: [-1399, 1.7, -394], target: [-1362, 12, -406], fov: 60 },
  'jiri-celo-zblizka': { eye: [-1379, 1.7, -399.5], target: [-1362.6, 11, -405.5], fov: 72 },
  'jiri-stit': { abs: true, eye: [-1382, 86, -400], target: [-1361.5, 87, -406], fov: 38 },
  'jiri-kaple': { eye: [-1370, 1.7, -384.5], target: [-1358, 8, -396], fov: 66 },
  'jiri-jirska': { eye: [-1352, 1.7, -391], target: [-1332, 14, -405], fov: 74 },
  'jiri-portal': { eye: [-1335.5, 1.7, -396], target: [-1338.6, 5, -406], fov: 70 },
  'jiri-zaver': { eye: [-1298, 1.7, -418], target: [-1317, 11, -417], fov: 66 },
  'jiri-vyska': { abs: true, eye: [-1412, 118, -352], target: [-1340, 80, -410], fov: 40 },
  'jiri-dalka': { abs: true, eye: [-1240, 60, 120], target: [-1340, 85, -410], fov: 12 },
  // těsně před prolnutím úrovní detailu a za ním (70 a 200 m ve střední úrovni)
  'jiri-lod-63': { abs: true, eye: [-1414.3, 127.6, -363.6], target: [-1339.6, 87.6, -413.1], fov: 40 },
  'jiri-lod-71': { abs: true, eye: [-1420.4, 130.9, -359.6], target: [-1339.6, 87.6, -413.1], fov: 40 },
  'jiri-lod-172': { abs: true, eye: [-1497.3, 172.0, -308.8], target: [-1339.6, 87.6, -413.1], fov: 20 },
  'jiri-lod-185': { abs: true, eye: [-1507.2, 177.3, -302.2], target: [-1339.6, 87.6, -413.1], fov: 20 },
  'tomas-celo': { eye: [-1166.5, 1.7, -112.5], target: [-1150.5, 13, -130.5], fov: 74 },
  'tomas-naroznik': { eye: [-1165.5, 1.7, -111.7], target: [-1144.8, 12, -126.7], fov: 72 },
  'tomas-letenska': { eye: [-1130.7, 1.7, -95.0], target: [-1131.5, 11, -124.0], fov: 62 },
  'tomas-portal': { eye: [-1133.5, 1.7, -113.8], target: [-1132.9, 6, -122.9], fov: 70 },
  'tomas-vyska': { eye: [-1191.2, 60, -56.0], target: [-1123.8, 16, -137.8], fov: 46 },
  'tomas-dalka': { eye: [-1064.7, 50, -254.0], target: [-1132.0, 22, -140.0], fov: 34 },
  'staronova-namesti': { eye: [-215.5, 1.7, -268.2], target: [-196.5, 7.6, -284.1], fov: 62 },
  'staronova-zapad': { eye: [-213.8, 1.7, -280.3], target: [-200.6, 9.5, -285.3], fov: 74 },
  'staronova-vychod': { eye: [-172.6, 1.7, -271.7], target: [-193.4, 6.8, -282.8], fov: 64 },
  'staronova-dvere': { eye: [-208.5, 1.7, -269.2], target: [-201.6, 2.4, -277.2], fov: 56 },
  'staronova-vyska': { eye: [-221.7, 30, -257.7], target: [-193.7, 8, -285.8], fov: 42 },
  'vorsila-celo': { eye: [-397.3, 1.7, 658.5], target: [-390.8, 14, 675.5], fov: 76 },
  'vorsila-sikmo': { eye: [-373.5, 1.7, 654.9], target: [-386.1, 13, 675.4], fov: 70 },
  'vorsila-stit': { eye: [-396.1, 24, 655.1], target: [-390.8, 22, 675.5], fov: 50 },
  'jubilejni-celo': { eye: [751.5, 1.7, 323.5], target: [761.6, 11, 315.3], fov: 84 },
  'jubilejni-ulice': { eye: [743.9, 1.7, 307.8], target: [760.2, 10, 315.2], fov: 70 },
  'jubilejni-vyklenek': { eye: [751.3, 9, 318.5], target: [761.3, 11, 314.9], fov: 58 },
  'klaus-ulice': { eye: [-272.6, 1.7, -281.6], target: [-287.5, 5.5, -272.5], fov: 78 },
  'klaus-stit': { eye: [-262.5, 1.7, -270.5], target: [-280.4, 13, -263.0], fov: 62 },
  'klaus-hrbitov': { eye: [-304.5, 2.2, -241.0], target: [-292.0, 8, -258.5], fov: 62 },
  'pinkas-roh': { eye: [-332.5, 1.7, -181.0], target: [-316.0, 6.0, -192.5], fov: 68 },
  'pinkas-okna': { eye: [-326.5, 1.7, -187.0], target: [-317.8, 5.5, -192.0], fov: 74 },
  'pinkas-dvur': { eye: [-287.0, 14, -168.0], target: [-306.5, 7, -190.5], fov: 50 },
  'ignac-celo': { eye: [-74.9, 1.7, 1316.9], target: [-37.1, 17, 1334.5], fov: 58 },
  'ignac-portikus': { eye: [-58.3, 1.7, 1327.6], target: [-41.2, 6.5, 1334.4], fov: 62 },
  'ignac-stit': { eye: [-63.8, 20, 1323.7], target: [-38.1, 27, 1335.2], fov: 50 },
  'ignac-bok': { eye: [-50.3, 1.7, 1289.4], target: [-16.9, 17, 1328.1], fov: 62 },
  'snezna-celo': { eye: [109.2, 1.7, 506.0], target: [142.2, 16, 503.6], fov: 62 },
  'snezna-portal': { eye: [130.0, 1.7, 503.0], target: [140.3, 5.5, 503.9], fov: 62 },
  'snezna-zahrada': { eye: [192.3, 1.7, 568.3], target: [168.5, 24, 503.3], fov: 48 },
  'snezna-chor': { eye: [182.5, 30, 545.6], target: [167.5, 30, 503.5], fov: 52 },
  'emauzy-celo': { eye: [-327.1, 1.7, 1683.6], target: [-294.3, 15, 1688.8], fov: 66 },
  'emauzy-portal': { eye: [-307.6, 1.7, 1687.3], target: [-296.3, 5, 1689.0], fov: 64 },
  'emauzy-zaver': { eye: [-221.9, 1.7, 1653.9], target: [-250.8, 12, 1681.6], fov: 60 },
  'sitkov-nabrezi': { eye: [-498, 1.7, 1200], target: [-542.6, 22, 1143], fov: 60 },
  'sitkov-ban': { eye: [-515, 34, 1172], target: [-542.6, 37, 1143], fov: 46 },
  // Židovská radnice s Vysokou synagogou (jewishTownHall)
  'radnice-naroz': { eye: [-214.7, 1.7, -280.3], target: [-202.4, 10, -266.3], fov: 62 },
  'radnice-vez': { eye: [-215.6, 14, -279.2], target: [-201.3, 19, -265.4], fov: 56 },
  'radnice-hodiny': { eye: [-203.5, 1.7, -278.2], target: [-201.1, 14, -271.0], fov: 70 },
  'radnice-jih': { eye: [-212.4, 1.7, -236.3], target: [-205.9, 10, -260.0], fov: 66 },
  'vysoka-synagoga': { eye: [-195.5, 1.7, -278.9], target: [-191.9, 10, -271.9], fov: 78 },
  'radnice-dalka': { eye: [-247.2, 40, -308.6], target: [-198.6, 13, -256.6], fov: 40 },
  // z chodníku přes ulici: celé průčelí, mříž s lucernami a stromky
  'maisel-ulice': { eye: [-207.5, 1.7, -140.2], target: [-185, 6.6, -141.6], fov: 72 },
  'maisel-celo': { eye: [-201.5, 1.7, -135.4], target: [-185.0, 11.5, -142.5], fov: 78 },
  // Karlův most: z lodi mezi 3. a 6. pilířem po proudu a proti proudu, z Kampy
  'most-lod-jih': { abs: true, eye: [-742, 1.8, 150], target: [-764, 6, 108], fov: 58 },
  'most-lod-sever': { abs: true, eye: [-720, 1.8, 62], target: [-752, 6, 102], fov: 58 },
  'maisel-brana': { eye: [-200.9, 1.7, -139.3], target: [-185.5, 8, -141.5], fov: 74 },
  'maisel-stit': { eye: [-201.5, 13, -135.4], target: [-183.1, 15.5, -143.6], fov: 58 },
  'maisel-predsin': { eye: [-196.5, 1.7, -136.6], target: [-187.0, 4.2, -142.8], fov: 64 },
  'jakub-celo': { eye: [229.5, 1.7, -72], target: [235.5, 13, -91], fov: 75 },
  'jakub-jih': { eye: [230.1, 1.7, -65.0], target: [243.4, 17, -82.1], fov: 74 },
  'jakub-portal': { eye: [229.0, 1.7, -88.0], target: [234.4, 6, -89.9], fov: 78 },
  'brevnov-celo': { eye: [-4692, 1.7, 357.7], target: [-4648.4, 15, 313.3], fov: 48 },
  'brevnov-portal': { eye: [-4685, 1.7, 317], target: [-4671.6, 6, 314.3], fov: 60 },
  'brevnov-zaver': { eye: [-4559.7, 14, 342.7], target: [-4636, 22, 308.3], fov: 45 },
  'jakub-vyska': { eye: [217.5, 40, -39.4], target: [266.5, 20, -92.4], fov: 50 },
  'krizovnici-namesti': { eye: [-514.9, 1.7, 159.0], target: [-502.1, 17, 123.1], fov: 66 },
  'krizovnici-naroznik': { eye: [-488.2, 1.7, 155.9], target: [-500.7, 14, 129.7], fov: 66 },
  'krizovnici-portal': { eye: [-504.9, 1.7, 143.5], target: [-504.4, 5.2, 131.8], fov: 60 },
  'krizovnici-vyska': { eye: [-549.6, 34, 145.4], target: [-501.0, 22, 119.2], fov: 46 },
  'krizovnici-most': { eye: [-598, 1.7, 141], target: [-501.0, 24, 119.2], fov: 34 },
  'agnes-zahrada': { eye: [209.4, 1.7, -594.2], target: [223.5, 9, -550.4], fov: 62 },
  'agnes-zaver': { eye: [281.1, 1.7, -554.2], target: [254.8, 11, -554.2], fov: 60 },
  'agnes-stit': { eye: [176.7, 1.7, -604.7], target: [191.4, 8, -591.6], fov: 62 },
  'agnes-dvorek': { eye: [211.9, 1.7, -563.5], target: [220, 8, -551.4], fov: 70 },
  'agnes-vyska': { eye: [240.1, 42, -623], target: [207.6, 8, -547.4], fov: 44 },
  'kinsky-namesti': { eye: [11.9, 1.7, -11], target: [21.5, 8.6, -45], fov: 56 },
  'kinsky-celo': { eye: [0.5, 1.7, -39.8], target: [21.5, 9, -47], fov: 80 },
  'kinsky-portal': { eye: [10, 1.7, -33], target: [21.7, 6, -40.5], fov: 62 },
  'kinsky-stit': { eye: [6, 1.7, -34], target: [21.5, 15, -41], fov: 34 },
  'kinsky-vyska': { eye: [-28, 38, 4], target: [26, 9, -48], fov: 42 },
  'rudolfinum-celo': { eye: [-414, 1.7, -192], target: [-428, 13, -228], fov: 76 },
  'rudolfinum-sikmo': { eye: [-482, 1.7, -196.2], target: [-429.2, 15, -229.3] },
  'rudolfinum-zadni': { abs: true, eye: [-462, 24, -368], target: [-429.3, 13, -290] },
  'rudolfinum-schody': { eye: [-446.2, 1.7, -213.3], target: [-427.4, 10, -224.7] },
  'rudolfinum-najezd': { eye: [-371.7, 1.7, -205], target: [-397.4, 12, -239.2] },
  'rudolfinum-reka': { abs: true, fov: 30, eye: [-640, 8, -330], target: [-428, 17, -265] },
  'rudolfinum-vyska': { eye: [-478, 55, -150], target: [-424, 16, -252] },
  // Prašná brána: z Celetné, od náměstí Republiky, sochy zblízka, průjezd a dálka z věže radnice
  'prasna-celetna': { eye: [410, 1.7, 30], target: [462, 25, 28.3], fov: 62 },
  'prasna-namesti': { eye: [480.5, 1.7, 47], target: [463, 27, 28.8], fov: 70 },
  'prasna-sochy': { fov: 34, eye: [480.5, 1.7, 40], target: [466, 24, 29.5] },
  'prasna-prujezd': { eye: [476, 1.7, 33.5], target: [462, 7.5, 28.3] },
  'prasna-dalka': { abs: true, fov: 14, eye: [-20, 66, 12], target: [462, 42, 28.3] },
  'obecni-celo': { eye: [525, 1.7, 5], target: [496, 15.5, -11.5], fov: 64 },
  'obecni-portal': { fov: 34, eye: [517, 1.7, -1], target: [497.5, 19, -10.8] },
  'obecni-kridlo': { eye: [507, 1.7, 24], target: [484, 12, -2], fov: 70 },
  'obecni-namesti': { eye: [545, 1.7, -72], target: [497, 15, -30], fov: 55 },
  'obecni-vyska': { eye: [466, 46, 33], target: [488, 21, -12], fov: 62 },
  'salvator-celo': { eye: [-514, 1.7, 145], target: [-484, 12.5, 149.5], fov: 66 },
  'salvator-sochy': { fov: 36, eye: [-508, 1.7, 153], target: [-484, 18, 150] },
  'salvator-vyska': { abs: true, fov: 50, eye: [-556, 46, 205], target: [-466, 24, 148] },
  'klementinum-brana': { eye: [-494, 1.7, 137], target: [-479.5, 9.5, 134], fov: 72 },
  'klementinum-ulice': { eye: [-486, 1.7, 121], target: [-452, 11, 70], fov: 65 },
  'klementinum-vez': { abs: true, fov: 42, eye: [-323.3, 38, 115.3], target: [-345.3, 45.5, 96.3] },
  'klementinum-dvur': { eye: [-311.3, 1.7, 62.3], target: [-345.3, 43, 96.3], fov: 34 },
  'klementinum-dalka': { abs: true, fov: 26, eye: [-545, 48, 168], target: [-345.3, 42, 96.3] },
  'loreta-celo': { eye: [-2168, 1.7, -188], target: [-2131.4, 14, -194.7], fov: 68 },
  'loreta-portal': { eye: [-2149.5, 1.7, -199.5], target: [-2133.5, 7.5, -193.5], fov: 66 },
  'loreta-vez': { eye: [-2150, 1.7, -190], target: [-2131, 21, -194.7], fov: 34 },
  'loreta-nadvori': { eye: [-2106.8, 1.7, -216.3], target: [-2114, 6.5, -198], fov: 72 },
  'loreta-vyska': { abs: true, fov: 50, eye: [-2078, 128, -252], target: [-2115, 90, -198] },
  'loreta-dalka': { abs: true, fov: 30, eye: [-2272, 122, -129], target: [-2125, 98, -196] },
  // Strahov: nádvoří před bazilikou, portál, knihovna, zvonice od severu, zahrady, průjezd, rajský dvůr a výška
  'strahov-celo': { eye: [-2356.9, 1.7, 120.1], target: [-2320.6, 13, 118.2], fov: 66 },
  'strahov-portal': { eye: [-2334.5, 1.7, 125], target: [-2320.6, 8, 117.9], fov: 64 },
  'strahov-knihovna': { eye: [-2355.6, 1.7, 110.7], target: [-2335.4, 10, 128.5], fov: 62 },
  'strahov-veze': { abs: true, eye: [-2318, 132, 67.9], target: [-2269.7, 134, 107.4], fov: 56 },
  'strahov-vychod': { eye: [-2181.5, 1.7, 68.1], target: [-2262.7, 30, 112.2], fov: 62 },
  'strahov-petrin': { abs: true, eye: [-2165, 150, 235], target: [-2272, 108, 120], fov: 48 },
  'strahov-prujezd': { eye: [-2250.7, 1.7, 52.9], target: [-2257.7, 5, 82.7], fov: 62 },
  'strahov-dvur': { eye: [-2282.2, 1.7, 158.7], target: [-2270.2, 14, 125.9], fov: 72 },
  'strahov-vyska': { abs: true, eye: [-2410.5, 178, 53.1], target: [-2267.9, 112, 132.6], fov: 50 },
  'stavovske-celo': { eye: [128.9, 1.7, 212.6], target: [138.6, 11, 196.1], fov: 78 },
  'stavovske-vchod': { eye: [134.3, 1.7, 211], target: [137.9, 9, 196.7], fov: 74 },
  'stavovske-bok': { eye: [143.4, 1.7, 217], target: [167.1, 8, 186.3], fov: 66 },
  'stavovske-balkon': { eye: [164.1, 1.7, 199.7], target: [176, 9, 181.3], fov: 72 },
  'stavovske-trh': { eye: [208.8, 1.7, 124.3], target: [194.9, 10, 148], fov: 60 },
  'stavovske-vyska': { abs: true, eye: [140.5, 68.3, 262.9], target: [166, 22.3, 172.7], fov: 44 },
  'most-dalka': { abs: true, eye: [-600, 34, 330], target: [-790, 8, 95] },
};
// čekání na stavbu a vypálení lamp v malém okně: bez GPU je snímek v plném rozlišení o řád pomalejší
const full = { width: Number(process.env.DAILY_WIDTH ?? 1280), height: Number(process.env.DAILY_HEIGHT ?? 720) }, small = { width: 320, height: 180 };
await shootViews({
  quality: 'ultra',
  setupPage: async (page) => {
    await page.setViewportSize(small);
    // sochy Karlova mostu se před kamerou nemění: začít na mostě, kde se vymění všechny ještě před startem
    if (pos[1]?.split(',').some((v) => v.startsWith('most-'))) await page.addInitScript(() => localStorage.setItem('prague-life-save', JSON.stringify({ v: 5, pos: [-701.6, 116.4], heading: 0, money: 500 })));
  },
  prepareView: async (page, name, state) => {
    await page.setViewportSize(small);
    await page.evaluate((c) => {
      const g = window.game, deck = c.deck ? g.bridges.deckAt(c.eye[0], c.eye[2]) ?? 0 : 0, level = (x, z) => (c.abs ? 0 : c.deck ? g.bridges.deckAt(x, z) ?? deck : g.collision.terrain.heightAt(x, z)), place = ([x, h, z]) => [x, level(x, z) + h, z];
      const eye = place(c.eye), target = place(c.target);
      g.player.pos.set(eye[0], eye[1] - 1.7, eye[2]);
      window.defaultFov ??= g.settings.fov; g.camera.fov = g.settings.fov = c.fov ?? window.defaultFov; g.camera.updateProjectionMatrix();
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
      // hráč z výšky oka spadne: převoz do nemocnice by odvedl i načítání města a kamera by viděla jen hrubé bloky
      g.player.fallEmergencyProtected = true;
      g.player.avatar.root.visible = false;
    }, CAMERAS[name]);
    // bez GPU by se úroveň mohla sama snížit: snímek musí vzniknout v té, která je v jeho názvu
    const level = await page.evaluate(() => window.game.settings.quality);
    if (level !== arg('quality', 'ultra')) throw new Error(`Úroveň grafiky je ${level}, ne ${arg('quality', 'ultra')}`);
    if (arg('quality', 'ultra') === 'ultra') await page.evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); });
    // hráč se právě přesunul ke kameře: bez blízkých dlaždic by na snímku chyběla dlažba, lampy i podrobné domy
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 600000 });
    // vějíře lamp naráz: po 1 ms na snímek by bez GPU trvaly desítky minut
    await page.evaluate(() => { const l = window.game.city.lamps; if (l.updateLight.fast) return; const f = l.updateLight, all = function (r, c, o, _, fire) { f.call(this, r, c, o, 1e9, fire); }; all.fast = true; l.updateLight = all; });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    // rozmístění a stíny lamp naráz: po snímcích by to bez GPU trvalo desítky minut
    await page.evaluate(() => { const g = window.game, l = g.city.lamps; l.pump(60000); l.updateLight(g.renderer, g.camera.position, true, 120000); });
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 1200000 });
    // Zevnitř domu chybí jeho zdi (hra kreslí jen líc), ale cedule a římsy zůstanou viset ve vzduchu.
    if (await page.evaluate(({ eye: [x, h, z], deck }) => { const c = window.game.collision; return !deck && h < 4 && c.inside(x, z, c.terrain.heightAt(x, z) + 0.2); }, CAMERAS[name])) console.log(`⚠ ${name}: kamera stojí uvnitř domu, snímek je k ničemu`);
    // posun hodin mezi stavy nechá sníh při teplotě nad nulou roztát nebo zem oschnout: pokrývku nastavit znovu
    await page.evaluate((q) => { const w = window.game.city.weather; w.snowCover = q.snow ?? 0; w.wet = q.wet ?? 0; }, state);
    // podrobné modely se staví postupně
    for (let t = 0; ; t += 20) {
      const left = await page.evaluate(() => { const f = window.game.ultraLandmarks; return f?.pending === true ? `${Object.keys(f.stats).length} postaveno, čeká ${f.waiting.join(' ')}` : ''; });
      if (!left) break;
      if (t >= 1200) throw new Error(`Podrobné modely se nepostavily: ${left}`);
      console.log(`${name}: ${left}`);
      await page.waitForTimeout(20000);
    }
    await page.setViewportSize(full);
  },
  out, only: pos[1]?.split(','), moving: true, settle: 0.15,
  metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)),
  views: Object.entries(CAMERAS).map(([name, c]) => {
    const [lat, lon] = toLatLon(c.eye[0], c.eye[2]), [tLat, tLon] = toLatLon(c.target[0], c.target[2]);
    return [name, lat, lon, tLat, tLon, 0, 0.5];
  }),
});
