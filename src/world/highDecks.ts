// Mosty, které vyhlazený výškopis stáhl k ulici: desku drží skutečná výška z DMP ČÚZK (#1805: bez detailu).
// Násep pod nájezdy nahrazují plné opěry, nad přemosťovanou ulicí zůstává celé rozpětí volné.
import { ringDeckSlab } from '../roads/ringPortals';
import deckHeights from '../data/bridgeDeckHeights.json';

type XZ = [number, number];
interface Approach {
  /** Lomené body nájezdu od konce mostu (osy cest z OpenStreetMap). */
  via: XZ[];
  /** Podélný sklon dolů od desky; 0 = deska zůstává vodorovně, dokud ji nedožene terén. */
  grade: number;
  /** Bez plné opěry: pod nájezdem vede pěšina, deska tu stojí volně. */
  open?: boolean;
  /** Nájezd vede přes prohlubeň: neskončí u prvního dotyku s terénem, ale až na konci lomené čáry. */
  through?: boolean;
  /** Od `after` metrů od konce mostu nájezd klesá se sklonem `grade`: u rozpletu drží výšku sousední desky, dál sejde k zemi. */
  later?: { after: number; grade: number };
  /** Výškový průběh [m od konce mostu, m n. m.] se zaoblenými lomy; nájezd jde po celé lomené čáře a `grade` neplatí. */
  profile?: [number, number][];
}
interface Site {
  /** Nájezd u prvního a u posledního bodu mostu. */
  start: Approach; end: Approach;
  /** O kolik je deska na každé straně širší než v datech; záporné ubírá chodníky, které by překryly nižší sousední desku. */
  widen?: number;
  /** Osa desky se zhustí o body výškového profilu z datového souboru. */
  knots?: boolean;
  /** Konce desky bez kulatého přesahu: nájezd končí na svažité zemi a přesah by nad ní držel neviditelný schod. */
  /** `start`/`end`: jen ten konec; na druhém navazuje další deska a přesah tam musí zůstat. */
  flatEnds?: boolean | 'start' | 'end';
  slopedCaps?: boolean;
  /** Tloušťka desky, kde výchozí (1,4 m) ubírá podjezdu. */
  slab?: number;
  /** Hladký parapet vlastní barvy místo kamene opěr. */
  parapet?: string;
  /** Úzká lávka: sloup pouliční lampy by stál v cestě. */
  noPoles?: boolean;
  /** Konec desky v úrovni pěšin: od uzlu `at` je parapet `length` metrů volný, jinak jeho nároží stojí v cestě. */
  mouth?: { at: XZ; length: number };
  /** Prosté schody od pěšiny, kterou opěra odřízla: z uzlu na ose nájezdu směrem k `toward`. */
  /** Schody od hrany desky: uzel na desce a body cesty OSM až k patě. */
  stairs?: { id: number; node: XZ; path: XZ[]; ramp?: boolean }[];
  /** Doplňkové kusy zábradlí [ax, az, bx, bz]: u konce ramene schodů v jeho výšce, jinak ve výšce desky. */
  rails?: [number, number, number, number][];
}

