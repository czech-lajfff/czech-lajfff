// Pohledy, v nichž střechy IPR smějí přidat nejvýš 2 000 trojúhelníků: [x, y, z, cíl, trojúhelníky bez IPR, draw cally].
// Trojúhelníky bez IPR platí pro 15 ručně ověřených kót (ipr-published-parts-test-support.mjs), mez i pro všechny kóty
// (ipr-all-heights-test-support.mjs).
import { sampleHeight } from '../../src/world/heightfield';

export const stripViewTiles = [
  '-5,0', '-4,0', '-3,1', '-2,-1', '1,-2', '-2,1', '-2,0', '0,1', '0,2',
  '1,0', '1,-1', '1,1', '-3,0', '-4,-1', '-3,-1', '0,0', '-1,-1', '-1,0',
];

export function stripViews(key, terrain) {
  // U hranice v Nerudově protínají frustum jen dvě ze čtyř koulí kvadrantů.
  // Kryjící se stěny (#1408) ve všech pohledech níže: nižší dům ztratí část stěny za vyšším sousedem a kolem ní zůstanou až tři
  // obdélníky místo jednoho. Přidají 2 až 24 trojúhelníků podle počtu řezů v záběru, shodně s vrstvami IPR i bez nich. Jen na Kampě
  // ubývá (−6): dům 34686458 leží celý v sousedovi a nemá stěny.
  // Domy u vody (floodWalls.ts, #1408): do 0,8 m nad hladinou je místo oken, výloh a dveří kamenný sokl až pod hladinu, stěna se proto
  // rozdělí po pásech. Přidá 4 až 1 870 trojúhelníků, nejvíc na Kampě a u Čertovky, shodně s vrstvami IPR i bez nich; volání nepřibudou.
  // Arkýře (orielParts.ts, #1408): díl domu je místo hranolu arkýř s okny, krakorcem, římsami a stříškou, shodně s vrstvami IPR i bez nich:
  // Nerudova 512586819 (+86), Klárov 481427428 (+64), Rytířská 479303847 U Zlatého rohu s cibulí (+295) a 479293882 (+56), Josefov 497894034 (+65).
  // Pilířky u podloubí a pod arkýřem končí pod prvním patrem: 479303837 a 479303855 mají po −12, na Kampě (+6) a u Klárova (+8)
  // je vršek pilířků nově pod kamerou, a proto se kreslí.
  // Podloubí (#1345): šikmé konce chodby na nárožích a zalomené boční stěny, shodně s vrstvami IPR i bez nich:
  // Nerudova +13 (z toho +1 lom stěny 31543533), dlaždice -1,0 podle pohledu +6 až +26 (domy 27859034 a 27859035).
  // Příčný průchod podloubí (passageRoad): dům bez vlastního podloubí, který cesta kříží napříč, dostane otvor, ostění,
  // stěny chodby, strop a svítidla. Volání nepřibudou. Přírůstek je shodný s vrstvami IPR i bez nich, kromě pohledů,
  // kde část dlaždice vypadne ze záběru:
  // Truhlářská 1/−1 +34 (31026727, cesta 1409213176),
  // Havelská 0/0 +67 (30279422 a 30279423, cesta 68129113),
  // Tržiště −3/0 +270 (60025, 60027, 85562, 85563, 5651350, 29169293, 512579220; cesty 136122211, 285659775, 500916077),
  // Nerudova u Malostranského náměstí −3/−1 +289 (73235, 74161, 74162, 29112562, 29112565, 30927934; cesty 136122212, 136122213, 285659782, 1363573910, 484954258),
  // Rytířská −1/0 podle pohledu +129 až +462 (68676, 2850982, 27859041, 27859042, 173673015, 173673072, 173673117, 173673137, 173673146, 173673149).
  // Podloubí ve svahu kreslí čelo po polích i tam, kde pata zůstává na base: pilíř na hranici polí je ze dvou kusů.
  // Havelská 0/0 +30, Rytířská −1/0 v pohledu níže +222, Nerudova −3/−1 +110. Součet po domech sedí na celou dlaždici.
  // Zadní stěna a strop se lámou až mezi otvory, vynechaná okna a parapety: Rytířská +132, Nerudova +54.
  // Šikmé spoje kleneb místo obdélníků do půlky chodby. Rytířská 173673103 −6 ve všech pohledech
  // kromě x = −246 (mimo záběr). Nerudova −10 celkem za 85570 (−2), 8655596 (−6) a 31543533 (−2).
  return key === '-5,0' ? [
    [-2166, sampleHeight(terrain, -2166, 175) + 1.65, 175, [-2174, 108, 164], 2231, 2],
  ] : key === '-4,0' ? [
    // Průraz Hladové zdi 1132256447 pro lanovku (wallGaps.ts, #1344), shodně s vrstvami IPR i bez nich: stínky cimbuří v otvoru −20
    // ve všech pohledech, tělo zdi −13 v prvním a třetím. Obě části zdi zůstávají v jihozápadní čtvrtině, ze záběru žádná nevypadla.
    // Podezdívku Petřínské rozhledny 27337091 kreslí petrinTower.ts (−116 v prvním a třetím pohledu, shodně s vrstvami IPR i bez nich, #1413).
    // Sv. Vavřinec 124 → 1488, Kalvárie 58 → 196. V prvním a třetím pohledu se začátek pásu posunul
    // z 51 na 29 trojúhelníků, celkem +1364 + 138 + 22 = +1524. Ostatní čtyři pohledy beze změny.
    // Členění severního průčelí, nika a vstup pod západní věží: 1488 → 1768 (+280).
    [-1624, 89.9, 410, [-1626.74, 90.2, 410], 10553, 3],
    [-1629, 89.9, 410, [-1626.74, 90.2, 410], 3669, 2],
    [-1622, sampleHeight(terrain, -1622, 432) + 1.65, 432, [-1633, 90, 419], 11868],
    [-1653, sampleHeight(terrain, -1653, 415) + 1.65, 415, [-1634, 91, 416], 3669, 2],
    [-1618, 118, 424, [-1633, 89, 408], 4831],
    [-1628, 139, 503, [-1633, 90, 413], 6258],
  ] : key === '-3,1' ? [
    // Svatý Jan Křtitel Na prádle 516195804 bez korunní římsy obytného domu (−16, #1345).
    // Dolní stanici lanovky 1132281855 kreslí funicularHalls.ts (−8, shora −10, #1344).
    // Kreslí i předsíň s východem: 323237901 (−18, shora −20) a 390797488 (−12, shora −16), v severozápadní čtvrtině, #1344.
    [-1209, sampleHeight(terrain, -1209, 710) + 1.65, 710, [-1177, 24, 689], 10801, 3],
    [-1141, sampleHeight(terrain, -1141, 712) + 1.65, 712, [-1174, 23, 689], 9543],
    [-1142, 39, 698, [-1162, 26, 688], 11154],
    [-1196, 48, 655, [-1174, 24, 689], 10978],
  ] : key === '-2,-1' ? [
    // Všude kromě třetího pohledu bez hausbótu 1359911256 (−381), který kreslí MooredShips jako loď (#1585).
    // Strakova akademie v -2,-1: jen západní báň 754257849. 13 pásů × 16 stran × 2 + 14 za vrchlík + 2 × 18 za zakončení − 12 za původní stěny a jehlan = +454.
    // Průčelí téhož pavilonu +426: čtyři tělesa 40, oblouk 40, lem 20, pilíře a zábradlí 88, okna 2 × 14 a 5 × 42.
    // Mýtnice u Železné lávky má ve třech pohledech jen 70 trojúhelníků těla (30 + 18 + 22), po ořezu tedy −22, −24 a −24 oproti původním domům.
    [-784, sampleHeight(terrain, -784, -423) + 1.65, -423, [-755, 21, -406], 2760],
    // Stejná západní báň a průčelí 754257849 (+454 a +426), viz rozpis výše.
    [-788, 34, -425, [-752, 25, -404], 4252],
    // Pohled shora zahrnuje stejnou báň a průčelí 754257849 (+454 a +426).
    [-725, 67, -434, [-755, 21, -408], 7118, 3],
    [-530, 34, 14, [-503, 14, -4], 229, 1],
  ] : key === '1,-2' ? [
    [846, sampleHeight(terrain, 846, -554) + 1.65, -554, [840, 19, -524], 1586, 2],
    [806, 32, -540, [842, 21, -524], 1805, 1],
    [876, 31, -508, [839, 22, -522], 3394, 3],
    [852, 44, -474, [840, 20, -525], 3613],
  ] : key === '-2,1' ? [
    [-940, sampleHeight(terrain, -940, 648) + 1.65, 648, [-972, 25, 641], 566, 1],
    [-943, 79, 685, [-983, 27, 644], 604, 1],
    // Bez domků mostu Legií u divadla 1295684794–1295684797, které kreslí model mostu (−10, −8, −10, −8, #1125).
    // Palác Lažanských 303388 bez IPR: 141 → 1437 trojúhelníků, ostatní domy beze změny.
    [-1019, 48, 605, [-991, 30, 627], 4559],
    [-971, 37, 628, [-971.5, 33, 640.8], 2372, 3],
    [-970, 37, 655, [-971.5, 33, 640.8], 604, 1],
    [-963.4, 29.3, 625.9, [-963.91, 29.54, 627.38], 1762, 2],
    [-962.6, 29.3, 653.2, [-962.85, 29.57, 654.8], 1762, 2],
    // Ze severovýchodu má palác 303388 v záběru i další detaily: 141 → 1499, ostatní domy beze změny.
    [-487, 38, 512, [-511, 22, 523], 4773], // tytéž domky mostu Legií (−36)
  ] : key === '-2,0' ? [
    [-893, 7.5, 107, [-929, 16, 131], 5480, 2],
    // Dům 30619190 po přesunu výlohy z hrany 3 na hranu 2 přidá osm trojúhelníků ve druhém kvadrantu.
    // Muzeum Bedřicha Smetany 511476569: novorenesanční průčelí a štíty místo 18 trojúhelníků OSM.
    // V pohledech, kde kvadrant muzea zůstává, +1 590; volání se nemění. Bez výzdoby platí původní počty.
    [-970, 8, 151, [-940, 16, 131], 9076, 3], // Smetanovo muzeum +1 590
    [-899, 56, 167, [-938, 15, 134], 5190, 1],
    [-530, 34, 14, [-503, 14, -4], 3817, 1], // Smetanovo muzeum +1 590
  ] : key === '0,1' ? [
    [158, sampleHeight(terrain, 158, 737.5) + 1.65, 737.5, [160, 30, 722], 8039, 3],
  ] : key === '0,2' ? [
    // Loď sv. Štěpána 462612406 nemá korunní římsu obytného domu (−22), špička věže 462612407 svislé stěny (−16, #1345).
    // Novoměstská radnice (#1412): model nahradil 30986186 (−8), 456579938 (−39), 482529252 (−48), 482529253 (−32), 482529254 (−42).
    // Kóty a pět řad pod mansardou v Krakovské 31542988 přidaly 30 trojúhelníků.
    [220, sampleHeight(terrain, 220, 1139) + 1.65, 1139, [220, 43, 1116], 12030, 2],
  ] : key === '1,0' ? [
    [684, sampleHeight(terrain, 684, 184) + 1.65, 184, [684, 28, 168], 9607, 3],
    // Skleněné kopule haly 839316634–839316637 jsou oblé, 66 bodů obrysu po osmi trojúhelnících navíc (+528 ve třech pohledech, #1412).
    // Přesun výlohy z hrany 1 na hranu 2 u 559083029 přidá dva trojúhelníky ve čtvrtém kvadrantu.
    [661, 38, 158, [686, 31, 159], 14620],
    [707, 38, 158, [682, 31, 159], 11553, 3],
    [686, 43, 125, [688, 30, 144], 16457],
    [679, 30, 170, [681, 29, 168.4], 9485, 2],
    [486, 94, 139, [613, 24, 153], 14797],
  ] : key === '1,-1' ? [
    // Totéž svatý Kliment 531165814 (−24).
    // Oblouková okna, římsy a parter kasáren 386450646 přidaly 1 584 trojúhelníků, průčelí a štít sv. Josefa 651982787 dalších 40.
    [545, sampleHeight(terrain, 545, -264) + 1.65, -264, [562, 15, -273], 15393], // příčný průchod 31026727 (+34)
  ] : key === '1,1' ? [
    // Státní opera (#1412): model nahradil 489758872 a jeho deset částí se společnými stěnami (−83).
    [812, sampleHeight(terrain, 812, 554) + 1.65, 554, [789, 37, 573], 7694],
  ] : key === '-3,0' ? [
    // Saský dům 518346584: souvislý líc za římsou portálu dělí jednu stěnu do pěti polí (+8 ve všech čtyřech pohledech).
    [-1453.6, sampleHeight(terrain, -1453.6, -7.7) + 1.65, -7.7, [-1439.2, 22, 7.5], 14022], // příčné průchody sedmi domů (+270); Saský portál 518346574 z dálky 16 → 42 (+26 ve třech pohledech, +30 v oříznutém pásu z výšky očí u x = −1244)
    [-1309, sampleHeight(terrain, -1309, 33) + 1.65, 33, [-1293, 24, 56], 14828],
    [-1244, sampleHeight(terrain, -1244, 88) + 1.65, 88, [-1264, 21, 86], 11569, 3],
    [-1244, 72, 109, [-1291, 25, 58], 12617, 2],
  ] : key === '-4,-1' ? [
    // S hmotami Hradu a katedrály (castlePlan.ts, cathedralPlan.ts) místo obrysu OSM (#1411).
    // Opěráky katedrály nahradil model vitusButtress (#1411), ve všech pěti pohledech o 312 trojúhelníků OSM méně.
    // Schwarzenberský palác (#1412): model nahradil palác 15317893 (−237) a vstupní budovu 1132256524 (−48). OSM palác měl
    // víc trojúhelníků než jeho střecha IPR, takže bez něj rozdíl třetího pohledu stoupl (1989 → 2168). Vynecháním zakrytých
    // společných stěn klesl na 1904 (kreslí se 10043 trojúhelníků místo 10602).
    // Matyášova brána (#1411): průjezd s obloukem, pilastry, kladí a nástavec (381 trojúhelníků) místo hranolu 479512076; v prvních
    // čtyřech pohledech padne do vykreslených úseků celá, o 347 víc než s hranolem.
    // II. nádvoří (#1411): kaple sv. Kříže s oblým závěrem, výklenky, římsou a schody má v týchž pohledech o 414 trojúhelníků víc,
    // výklenky dalších 112. Věnec kaplí katedrály z cathedralPlan.ts místo zdí OSM −2.
    // Vnitřky průjezdů Hradu (#1411): devět chodeb (2 936 trojúhelníků) a skutečné otvory v průčelích Nového paláce i v Matyášově
    // bráně, dohromady o 3 104 až 3 392 víc, v posledním pohledu jen otvory (+288).
    // Vchody a brána Hradu (#1411): Matyášova brána 26426943 má společnou prostoru a dva postranní vchody, +170 v prvních
    // čtyřech pohledech (otvory a rohy vchodů +96, prostora +74).
    // Arcibiskupský palác 295830: průčelí včetně 29 tabulí přidá v prvních čtyřech pohledech 1 656 trojúhelníků.
    // Západní průchod 170330460: dvě otevřené stěny, ostění, boky, strop a svítidlo (+28).
    // Toskánský palác 140575: oba portály, okna a nástavce ve stejných čtyřech pohledech přidají dalších 1 750. Vršky, vikýře a sochy přidají dalších 345 bez IPR, s IPR 341.
    // Martinický palác 295829 v prvních třech pohledech přidává 1 665 trojúhelníků průčelí.
    [-1643.15, 41.1672466442, -103.85, [-1646.2, 50.1, -119.6], 18009],
    [-1643.15, sampleHeight(terrain, -1643.15, -103.85) + 1.65, -103.85, [-1646.2, 50.1, -119.6], 18009],
    [-1636.8, sampleHeight(terrain, -1636.8, -93) + 1.65, -93, [-1644, 48, -129], 18574],
    [-1624, 79, -93, [-1636, 48, -132], 16467],
    [-1520, 60, -104, [-1459, 42, -145], 6209, 2],
  ] : key === '0,0' ? [
    // Palác Koruna 31776858 má vlastní model, 106 → 902 trojúhelníků (+796, #1412). Z obou míst je zakrytý, test ale počítá celý kvadrant.
    [8, sampleHeight(terrain, 8, 271) + 1.65, 271, [17, 18, 279], 10090], // příčné průchody 30279422 a 30279423 (+67)
    // Bez bloků OSM, které nahradily modely na Staroměstském náměstí (Mariánský sloup, U Kamenného zvonu, radnice).
    // Podloubí v dlaždici (+18 a dům 927500646 +108, #1345), palác Pachtů 12549432 je průchod za plným průčelím (−166, #1595),
    // Prašná brána nahradila i zbylý díl 225234255 (−16, #1412).
    // Trčkovský dům 30825030 přidává 947 trojúhelníků (767 a k tomu 18 vystupujících parapetů +144 a devět výplní pod prvním patrem +36). Týnská škola leží v sousední dlaždici (0,−1), zde bez přírůstku.
    // Štupartská 173673083 po zaměření okapu a hřebene a s pěti řadami oken (−28).
    [-52, sampleHeight(terrain, -52, 400) + 1.65, 400, [-39, 22, 376], 14840], // tytéž průchody v druhém pohledu (+67); čelo podloubí po polích: 30825030 +24, 927500646 +6; zadní stěna mezi otvory +20 (okap 4460726 +27)
  ] : key === '-1,0' ? [
    // Totéž pro radnici v této dlaždici.
    // Portikus Richtrova domu (richterPortico.ts) místo dvou pilířků 479303837 a 479303855: dálková podoba přidá 166 až 170 trojúhelníků.
    // Kde je mimo záběr, ubudou jen stříšky pilířků (−4).
    // Podloubí 18 domů dlaždice (+472, #1345): boky krajních pilířů, dostavby chodeb a pět nových kusů U Zlaté váhy a Na Kamenci.
    // Jižní kvadrant +280, severní +192; pohledy, které ze severního kreslí jen část, mají +339 a +304.
    // Clam-Gallasův palác 2318358 (#1412): 37 okenních tabulí v síti budov, aby v noci svítily bez dalšího draw callu.
    // Každá tabule má dva trojúhelníky; leží 15 cm před lícem, mimo obrys OSM, bez zdvojení. Kde kvadrant paláce zůstává, +74.
    // Korunní římsa obecného domu pod uličním křídlem se nekreslí, aby neprorůstala modelem: v pohledu [-246, 7] −88, tabule tam nejsou.
    [-52, sampleHeight(terrain, -52, 400) + 1.65, 400, [-39, 22, 376], 16995, 2], // torzo křídla 462411198 patří k modelu radnice (−34, #1412); příčné průchody (+462); Clam-Gallas +74; čelo podloubí po polích +222 (27859034 +40, 2850988 +28, 173673103 +28, další domy s podloubím +126); zadní stěna mezi otvory +132; parapet zkráceného okna +2; vodorovný řez a parapet +40; pás zdiva pod parapetem 173673103 +2 (okap Na Kamenci 27859067 +45), doplňky zadních stěn podloubí u šikmých boků (+24)
    [-246, sampleHeight(terrain, -246, 7) + 1.65, 7, [-235, 24, -6], 9412, 1], // bez torza radnice (−34), svatý Michael archanděl 879826824 bez korunní římsy domu (−20), 12 domů s podloubím (+192); příčné průchody v záběru (+129); Clam-Gallas bez římsy OSM (−88); čelo podloubí po polích +120; zadní stěna mezi otvory +52 (okap Na Kamenci 27859067 +45), doplňky zadních stěn podloubí u šikmých boků (+18)
    // Nejsvětější Salvátor (Křižovnické náměstí) nahradil v dálce i své bloky OSM.
    // Colloredo-Mansfeldský palác 71503 a díl nad průjezdem 30619201: +1006 v tomto pohledu po sjednocení uličního líce a výšek a opravě portálu (+199), shodně s IPR i bez něj.
    [4, 24, 369, [-40, 25, 374], 22637], // a od #1412 i odsunuté díly 334314630 a 334314631 (−36); řezy sedmi domů: 27859095, 507302594, 518397697, 627194210, 640251433, 640251456 a 640253205 (+10, #1408); příčné průchody (+462); Clam-Gallas +74; čelo podloubí po polích +145; zadní stěna mezi otvory +92; parapet zkráceného okna +2; vodorovný řez a parapet +40; pás zdiva pod parapetem 173673103 +2 (okap Na Kamenci 27859067 -6), doplňky zadních stěn podloubí u šikmých boků (+16)
    [-12, 62, 385, [-31, 21, 363], 19876], // bez torza radnice (−49); příčné průchody (+462); Clam-Gallas +74; čelo podloubí po polích +222; zadní stěna mezi otvory +132; parapet zkráceného okna +2; vodorovný řez a parapet +40; pás zdiva pod parapetem 173673103 +2 (okap Na Kamenci 27859067 +39), doplňky zadních stěn podloubí u šikmých boků (+24)
    [-51, 36, 377, [-41, 27, 375.8], 9262, 1], // příčné průchody (+333); čelo podloubí po polích +102; zadní stěna mezi otvory +80; parapet zkráceného okna +2; vodorovný řez a parapet +40; pás zdiva pod parapetem 173673103 +2, doplňky zadních stěn podloubí u šikmých boků (+6)
    [-32, 36, 375, [-41, 27, 375.8], 14034], // bez torza radnice (−15); příčné průchody (+333); Clam-Gallas +74; čelo podloubí po polích +118; zadní stěna mezi otvory +81; parapet zkráceného okna +2; vodorovný řez a parapet +40; pás zdiva pod parapetem 173673103 +2 (okap Na Kamenci 27859067 -6), doplňky zadních stěn podloubí u šikmých boků (+8)
  ] : key === '-1,-1' ? [
    [-530, 34, 14, [-503, 14, -4]],
    // Pinkas and High Synagogue no longer contribute their replaced OSM LOD blocks.
    [-127, 74, -143, [-91, 24, -202], 13186, 3], // portál Schierova domu 479284826 z dálky (+210), portál bývalé pojišťovny 479284828 z dálky (+183), svatý Salvátor 462522668 (−118), 30825359 nemá pod nižší střechou štít (−64, #1419)
    [-62, sampleHeight(terrain, -62, -170) + 1.65, -170, [-77, 21, -193]],
    [-246, sampleHeight(terrain, -246, 7) + 1.65, 7, [-235, 24, -6]],
  ] : [
    [-1389, sampleHeight(terrain, -1389, -121.5) + 1.65, -121.5, [-1384, 38, -139]],
    [-1428, 77, -86, [-1416, 42, -148]],
    // Valdštejnský palác 73471 a 481458188 a svatý Tomáš (#1412): rozdíl stoupl (1966 → 2083), protože nahrazené domy měly
    // s IPR méně trojúhelníků než bez něj. Zakryté výplně (−20) a trojice mimo záběr na koncích rozsahů (−80) ho vracejí na 1983.
    // Balkon na III. nádvoří Hradu (#1411): sloupy, deska a zábradlí místo tří plných budov 479465454, 1175378493 a 1175378494 (+472)
    // Podloubí 10 domů dlaždice (+364, #1575) a krytá chodba ke katedrále (+7, #1411), naměřeno po spojení obou.
    // Střechy členitých domů se známou kótou v ní končí, dřív zmizely (+36, #1419; další základy +18 až +32).
    // Kryjící se stěny (#1408): dům 481522829 leží celý uvnitř vyššího souseda a nekreslí se (−11).
    // Opěráky katedrály nahradil model vitusButtress (#1411): o 784 trojúhelníků OSM méně. Ostění dveří pod balkonem +80, věnec kaplí −13.
    // Svatý Mikuláš (#1412) nahradil i presbytář 420783556, kapli 421068712 (nově spojovací křídlo modelu) a sanktusník 854167599 (−141).
    // Východ Hradu (#1411) má místo obrysů OSM vlastní hmoty (+673): Lobkowiczký palác 3367881 +302, východní brána 1568419068 +220,
    // Černá věž 422194037 +108, předhradba 422194036 +101; zakryté domy se nekreslí: 481427404 −12, 480145508 a 480145509 −46.
    // Portikus Ústavu šlechtičen (#1411) zblízka: 629914929 místo 30 má 469 (+439), zahrnuje i zadní zeď 507340296 (−40).
    // Střechy ve svahu (#1412): 32118956 z 26 na 19 (−7), 440126187 z 35 na 25 (−10), 696129004 z 29 na 25 (−4).
    // Sedm soklů s arkýři Ústavu (#1411), každý 24 trojúhelníků. OSM 476905442 +11, 476905443 +8, 476905446 +14,
    // 476905448 +16, 476905450, 476905452 a 476905454 po +12 (celkem +85).
    // Portikus 629914929 (#1411): měděný lem, oblejší sloupy s volutami a znak se štítonoši z 469 na 1126 (+657).
    // V Jiřské přibylo 566 trojúhelníků za mříže (396), kamenné kvádry (150) a zeď s krycí deskou (20).
    // Zábradlí nad zdí v Jiřské (28649): sedm bloků po deseti trojúhelnících (+70, 21 688 → 21 758), ostatní budovy dlaždice beze změny.
    // Domek 26426936 pod Lobkowiczkým palácem ukončený v hřebeni IPR má nižší stěny (−8).
    // Profesní dům 7645354 na Malostranském náměstí (čtyři řady oken, portály a parter): obrys OSM +136.
    // Trojiční sloup na Malostranském náměstí nahradil hranoly 94117986, 482512400 a 482512402 (−106).
    // U Černého orla 6370818, dva uliční líce s portály, okny a římsou: +724 bez IPR, +736 s římsou pod děleným okapem IPR.
    // Lichtenštejnský palác: okenní řady a římsa 86175 (+428), tři uzavřená pole arkády 480356996 (+196).
    // Thun-Hohenštejnský palác 559166327: průčelí 18 → 1 940 trojúhelníků (+1 922), stejná dávka.
    [-1520, 60, -104, [-1459, 42, -145], 27464], // Lichtenštejnský palác: základ +428 a nízký díl +196, oprava tvaru +24, detaily +935, oprava počtu os +198, strana do Nerudovy +474 (celkem +2255 proti 23 287); příčné průchody šesti domů (+289); čelo podloubí po polích +110 (30927941 +30, 8655596 +26, 31543533 +8, 85570 +10, 30927939 +12, 30927935 +12, 30927937 +8, 30927940 +4); zadní stěna mezi otvory +54; vodorovný řez a parapet +48 (okapy 74161, 86175 a 86177 dohromady +280), doplňky zadních stěn podloubí u šikmých boků (+12)
  ];
  // Střechy bez stěn (#1408): místo falešných stěn mají desku, podhled a sloupky, proto se výchozí počty zvedly nejvýš o 649
  // (Masarykovo nádraží, 1/−1) a v 0/0 o 31 klesly. Střechu 1175378494 na III. nádvoří nahradil balkon Hradu (−36), střechy
  // u Washingtonovy ulice stojí na třech sloupcích víc (+24). Mez rozdílu mezi IPR a OSM zůstává.
}