/** Zapnuto jen pro vyjmenované mosty; další místo znamená záznam tady a výšku v datovém souboru. */
const SITES: Record<number, Site> = {
  // Tři koleje přes Vídeňskou (u depa Kačerov): desky ve výšce náspu podle DMP, násep za nimi doplňují uzly z DMR.
  180416584: { start: { via: [[2520.6,5774.3], [2537.5,5768.2], [2558.8,5760.2], [2576.9,5751.7], [2592.8,5742.9], [2619,5727], [2639.6,5712.7]], grade: 0 }, end: { via: [[2403.2,5795.9], [2338,5804.1]], grade: .012 }, slab: .45 },
  38089413: { start: { via: [[2534,5761.2], [2556.1,5752.4], [2576.8,5743], [2596.7,5732.2], [2615.2,5720.7], [2620.7,5716.8]], grade: 0 }, end: { via: [[2437.9,5784.4], [2411.1,5788.2], [2408.3,5788.6], [2402.9,5789.3], [2328.2,5799.1]], grade: .012 }, slab: .45 },
  4844971: { start: { via: [[2531.3,5752.6], [2552.2,5744.4], [2574.3,5734.8], [2592.1,5724.8], [2611.2,5712.9], [2628.1,5701.3]], grade: 0 }, end: { via: [[2436.1,5775], [2410.5,5778.5], [2388.5,5781.3], [2367.6,5784.1], [2275.6,5795.6]], grade: .012 }, slab: .45 },
  // Jižní spojka nad Vídeňskou (obě vozovky, odbočka) a chodník vedle ní: desky stoupají k východu o 4 % podle DMP,
  // nájezdy pokračují po silnici, násep doplňují uzly z DMR.
  1240416819: { start: { via: [[2530.9, 5523.8], [2510.5, 5521.7], [2490, 5520.1], [2469.5, 5519.1]], grade: .04 }, end: { via: [], grade: 0 }, slopedCaps: true },
  915414927: { start: { via: [], grade: 0 }, end: { via: [[2637.6, 5539.5], [2655, 5542.3], [2672.4, 5545.1], [2689.6, 5547.9], [2706.9, 5550.7]], grade: -.041, through: true }, slopedCaps: true },
  915414925: { start: { via: [], grade: 0 }, end: { via: [[2626.5, 5546.1], [2631.4, 5549.6], [2635.7, 5553.7]], grade: -.041 }, slopedCaps: true },
  1240416821: {
    start: { via: [[2647.2, 5526], [2663.9, 5528.6], [2680.6, 5531.4], [2697.3, 5534.1], [2714.1, 5536.7]], grade: -.0354, through: true },
    end: { via: [[2541.8, 5509.7], [2521.7, 5507.5], [2501.6, 5505.8]], grade: .038 },
    slopedCaps: true,
  },
  // Estakáda na východ od Vídeňské až po násep (x 2914), kde DMP a DMR splývají; za ní už žádný nízký most není.
  1162221036: { start: { via: [], grade: 0 }, end: { via: [], grade: 0 }, slopedCaps: true },
  1162221035: { start: { via: [[2695.4, 5557.9], [2690.6, 5558.8], [2681.4, 5561], [2677.6, 5562.6], [2673.9, 5564.7], [2670.5, 5567.2], [2667.2, 5570.2], [2664.3, 5573.5], [2661.9, 5577.2], [2658, 5584.9]], grade: .041, later: { after: 28, grade: .09 } }, end: { via: [], grade: 0 }, slopedCaps: true },
  25923937: { start: { via: [[2914.3, 5546.5], [2931.3, 5545.3], [2948.2, 5543.7]], grade: -.0222 }, end: { via: [], grade: 0 }, slopedCaps: true },
  25923942: { start: { via: [], grade: 0 }, end: { via: [[2920.5, 5561.3], [2943.1, 5559.4], [2965.6, 5556.7]], grade: -.015 }, slopedCaps: true },
  // 5. května nad Michelskou: desky ve výšce z DMP; na východ plynule klesají k dnešnímu, nižšímu uzlu
  24610906: { knots: true, slopedCaps: true, start: { via: [[2871.4, 4896.8], [2798.9, 4847.8]], grade: -.01055 },
    end: { via: [[3094, 5042.5], [3110.2, 5052.5], [3132.6, 5066.5]], grade: 0, profile: [[0.0, 251.252], [2.7, 251.105], [5.5, 250.958], [8.2, 250.811], [11.0, 250.664], [13.7, 250.516], [16.5, 250.369], [19.2, 250.222], [21.9, 250.076], [24.7, 249.931], [27.4, 249.785], [30.1, 249.639], [32.8, 249.494], [35.5, 249.348], [38.3, 249.204], [41.2, 249.064], [44.1, 248.942], [47.1, 248.839], [50.0, 248.754], [52.9, 248.688], [55.9, 248.64], [58.8, 248.611], [61.7, 248.6], [64.7, 248.6]] } },
  24610908: { knots: true, slopedCaps: true, start: { via: [[3118.2, 5042], [3137.9, 5054.4], [3144.7, 5058.7]], grade: 0, profile: [[0.0, 250.905], [3.0, 250.745], [6.0, 250.586], [9.0, 250.426], [11.9, 250.266], [14.9, 250.106], [17.9, 249.946], [20.9, 249.786], [23.9, 249.626], [26.9, 249.466], [29.9, 249.306], [32.8, 249.152], [35.8, 249.019], [38.7, 248.905], [41.6, 248.809], [44.5, 248.731], [47.4, 248.671], [50.3, 248.629], [53.2, 248.606], [56.1, 248.6], [58.8, 248.6], [61.5, 248.6], [64.2, 248.6]] },
    end: { via: [[2878.2, 4885.6], [2805.8, 4836.7]], grade: -.0102 } },
  985447026: {
    start: { via: [], grade: 0 }, end: { via: [[2530, 5533.5], [2515, 5531.4], [2500, 5529.2]], grade: .045 },
    slab: .5, parapet: '#b9b8b3', noPoles: true,
    stairs: [{ id: 985447025, node: [2613.2, 5546.4], path: [[2611.1, 5548.7], [2606.7, 5549.1], [2605.2, 5549.1], [2603.1, 5546.9]] }],
    // čelo lávky na východě a nároží v lomu schodů, jinak se tudy dá spadnout
    rails: [[2613.43, 5545.17, 2613.46, 5547.75], [2611.91, 5549.44, 2611.2, 5549.8]],
  },
  // Pod Krejcárkem: mřížka terénu je před mostem příčně nakloněná, vozovku i lávku proto vede deska
  25925537: { start: { via: [[3470.2, -523.5]], grade: .023 }, end: { via: [[3361.7, -455.3], [3355.8, -441.6]], grade: 0 }, slab: .35 },
  142803917: { start: { via: [[3470, -533.6], [3482, -541.5], [3495, -549.6], [3510, -560], [3525, -570]], grade: .14 },
    end: { via: [], grade: 0 }, slab: .35, noPoles: true },
  // cyklostezka po bývalé trati přes ulici Pod Krejcárkem: vyhlazená zem stáhla desku až k vozovce
  27431526: {
    start: { via: [[3342, -448.4], [3336.3, -447.6], [3311.3, -444.9], [3301.6, -443], [3283, -437.8], [3253.1, -427.9]], grade: .08 },
    end: { via: [[3449.8, -469.4], [3462.1, -472.2]], grade: .05 },
    slab: .6, parapet: '#b9b8b3', noPoles: true,
    // Pěšiny, které zvednutá deska odřízla od cyklostezky (v terénu vedou po schodech a náspu).
    stairs: [
      { id: 27940761, node: [3336.3, -447.6], path: [[3338, -435.8]] },
      // Ostrý lom pěšiny je zaoblený, aby zábradlí ramen na vnější straně nenechalo mezeru.
      { id: 294030790, node: [3336.3, -447.6], path: [[3336.3, -449.7], [3336.7, -450.7], [3337.5, -451.4], [3338.9, -451.8], [3344.1, -452.6], [3347.3, -454.4]] },
      { id: 142294154, node: [3449.8, -469.4], path: [[3449.8, -467.1], [3441.2, -458.9]], ramp: true },
    ],
  },
  // Jižní spojka nad Záběhlickou (východní a západní pás): výšky obou pásů jsou v každém místě stejné (průměr DMP),
  // jinak krajnice vyššího pásu přečnívá do vozovky nižšího. Na severu desku dožene násep, na jihu klesá na zem.
  // Pod severním nájezdem východního pásu prochází pěšina 171552908: bez opěry a bez chodníků.
  12241788: { start: { via: [[4175, 3680.1], [4179.8, 3768.2]], grade: .02 }, end: { via: [[4164.8, 3445.7], [4165.6, 3431]], grade: 0, open: true }, widen: -2, slab: .6 },
  12241790: { start: { via: [[4149.6, 3443.6], [4151.1, 3425.9]], grade: 0 }, end: { via: [[4158.9, 3666.8], [4162.7, 3740.4]], grade: .02 } },
  // Liberecká: vyhlazený výškopis stáhl tři mosty i předpolí o 1–2,5 m; zem u nájezdů doplňují uzly z DMR.
  13133975: { start: { via: [[3226, -3335], [3212, -3334], [3190, -3332], [3170, -3331]], grade: .035 }, end: { via: [[3321, -3347], [3336, -3347]], grade: 0 }, slab: .42, widen: -2, flatEnds: true },
  13133978: { start: { via: [[3226, -3347], [3200, -3345], [3175, -3343]], grade: .046 }, end: { via: [[3327, -3359], [3346, -3363], [3368, -3368]], grade: -.035 }, slab: .45, widen: -2, flatEnds: true },
  15230402: { start: { via: [], grade: 0 }, end: { via: [[3472, -3406], [3495, -3417], [3520, -3428]], grade: .025 }, slab: .6, flatEnds: true },
  13133992: { start: { via: [[3325, -3368], [3346, -3374], [3360, -3377]], grade: -.037 }, end: { via: [[3229, -3356], [3200, -3354], [3175, -3352]], grade: .046 }, slab: .45, flatEnds: true },
  15230388: { start: { via: [[3477, -3421], [3492, -3427], [3504, -3434]], grade: .025 }, end: { via: [[3360, -3377], [3346, -3374]], grade: 0 }, slab: .6, flatEnds: true },
  // most Velká Hrabovka přes Husitskou (cyklostezka po bývalé trati)
  172856036: {
    // Koruna náspu na západě ve vyhlazeném terénu chybí, proto 5% rampa.
    start: { via: [[1643.5, 77.3], [1631.4, 82.4], [1618, 86.9], [1605.6, 90.5]], grade: .05 },
    end: { via: [[1714.6, 44.7], [1735.2, 37.6], [1752.5, 32.5]], grade: 0 },
    stairs: [{ id: 910804963, node: [1654.5, 72.3], path: [[1661.4, 78]] }],
  },
  // lávka pro pěší a kola přes Chotkovu mezi Letenskými a Chotkovými sady
  25401460: {
    start: { via: [[-812.9, -779], [-806, -779.5]], grade: .1 },
    end: { via: [[-870.4, -774.7], [-873.8, -780.5]], grade: .1 },
    slab: .6,
    parapet: '#b9b8b3',
    noPoles: true,
  },
  // lávka přes Radlickou a tramvaj na Chaplinově náměstí: severní konec je v úrovni země, jižní pokračuje
  // vodorovně do svahu. Zem pod ní dorovnává fitFootbridgeGround ve startTerrain.ts.
  31191318: {
    start: { via: [], grade: 0 },
    end: { via: [[-3139.5, 5854.3]], grade: 0 },
    slab: .6,
    parapet: '#b9b8b3',
    noPoles: true,
    mouth: { at: [-3118.3, 5799.3], length: 1.2 },
  },
  // 5. května, obě vozovky a odbočka nad podjezdem: vyhlazený výškopis stáhl desku až o 3 m (spoj dvou dílů
  // dělal propad). Ulice je tu skoro rovná, proto nájezdy klesají jen 0,5 až 1,2 %; ve společném uzlu díly navazují výškou a nájezd nemají.
  // Zem pod nájezdy srovnává fitBridgeApproaches ve startTerrain.ts.
  42612415: { start: { via: [[2155.6, 4377.2]], grade: .005 }, end: { via: [], grade: 0 } },
  764380276: { start: { via: [[2150.3, 4385.2]], grade: .005 }, end: { via: [], grade: 0 } },
  764380275: { start: { via: [], grade: 0 }, end: { via: [[2277.2, 4472.0]], grade: .012 } },
  42612410: { start: { via: [[2297.1, 4470.1]], grade: .007 }, end: { via: [[2175.1, 4376.9]], grade: .005 } },
  // Nuselské schody, dvě železniční koleje nad Bělehradskou: vyhlazený výškopis stáhl desky až o 2,5 m.
  // Desky jsou vodorovné, nájezdy po kolejích klesají k náspu (na jihu po sklonu DMR, až 1,5 %). Terén ulice a náspu
  // srovnává fitBridgeApproaches ve startTerrain.ts.
  25172641: {
    start: { via: [[1105, 2186], [1104, 2195], [1103, 2205], [1100, 2215], [1098, 2224], [1095, 2234], [1088, 2253], [1084, 2264], [1079, 2273], [1071, 2288]], grade: .015 },
    end: { via: [[1106, 2140], [1106, 2133], [1105, 2124], [1104, 2116], [1102, 2109], [1101, 2102], [1099, 2093], [1096, 2083], [1093, 2075]], grade: .006 },
    slab: .45,
  },
  158905790: {
    start: { via: [[1098, 2129], [1097, 2119], [1096, 2110], [1093, 2100], [1091, 2090], [1089, 2080], [1087, 2073]], grade: .006 },
    end: { via: [[1098, 2182], [1097, 2192], [1096, 2200], [1095, 2205], [1093, 2215], [1090, 2225], [1087, 2234], [1083, 2244]], grade: .01 },
    slab: .45,
  },
  // Křesomyslova, tři koleje nad tramvají: vyhlazený výškopis stáhl desky až o 4 m. Výšky podle DMP ČÚZK, na východ
  // vodorovně po násep, na západ klesají po kolejích 1,5 %. Terén se nemění, pod nájezdy stojí prosté opěry.
  158905787: {
    start: { via: [[981,2378],[1016,2346]], grade: 0 }, // 158905786
    end: { via: [[872,2476],[858,2487],[846,2494],[829,2504],[814,2511],[798,2518],[785,2522],[771,2526],[759,2529],[745,2531]], grade: .015 }, // 913805579
    slab: .45,
  },
  115925360: {
    start: { via: [[880,2485],[870,2492],[858,2500],[845,2507],[832,2514],[819,2520],[801,2527],[787,2531],[773,2535],[759,2538]], grade: .015 }, // 913805577
    end: { via: [[990,2386],[1011,2368]], grade: 0 }, // 115925359
    slab: .45,
  },
  25922387: {
    start: { via: [[877,2480],[866,2488],[853,2496],[841,2503],[828,2510],[817,2515],[803,2520],[791,2525],[779,2528],[768,2531],[757,2533]], grade: .015 }, // 115925352
    end: { via: [[985,2382],[1018,2352]], grade: 0 }, // 4646774
    slab: .45,
  },
  // Otakarova: trať k Vršovicím přes ulici a tramvaj (#646). Vyhlazený výškopis prohnul 19 desek až o 6 m, podle DMP
  // leží všechny v jedné rovině. Obě skupiny desek sdílejí koleje, nájezdy proto vedou po zemních kolejích mezi nimi;
  // násep srovnává fitBridgeApproaches ve startTerrain.ts.
  24964011: {
    start: { via: [], grade: .008 },
    end: { via: [[1452.2,2331.8],[1436.8,2324.8]], grade: .008 }, // 503211664
    slab: .45,
  },
  158902190: {
    start: { via: [[1547.1,2384],[1557.5,2387.7],[1583.2,2398.2]], grade: .008 }, // 896772266
    end: { via: [], grade: .008 },
    slab: .45,
  },
  158902231: {
    start: { via: [[1450.2,2336.2],[1445.8,2334.1]], grade: .008 }, // 503211662
    end: { via: [], grade: .008 },
    slab: .45,
  },
  158902235: {
    start: { via: [], grade: .008 },
    end: { via: [[1433.1,2333.4]], grade: .008 }, // 503211666
    slab: .45,
  },
  747409540: {
    start: { via: [[1431.2,2337.8]], grade: .008 }, // 856710673
    end: { via: [], grade: .008 },
    slab: .45,
  },
  750374843: {
    start: { via: [], grade: .008 },
    end: { via: [[1429.2,2342.3]], grade: .008 }, // 757829036
    slab: .45,
  },
  750374845: {
    start: { via: [[1471.1,2361.7]], grade: .008 }, // 757829036
    end: { via: [[1407.5,2332]], grade: .008 }, // 1489728645
    slab: .45,
  },
  757829037: {
    start: { via: [], grade: .008 },
    end: { via: [[1556.2,2401.9],[1588.6,2420.6],[1629.9,2443.8]], grade: .008 }, // 1088955676
    slab: .45,
  },
  866996665: {
    start: { via: [[1442.4,2339.5],[1432.6,2334.4]], grade: .008 }, // 866996666
    end: { via: [], grade: .008 },
    slab: .45,
  },
  869074834: {
    start: { via: [[1430.8,2338.8]], grade: .008 }, // 856710674
    end: { via: [], grade: .008 },
    slab: .45,
  },
  884935904: {
    start: { via: [], grade: .008 },
    end: { via: [[1546.4,2392.1],[1559.5,2398.8],[1576,2408.1],[1586.9,2414.4]], grade: .008 }, // 821359370
    slab: .45,
  },
  896772265: {
    start: { via: [[1445.8,2334.1]], grade: .008 }, // 1489728639
    end: { via: [[1400.7,2309.3],[1377.8,2297.3]], grade: .008 }, // 896772264
    slab: .45,
  },
  896772267: {
    start: { via: [[1547.1,2384],[1556.6,2389.4],[1581.3,2402.4]], grade: .008 }, // 866996669
    end: { via: [], grade: .008 },
    slab: .45,
  },
  503211663: {
    start: { via: [[1452.2,2331.8],[1487.9,2348.5]], grade: .008 }, // 503211664
    end: { via: [[1377.8,2297.3],[1373.7,2295.5],[1359.5,2289.2],[1358,2288.5]], grade: .008 }, // 913805574
    slab: .45,
  },
  503211665: {
    start: { via: [[1389.9,2308.2],[1357.1,2293],[1355.4,2292.2]], grade: .008 }, // 1150921377
    end: { via: [[1445.8,2334.1]], grade: .008 }, // 1489728640
    slab: .45,
  },
  1489728641: {
    start: { via: [[1479.4,2355.2]], grade: .008 }, // 503211666
    end: { via: [[1400.5,2318.4]], grade: .008 }, // 503211661
    slab: .45,
  },
  1489728642: {
    start: { via: [[1400.5,2318.4]], grade: .008 }, // 866996667
    end: { via: [[1442.4,2339.5],[1476.1,2357.7]], grade: .008 }, // 866996666
    slab: .45,
  },
  1489728643: {
    start: { via: [[1398.3,2322.6]], grade: .008 }, // 503211660
    end: { via: [[1475.3,2358.4]], grade: .008 }, // 856710673
    slab: .45,
  },
  1489728644: {
    start: { via: [[1398.3,2322.6]], grade: .008 }, // 747409530
    end: { via: [[1472,2361]], grade: .008 }, // 856710674
    slab: .45,
  },
  // cyklostezka přes tramvajové koleje (Seifertova – Riegrovy sady), nájezdy vedou po navazujících stezkách
  279818078: {
    start: { via: [[1254.2, 195.4], [1253.2, 199.8], [1253.7, 202.3], [1249.6, 212.8]], grade: .08 },
    end: { via: [[1276.4, 156.4], [1281.2, 150.9], [1293.4, 140.7]], grade: .08 },
    stairs: [
      { id: 30761381, node: [1254.2, 195.4], path: [[1255.6, 196.1], [1257.3, 196.6], [1259, 196.8], [1260.7, 196.6], [1262.4, 196.1], [1263.9, 195.3], [1265.2, 194]] },
      { id: 30761384, node: [1276.4, 156.4], path: [[1277.8, 157], [1278.8, 157.8], [1279.8, 158.9], [1280.5, 160.2], [1280.9, 161.8], [1281.1, 163.2], [1281, 164.9]] },
      // Pěšina se k nájezdu připojuje zboku ještě nad zemí a jde skoro podél něj: místo schodů krátká rampa bez zábradlí.
      { id: 1091989415, node: [1252, 199.5], path: [[1250.1, 201.9], [1248.4, 206.1]], ramp: true },
    ],
    slab: .6,
    parapet: '#b9b8b3',
    noPoles: true,
  },
  // Rampy magistrály u Těšnova: vyhlazený výškopis stáhl desky 0,9 m nad chodník (DMP: kolem 4 m).
  34185883: {
    start: { via: [[1095.8, -563.6], [1086.2, -564.2], [1081, -564.4], [1073.8, -563.7]], grade: .07 }, // 4690268
    // Na východě deska schválně sklesá k zemi (skutečnost 6,5 m): hned za ní křižuje tramvajová trať, která má
    // ve skutečnosti zářez, ale ve hře jede po terénu a zvednutou rampou by projížděla.
    end: { via: [], grade: 0 },
    slab: .6, parapet: '#b9b8b3', flatEnds: true, slopedCaps: true,
  },
  34185881: {
    start: { via: [], grade: 0 },
    end: { via: [[1095.1, -567.9], [1085.9, -565.7], [1081, -564.4], [1073.8, -563.7]], grade: .07 }, // 34185884
    slab: .6, parapet: '#b9b8b3', flatEnds: 'end', slopedCaps: true,
    // Špička mezi rampami v rozdvojení: parapety vnitřních hran tu nechávají škvíru, kterou se dalo spadnout.
    rails: [[1105.6, -566.4, 1105.6, -567.6]],
  },
  1059173643: {
    start: { via: [[1136.2, -619.9], [1138, -627]], grade: .095 }, // 4690269
    end: { via: [], grade: 0 },
    slab: .6, parapet: '#b9b8b3', flatEnds: 'start', slopedCaps: true,
  },
};

/** Silniční mosty ze seznamu: nájezdem vede sama ulice, ne samostatná opěra vedle ní. */
export const ROAD_DECK_IDS = [24610906, 24610908, 42612410, 42612415, 764380275, 764380276, 25925537, 12241788, 12241790, 13133975, 13133978, 15230402, 13133992, 15230388,
  // Jižní spojka nad Vídeňskou
  1240416819, 915414927, 915414925, 1240416821, 1162221035, 1162221036, 25923937, 25923942,
  // rampy magistrály u Těšnova
  34185883, 34185881, 1059173643];

/**
 * O kolik se u silničních mostů ze seznamu nakreslí vozovka výš než deska (jen obraz, ne kolize). Kde deska leží
 * v úrovni země, prosvítal by jinak přes ni chodník (0,12 m nad terénem) a značení ulice pod ní. `gap` = deska − terén.
 */
export const groundCover = (id: number, gap: number): number =>
  (ROAD_DECK_IDS.includes(id) || id === 36580954 || id === 31776958) ? Math.max(0, Math.min(.1, .2 - gap)) : 0;
/** Mosty se skutečnou výškou desky (testy je projdou všechny). */
export const HIGH_DECK_IDS = Object.keys(SITES).map(Number);
/** Železniční mosty ze seznamu (base.bridgeRails): nevede po nich silnice ani pěšina. */
/** 19 desek nad Otakarovou a západním podjezdem. */
const OTAKAROVA = [24964011, 158902190, 158902231, 158902235, 747409540, 750374843, 750374845, 757829037, 866996665, 869074834, 884935904, 896772265, 896772267, 503211663, 503211665, 1489728641, 1489728642, 1489728643, 1489728644];
const KRESOMYSLOVA = [158905787, 115925360, 25922387];
const VIDENSKA = [180416584, 38089413, 4844971];
export const RAIL_DECK_IDS = [25172641, 158905790, ...KRESOMYSLOVA, ...VIDENSKA, ...OTAKAROVA];
/** Zábradlí desky: o kolik musí být zem za hranou níž, aby tam stálo (`drop`), a nejkratší řada, která se ještě
 * kreslí (`minRun`, obojí v metrech). U Křesomyslovy a Vídeňské vede až tam, kde násep dosáhne výšky desky: pozvolný násep ho
 * jinak přerušil a za tím místem zůstávaly osamocené kusy. */
export const railDeckTrim = (id: number) => KRESOMYSLOVA.includes(id) || VIDENSKA.includes(id) ? { drop: .3, minRun: 12 } : { drop: 1, minRun: 0 };
/** Okolí železničních desek [x, z, dosah]: Nuselské schody, Otakarova a Křesomyslova. */
const RAIL_DECK_AREAS = [[1103, 2160, 40], [1480, 2362, 110], [905, 2455, 40]];
/** Nejvyšší výška vedení tramvaje, jehož body (stožáry, převěs) vedou pod železničními deskami: těsně pod spodkem desky. */
export function railDeckLid(points: [number, number][], deckAt: (x: number, z: number, id: number) => number | null): number {
  let lid = Infinity;
  // Jinde se mostovky nehledají.
  if (!points.some(([x, z]) => RAIL_DECK_AREAS.some(([ax, az, r]) => Math.abs(x - ax) < r && Math.abs(z - az) < r))) return lid;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const [ax, az] = points[i], [bx, bz] = points[j], n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2);
    for (let k = 0; k <= n; k++) for (const id of RAIL_DECK_IDS) {
      const deck = deckAt(ax + (bx - ax) * k / (n || 1), az + (bz - az) * k / (n || 1), id);
      if (deck !== null) lid = Math.min(lid, deck - highDeckSlab(id)! - .07);
    }
  }
  return lid;
}
export const highDeckParapet = (id: number): string | undefined => SITES[id]?.parapet ?? (id in LINES ? LINE_PARAPET : undefined);
/** Podíl dílu od bodu a k b, na kterém u ústí lávky parapet není. */
export function highDeckMouth(id: number, ax: number, az: number, bx: number, bz: number): number {
  const mouth = SITES[id]?.mouth;
  return mouth && Math.hypot(ax - mouth.at[0], az - mouth.at[1]) < .5 ? mouth.length / Math.hypot(bx - ax, bz - az) : 0;
}
export const highDeckMouthAt = (id: number): Site['mouth'] => SITES[id]?.mouth;
export const highDeckSlab = (id: number): number | undefined => SITES[id]?.slab ?? CRESTS[id]?.slab ?? LINES[id]?.slab ?? SLABS[id];

/**
 * Silniční mosty, kde stačí přerovnat profil uvnitř délky mostu: konce zůstávají, sousední silnice se nemění.
 * `from`–`to` je vrchol ve vzdálenosti od prvního bodu mostu, jeho výšku drží datový soubor.
 */
const CRESTS: Record<number, { from: number; to: number; slab: number }> = {
  // Povltavská nad Zenklovou; tenčí deska kvůli troleji pod ní
  134468539: { from: 52, to: 70, slab: .8 },
  // Jižní spojka nad Spořilovskou (pás s autobusy pod ním); výška je jen přiblížení podle DMP
  1240416828: { from: 32, to: 52, slab: .8 },
};

/**
 * Společný uzel mostů, který vyhlazený výškopis stáhl do zářezu: deska vede od vzdálených konců (beze změny)
 * přímo do výšky uzlu z datového souboru. Terén ani sousední silnice se nemění.
 */
const JOINT: { x: number; z: number; ids: number[] } = { x: 4082.4, z: 4106.1, ids: [1320073815, 892766996, 495684637] };
export const JOINT_IDS = JOINT.ids;

/**
 * Po zvednutí leží u Spořilovské oba směry Jižní spojky ve stejné výšce a jejich desky (osy 15,1 m od sebe)
 * se překrývají, takže by zábradlí uprostřed vypadlo. Svodidlo nese deska `id` uprostřed mezi vozovkami.
 */
export const SHARED_MEDIAN = { id: 1240416828, opposite: [1320073815, 892766996], offset: 7.55 };
/** Sjezd, který začíná uvnitř hlavní vozovky: jeho čáry se na ní nekreslí. `half` = polovina hlavní vozovky. */
export const MERGED_LINK = { id: 495684637, into: 892766996, half: 7 };

/** Části úseku čáry a–b (v m), které neleží na hlavní vozovce; hranice se dohledá půlením. */
export function offMain(a: number, b: number, onMain: (s: number) => boolean): [number, number][] {
  const count = Math.max(1, Math.ceil((b - a) / .5)), out: [number, number][] = [];
  const edge = (lo: number, hi: number): number => {
    const inside = onMain(lo);
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (onMain(mid) === inside) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  };
  let last = a, on = onMain(a), from = on ? null : a;
  for (let i = 1; i <= count; i++) {
    const s = a + (b - a) * i / count, now = onMain(s);
    if (now !== on) {
      const cut = edge(last, s);
      if (now) { out.push([from!, cut]); from = null; } else from = cut;
      on = now;
    }
    last = s;
  }
  if (from !== null) out.push([from, b]);
  return out;
}

/** Jen tenčí deska (bez změny výšky): železnice nad ulicí V Korytech a mosty se společným uzlem. */
const SLABS: Record<number, number> = {
  22822680: .8, 37854946: .8, 158876995: .8, 158876997: .8,
  1320073815: .8, 892766996: .8, 495684637: .8,
};
export const THIN_SLAB_IDS = Object.keys(SLABS).map(Number);

/** Zvedne konec mostu ve společném uzlu; mezi ním a druhým koncem je deska přímá. */
export function applyJoint(id: number, p: ArrayLike<number>, cum: ArrayLike<number>, heights: number[], waterLevelAsl: number): void {
  const level = (deckHeights.decks as Record<string, { asl: number }>)[id];
  if (!JOINT.ids.includes(id) || !level) return;
  const n = heights.length, atStart = Math.hypot(p[0] - JOINT.x, p[1] - JOINT.z) < 1;
  const far = heights[atStart ? n - 1 : 0], peak = level.asl - waterLevelAsl, length = cum[n - 1];
  for (let i = 0; i < n; i++) heights[i] = far + (peak - far) * (atStart ? length - cum[i] : cum[i]) / length;
}
export const CREST_IDS = Object.keys(CRESTS).map(Number);

/**
 * Dlouhé mosty, jejichž celý podélný profil je v datovém souboru (výška podle x, most vede od západu k východu).
 * Všechny pásy se prodlouží od `west` po `east`, kde deska dosedne na dnešní zem; pod prodloužením zůstává volno.
 */
interface Line { profile: 'dvorecky'; west: number; east: number; slab: number; widen: number; path?: boolean; eastZ?: number }
const LINES: Record<number, Line> = (() => {
  const dvorecky: Line = { profile: 'dvorecky', west: -830, east: -434, slab: .8, widen: 0 };
  // stezky rozšířené k tramvajovým pásům, jinak by mezi nimi šlo propadnout
  // Na východě vedou přesně po pozemních stezkách 1038337198 a 1038337199, které tam navazují.
  const path: Line = { ...dvorecky, widen: 1.3, path: true };
  // vozovka pro MHD a kola, dvě stezky a dvě tramvajové koleje nad Strakonickou a Vltavou
  return {
    1038337191: dvorecky, 1038337227: dvorecky, 1020502661: dvorecky,
    1038337224: { ...path, eastZ: 4134 }, 1038337225: { ...path, eastZ: 4149 },
  };
})();
export const LINE_IDS = Object.keys(LINES).map(Number);
/** Dlouhé mosty končí na zemi: kulaté zakončení desky by přesáhlo pod svah a udělalo ve vozovce jámu. */
export const highDeckClipped = (id: number): boolean => id in LINES;
export const highDeckFlatEnds = (id: number, end?: 'start' | 'end'): boolean => {
  const flat = SITES[id]?.flatEnds;
  return !!flat && (flat === true || end === undefined || flat === end);
};
/** Dlouhé desky ve spádu: přesahy dílů pokračují ve sklonu. */
export const highDeckSlopedCaps = (id: number): boolean => !!SITES[id]?.slopedCaps;
/** O kolik je pás na každé straně širší než v datech. */
export const highDeckWiden = (id: number): number => LINES[id]?.widen ?? SITES[id]?.widen ?? 0;
const LINE_PARAPET = '#b9b8b3';
/** Osa dlouhého mostu (z), od které se poznají vnější hrany. */
const LINE_AXIS = 4143;
/** Parapet dlouhého mostu má jen vnější hrana krajních stezek; vnitřní hrany pásů se kryjí se sousedy. */
export function lineParapet(id: number, z: number, outwardZ: number): boolean {
  return !!LINES[id]?.path && (z - LINE_AXIS) * outwardZ > 0;
}
/** Prosté kvádry společné všem pásům [x, z]: mimo cesty pod mostem, uprostřed řeky zůstává pole přes 70 m. */
export const LINE_PIERS: { x: number; z: number; along: number; across: number }[] =
  [-727, -655, -575, -500].map((x) => ({ x, z: 4142.4, along: 3, across: 14 }));

/** Osa s body po nejvýš 3 m, aby se měl oblouk profilu z čeho složit. */
export function crestAxis(id: number, p: number[]): number[] {
  const line = LINES[id];
  if (line) p = extended(p, line.west, line.east, line.eastZ);
  else if (!CRESTS[id]) return p;
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const count = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 3));
    for (let k = 1; k <= count; k++) out.push(p[i - 2] + (p[i] - p[i - 2]) * k / count, p[i - 1] + (p[i + 1] - p[i - 1]) * k / count);
  }
  return out;
}

/** Prodlouží osu na obou koncích rovnoběžně s osou x, ať začíná kterýmkoli koncem. */
function extended(p: number[], west: number, east: number, eastZ?: number): number[] {
  const n = p.length, forward = p[0] < p[n - 2];
  const ends = [[west, p[forward ? 1 : n - 1]], [east, eastZ ?? p[forward ? n - 1 : 1]]];
  const [first, last] = forward ? ends : ends.reverse();
  return [...first, ...p, ...last];
}

/** Délka, na které se profil srovná s výškou země na konci, aby tam nevznikl strmý práh (m). */
const LANDING = 36;

/** Výška podle profilu; oba konce dosednou na zem a rozdíl se rozloží na posledních `LANDING` metrů. */
export function applyLine(id: number, p: ArrayLike<number>, heights: number[], ground: ArrayLike<number>, waterLevelAsl: number): void {
  const line = LINES[id];
  if (!line) return;
  const { knots } = deckHeights.profiles[line.profile];
  const at = (x: number) => {
    const k = Math.max(1, knots.findIndex(([knot]) => knot >= x));
    const [ax, a] = knots[k - 1], [bx, b] = knots[k];
    return a + (b - a) * Math.max(0, Math.min(1, (x - ax) / (bx - ax))) - waterLevelAsl;
  };
  const ends = [0, heights.length - 1].map((i) => ({ x: p[2 * i], off: ground[i] + .02 - at(p[2 * i]) }));
  for (let i = 0; i < heights.length; i++) {
    const x = p[2 * i];
    heights[i] = at(x) + ends.reduce((sum, end) => sum + end.off * Math.max(0, 1 - Math.abs(x - end.x) / LANDING), 0);
  }
}

/**
 * Most Městského okruhu nad Plzeňskou, od Strahovského tunelu k Mrázovce: vyhlazený výškopis stáhl desky až o 6 m,
 * na koleje tramvaje. Skutečný most klesá téměř rovnoměrně, výška proto závisí jen na z (na západním konci sjezdu
 * 4890105 na x). Hodnota = body osy přidané před první a za poslední vrchol, aby deska dosedla na zem.
 * U ústí Mrázovky má dál přednost `ringDeckY`.
 */
const OKRUH = new Map<number, { before?: number[]; after?: number[] }>([
  [95598759, {}], [120699288, {}],
  [4890105, { after: [-1693, 1780, -1700, 1779] }], [95598767, {}], [1331094278, {}], [4700780, {}],
  // Kartouzská: za koncem mostu vede po náspu, který mřížka 10 m neudrží; deska tam klesá po navazujících cestách na plné opěře.
  [36580954, { after: [-1582, 1678, -1575, 1674, -1568.4, 1671.1, -1562, 1668, -1548.9, 1661.7, -1533, 1654, -1518, 1647, -1503, 1640] }],
]);
export const OKRUH_IDS = [...OKRUH.keys()];
/** Klín mezi parapetem okruhu a sjezdu na Kartouzskou, kterým by prosvítala obloha: konce obou parapetů [x, z, cesta]. */
export const OKRUH_PARAPET_JOINT: readonly (readonly [number, number, number])[] = [[-1620.63, 1724.97, 120699288], [-1621, 1724.33, 36580954]];
/** Sjezdy, které se od okruhu odchylují: od daného z dál určuje výšku x. */
const OKRUH_BENDS: Record<number, { table: 'west' | 'east'; bent(z: number): boolean }> = {
  4890105: { table: 'west', bent: (z) => z > 1756 }, 36580954: { table: 'east', bent: (z) => z <= 1720 },
};
/** Sjezd s náspem za koncem mostu a x, od kterého pod ním stojí opěra. */
const OKRUH_FILL = { way: 36580954, x: -1588 };

/** Leží díl desky začínající na x v násypové části sjezdu? */
export const okruhFilled = (id: number, x: number): boolean => id === OKRUH_FILL.way && x >= OKRUH_FILL.x - .5;

/**
 * Stožár troleje pod mostem okruhu: prochází-li deskou (patou pod spodním lícem, špičkou nad ním), končí u líce.
 * Volá se s konečnou polohou, tedy i po přisazení stožáru k lampě.
 */
export function okruhMastTop(deckAt: (id: number) => number | null | undefined, foot: number, top: number): number {
  for (const id of OKRUH_IDS) {
    const deck = deckAt(id);
    if (typeof deck !== 'number') continue;
    const soffit = deck - (ringDeckSlab(id) ?? highDeckSlab(id) ?? 1.4);
    if (foot < soffit && top > soffit) top = soffit;
  }
  return top;
}

/** Díly opěry pod násypovou částí sjezdu (kreslí je Bridges spolu s opěrami ostatních nájezdů). */
export function okruhFill(id: number, p: ArrayLike<number>, heights: ArrayLike<number>): AbutmentPiece[] {
  const out: AbutmentPiece[] = [];
  if (id !== OKRUH_FILL.way) return out;
  for (let i = 0; 2 * i + 3 < p.length; i++) if (okruhFilled(id, Math.min(p[2 * i], p[2 * i + 2]))) {
    out.push({ ax: p[2 * i], az: p[2 * i + 1], bx: p[2 * i + 2], bz: p[2 * i + 3], ha: heights[i], hb: heights[i + 1] });
  }
  return out;
}

/** Osa s přidanými konci a body po nejvýš 6 m, u jiných cest undefined. */
export function okruhAxis(id: number, p: ArrayLike<number>): number[] | undefined {
  const site = OKRUH.get(id);
  if (!site) return;
  const q = [...site.before ?? [], ...Array.from(p), ...site.after ?? []], out = [q[0], q[1]];
  for (let i = 2; i < q.length; i += 2) {
    const length = Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
    // Krajní úsek musí být delší než půlka šířky desky, jinak zaoblený konec předchozího úseku přečnívá
    // za konec cesty a u navazující desky udělá schod.
    const count = Math.max(1, i === 2 || i === q.length - 2 ? Math.floor(length / 10) : Math.ceil(length / 6));
    for (let k = 1; k <= count; k++) out.push(q[i - 2] + (q[i] - q[i - 2]) * k / count, q[i - 1] + (q[i + 1] - q[i - 1]) * k / count);
  }
  return out;
}

/** Výška horního líce desky nad hladinou hry v bodě osy, u jiných cest undefined. */
export function okruhHeight(id: number, x: number, z: number, waterLevelAsl: number): number | undefined {
  if (!OKRUH.has(id)) return;
  const bend = OKRUH_BENDS[id], bent = !!bend?.bent(z);
  const table = deckHeights.profiles.okruh[bent ? bend.table : 'knots'], v = bent ? x : z;
  let k = table.findIndex(([at]) => at >= v);
  if (k < 0) k = table.length - 1;
  const [a, ya] = table[Math.max(0, k - 1)], [b, yb] = table[k];
  return ya + (yb - ya) * (b > a ? Math.max(0, Math.min(1, (v - a) / (b - a))) : 0) - waterLevelAsl;
}

/** Zvedne prostřední část mostu k vrcholu. Na koncích drží dosavadní výšku; sklon jen tehdy, když stoupá k vrcholu. */
export function applyCrest(id: number, cum: ArrayLike<number>, heights: number[], waterLevelAsl: number): void {
  const site = CRESTS[id], level = (deckHeights.decks as Record<string, { asl: number }>)[id];
  if (!site || !level) return;
  const n = heights.length, length = cum[n - 1], peak = level.asl - waterLevelAsl;
  const h0 = heights[0], h1 = heights[n - 1];
  // Sklon na konci jen ve směru stoupání k vrcholu: opačný by udělal před koncem mostu prohlubeň.
  const m0 = Math.max(0, (heights[1] - h0) / cum[1]), m1 = Math.min(0, (h1 - heights[n - 2]) / (length - cum[n - 2]));
  /** Kubický Hermitův oblouk z výšky a sklonu na jednom konci do výšky a sklonu na druhém. */
  const curve = (s: number, run: number, a: number, b: number, sa: number, sb: number) => {
    const t = s / run, t2 = t * t, t3 = t2 * t;
    return a * (2 * t3 - 3 * t2 + 1) + sa * run * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + sb * run * (t3 - t2);
  };
  for (let i = 0; i < n; i++) {
    const s = cum[i];
    heights[i] = s <= site.from ? curve(s, site.from, h0, peak, m0, 0)
      : s < site.to ? peak : curve(s - site.to, length - site.to, peak, h1, 0, m1);
  }
}

export interface AbutmentPiece { ax: number; az: number; bx: number; bz: number; ha: number; hb: number; open?: boolean }
export interface HighDeck {
  /** Osa desky i s nájezdy. */
  p: number[];
  /** Výška desky v bodě osy. */
  heightAt(x: number, z: number): number;
  /** Díly nájezdů po nejvýš 2 m, směrem od mostu; pod nimi stojí opěry. */
  approaches: AbutmentPiece[][];
  hw: number;
  noPoles?: boolean;
  stairs: HighStair[];
  rails?: { ax: number; az: number; bx: number; bz: number; ha: number; hb: number }[];
}
export interface HighStair {
  id: number; ax: number; az: number; bx: number; bz: number; ha: number; hb: number;
  /** O kolik před první stupeň sahá zábradlí na straně záporného a kladného odsazení, aby dosáhlo k parapetu. */
  back: [number, number];
  /** Rampa pěšiny: bez zábradlí, parapet se otevře všude, kudy prochází. */
  ramp?: boolean;
}

const STAIR_RISE = .17, STAIR_TREAD = .3;
export const HIGH_DECK_STAIR_HW = 1.1;

export function highDeck(id: number, axis: ArrayLike<number>, hw: number,
  terrain: { heightAt(x: number, z: number): number; waterLevelAsl: number }): HighDeck | null {
  const site = SITES[id], level = (deckHeights.decks as Record<string, { asl: number; aslEnd?: number; profile?: number[][] }>)[id];
  if (!site || !level) return null;
  const deck = level.asl - terrain.waterLevelAsl, far = (level.aslEnd ?? level.asl) - terrain.waterLevelAsl;
  const pieces: AbutmentPiece[] = [];
  const interpolate = (knots: number[][], s: number) => {
    // Za posledním bodem platí poslední úsek (findIndex tam vrací −1).
    const next = knots.findIndex(([at]) => at >= s), k = next < 0 ? knots.length - 1 : Math.max(1, next);
    const [a, ya] = knots[k - 1], [b, yb] = knots[k];
    return ya + (yb - ya) * Math.max(0, Math.min(1, (s - a) / (b - a))) - terrain.waterLevelAsl;
  };
  /** Vypuklá deska: výšky podél osy z datového souboru, dvojice [m od prvního bodu, m n. m.]. */
  const profiled = (s: number): number | undefined => level.profile && interpolate(level.profile, s);
  /** Body nájezdu od konce mostu až po místo, kde se s deskou potká terén. */
  const walk = (x: number, z: number, deck: number, { via, grade, through, later, profile }: Approach) => {
    const points: { x: number; z: number; h: number }[] = [];
    let ax = x, az = z, s = 0;
    const level = (d: number) => profile ? interpolate(profile, d) : later ? deck - grade * Math.min(d, later.after) - later.grade * Math.max(0, d - later.after) : deck - grade * d;
    for (const [bx, bz] of via) {
      const length = Math.hypot(bx - ax, bz - az);
      // průběžný nájezd: body po dvou metrech po celé čáře, i přes prohlubeň
      if (through || profile) {
        const count = Math.ceil(length / 2);
        for (let k = 1; k <= count; k++) {
          const t = k / count, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
          points.push({ x: px, z: pz, h: level(s + t * length) });
        }
      } else for (let d = .25; d < length + .25; d += .25) {
        const t = Math.min(1, d / length), px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        const ground = terrain.heightAt(px, pz);
        if (ground >= level(s + t * length)) {
          points.push({ x: px, z: pz, h: ground + .02 });
          return points;
        }
      }
      s += length; ax = bx; az = bz;
      if (!through && !profile) points.push({ x: bx, z: bz, h: level(s) });
    }
    return points;
  };
  const n = axis.length / 2;
  const along = [0];
  for (let i = 1; i < n; i++) along.push(along[i - 1] + Math.hypot(axis[2 * i] - axis[2 * i - 2], axis[2 * i + 1] - axis[2 * i - 1]));
  const first = { x: axis[0], z: axis[1], h: deck }, last = { x: axis[2 * n - 2], z: axis[2 * n - 1], h: far };
  const before = walk(first.x, first.z, deck, site.start), after = walk(last.x, last.z, far, site.end);
  // `knots`: osa desky dostane bod v každém zlomu profilu, jinak by zaoblení mezi vrcholy OSM zmizelo.
  const stations = along.slice(1, -1);
  if (site.knots) for (const [at] of level.profile ?? []) if (at > 0 && at < along[n - 1] && stations.every((v) => Math.abs(v - at) > .5)) stations.push(at);
  const inner = stations.sort((a, b) => a - b).map((at) => {
    const i = Math.max(1, along.findIndex((v) => v >= at)), t = (at - along[i - 1]) / (along[i] - along[i - 1]);
    return { x: axis[2 * i - 2] + (axis[2 * i] - axis[2 * i - 2]) * t, z: axis[2 * i - 1] + (axis[2 * i + 1] - axis[2 * i - 1]) * t,
      h: profiled(at) ?? deck + (far - deck) * at / along[n - 1] };
  });
  const line = [...before.slice().reverse(), first, ...inner, last, ...after];
  const approaches = [[first, ...before], [last, ...after]].map((chain, end) => chain.slice(1).flatMap((b, i) => {
    const open = (end ? site.end : site.start).open;
    const a = chain[i], count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
    const at = (k: number) => ({ x: a.x + (b.x - a.x) * k / count, z: a.z + (b.z - a.z) * k / count, h: a.h + (b.h - a.h) * k / count });
    return Array.from({ length: count }, (_, k) => {
      const from = at(k), to = at(k + 1);
      const piece = { ax: from.x, az: from.z, bx: to.x, bz: to.z, ha: from.h, hb: to.h, open };
      pieces.push(piece);
      return piece;
    });
  }));
  /** Výška desky nad nejbližším místem osy. */
  const heightAt = (x: number, z: number) => {
    let best = deck, distance = Infinity;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (d < distance) { distance = d; best = a.h + (b.h - a.h) * t; }
    }
    return best;
  };
  const stairs = (site.stairs ?? []).flatMap(({ id: way, node: [nx, nz], path, ramp }): HighStair[] => {
    if (ramp) {
      // Od uzlu k hraně desky rampa drží její výšku, na posledním dílu klesne na zem.
      const points = [[nx, nz], ...path], last = points.length - 1;
      const level = points.map(([x, z], i) => i < last ? heightAt(x, z) : terrain.heightAt(x, z) + .05);
      return path.map((_, i) => ({ id: way, ax: points[i][0], az: points[i][1], bx: points[i + 1][0], bz: points[i + 1][1],
        ha: level[i], hb: level[i + 1], back: [0, 0], ramp }));
    }
    const [tx, tz] = path[0];
    const length = Math.hypot(tx - nx, tz - nz), ux = (tx - nx) / length, uz = (tz - nz) / length;
    // Schody začínají na hraně desky, ne na její ose: úhel k ose bereme z nejbližšího dílu nájezdu.
    let mx = 0, mz = 0, distance = Infinity;
    for (const p of pieces) {
      const d = Math.hypot((p.ax + p.bx) / 2 - nx, (p.az + p.bz) / 2 - nz);
      if (d < distance) {
        distance = d;
        const l = Math.hypot(p.bx - p.ax, p.bz - p.az);
        mx = (p.bz - p.az) / l; mz = (p.ax - p.bx) / l;
      }
    }
    if (mx * ux + mz * uz < 0) { mx = -mx; mz = -mz; }
    // Normála nájezdu míří ke schodům, její průmět směru schodů je sinus úhlu k ose.
    const sine = mx * ux + mz * uz, from = hw / sine, ax = nx + ux * from, az = nz + uz * from, ha = heightAt(nx, nz);
    // Parapet vede 25 cm od hrany desky; roh šikmého schodiště leží od osy dál než jeho střed.
    const back = [-1, 1].map((side) => {
      const corner = from * sine + side * HIGH_DECK_STAIR_HW * (uz * mx - ux * mz);
      return Math.max(0, (corner - (hw - .25)) / sine);
    }) as [number, number];
    const points = [[ax, az], ...path.filter(([x, z]) => (x - nx) * ux + (z - nz) * uz > from + .3 || path.length === 1)];
    if (points.length === 1) points.push([...path[path.length - 1]]);
    if (path.length === 1) {
      // Rovné rameno pokračuje, dokud se nepotká se zemí.
      let run = STAIR_TREAD;
      while (run < 15 && ha - run * STAIR_RISE / STAIR_TREAD > terrain.heightAt(ax + ux * run, az + uz * run)) run += .1;
      points[1] = [ax + ux * run, az + uz * run];
    }
    const lengths = points.slice(1).map(([x, z], i) => Math.hypot(x - points[i][0], z - points[i][1]));
    const total = lengths.reduce((sum, l) => sum + l, 0);
    const [ex, ez] = points[points.length - 1], low = terrain.heightAt(ex, ez) + .05;
    let done = 0;
    return lengths.map((l, i) => {
      const [px, pz] = points[i], [qx, qz] = points[i + 1];
      const top = ha + (low - ha) * done / total;
      done += l;
      return { id: way, ax: px, az: pz, bx: qx, bz: qz, ha: top, hb: ha + (low - ha) * done / total, back: i ? [0, 0] : back };
    });
  });
  const rails = (site.rails ?? []).map(([ax, az, bx, bz]) => {
    const level = (x: number, z: number) => stairs.find((s) => Math.hypot(s.bx - x, s.bz - z) < 1.5)?.hb ?? heightAt(x, z);
    return { ax, az, bx, bz, ha: level(ax, az), hb: level(bx, bz) };
  });
  return { p: line.flatMap((q) => [q.x, q.z]), hw, heightAt, approaches, stairs, rails, noPoles: site.noPoles };
}
