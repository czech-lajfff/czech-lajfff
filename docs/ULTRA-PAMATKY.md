# Podrobné památky úrovně Ultra

Památky v Ultra mají vlastní modely: kamenné zdivo se spárami, okna s ostěním a kružbou, profilované římsy, sochy
z hustých sítí a měděné báně. Nízká, střední a vysoká úroveň kreslí dál modely z `src/world/`. Issue #1367, plán #1349.

## Co je hotové

| Památka | Modul | Trojúhelníky (z toho výzdoba jen zblízka) |
| --- | --- | --- |
| Mariánský sloup | `column.ts` | 190 tis. (37 tis.) |
| Staroměstská radnice: věž, kaple, arkýř a torzo novogotického křídla | `townHall.ts`, `townHallTorso.ts` | 144 tis. |
| Orloj s průvodem apoštolů | `orloj.ts` | 267 tis. |
| Týnský chrám: průčelí a obě věže | `tyn.ts` | 122 tis. (97 tis.) a 48 tis. (24 tis.) |
| Pomník mistra Jana Husa | `hus.ts` | 286 tis. (201 tis.) |
| Dům U Kamenného zvonu | `stoneBell.ts` | 25 tis. (18 tis.) |
| Karlův most: těleso, dlažba, 30 soch a sousoší | `bridge.ts`, `charles.ts` | sochy 6,2 MB (`sochy-most.bin`) |
| Staroměstská mostecká věž | `bridgeTower.ts`, sochy ze sady `brana` | 123 tis. (101 tis.) |
| Palackého most: pilíře, zdivo, klenáky, konzoly, arkýře, zábradlí | `palackeho.ts` | 143 tis. (72 tis.) |
| Čechův most: žebra, příčníky, ztužení, čelo s římsou, pilíře | `cech.ts` | 87 tis. (35 tis.) |
| Most Legií: klenby se zdivem, klenáky, poprsní zdi, pilíře, římsa | `legii.ts` | 76 tis. (5 tis.) |
| Sv. Mikuláš na Starém Městě | `mikulas.ts` | 358 tis. (305 tis.) |
| Pražský hrad: jižní průčelí (ultra-hrad.md) | `castle.ts` | 126 tis. (54 tis.) |
| Národní divadlo | `nationalTheatre.ts` | 418 tis. (292 tis.) |
| Národní muzeum | `nationalMuseum.ts`, společné články `palace.ts` | 412 tis. (299 tis.) |
| Kostel sv. Petra a Pavla na Vyšehradě | `vysehrad.ts` | 175 tis. (147 tis.) |
| Jubilejní synagoga v Jeruzalémské | `jubilee.ts` | 107 tis. (69 tis.) |
| Pinkasova synagoga (strana ke hřbitovu odhad) | `pinkas.ts` | 20 tis. (13 tis.) |
| Kostel Panny Marie Sněžné (mozaika jen jako zlaté pole) | `snezna.ts` | 33 tis. (19 tis.) |
| Břevnov, bazilika sv. Markéty | `brevnov.ts` | 106 tis. (69 tis.) |
| Kolejová hala hlavního nádraží (visuals/kolejova-hala.md) | `stationHall.ts` | 213 tis. (113 tis.) |
| Emauzy, kostel (betonové zakončení jen obecný tvar) | `emauzy.ts` | 41 tis. (33 tis.) |
| Šítkovská vodárenská věž (kresba kvádrů smyšlená) | `sitkov.ts` | 29 tis. (26 tis.) |
| Kostel sv. Ignáce (sochy obecné, zadní trakty jen hmota) | `svIgnac.ts` | 161 tis. (131 tis.) |
| Klausová synagoga | `klaus.ts`, společné stěny a střechy `josefov.ts` | 20 tis. (11 tis.) |
| Maiselova synagoga (dvorní strany zjednodušené) | `maisel.ts` | 80 tis. (61 tis.) |
| Bazilika sv. Jakuba Většího (štuková pole jen obecná) | `svJakub.ts` | 149 tis. (59 tis.) |
| Bazilika sv. Jiří na Hradě (podrobnosti v `ultra-hrad.md`) | `stGeorge.ts` | 96 tis. (21 tis.) |
| Kostel sv. Voršily na Národní | `stUrsula.ts` | 81 tis. (18 tis.) |
| Leopoldova a Táborská brána na Vyšehradě | `vysehradGates.ts` | 16 tis. (10 tis.) a 3 tis. |
| Rudolfinum | `rudolfinum.ts` | 290 tis. (190 tis.) |
| Prašná brána | `powder.ts` | 285 tis. (260 tis.) |
| Obecní dům | `municipalHouse.ts` | 257 tis. (222 tis.) |
| Klementinum: Astronomická věž a uliční průčelí | `klementinum.ts` | 131 tis. (109 tis.) |
| Nejsvětější Salvátor | `salvator.ts` | 122 tis. (104 tis.) |
| Loreta: celý areál | `loreta.ts` | 418 tis. (357 tis.) |
| Strahovský klášter: bazilika, knihovna a konvent | `strahov.ts` | 227 tis. (168 tis.) |
| Stavovské divadlo | `estates.ts` | 257 tis. (213 tis.) |
| Letohrádek královny Anny | `belvedere.ts` | 418 tis. (343 tis.) |

Loď Týnského chrámu a sousední domy zůstávají z OSM. Rozměry drží běžné modely, kde jsou uvedené i zdroje; členění
je podle fotografií, které v repozitáři nejsou.

## Jak to funguje

Všechno je v `src/world/ultra/landmarks/`. Do základního balíčku patří jen přihláška `ultraLandmarks.ts`.

- `landmarkField.ts` vybírá památky podle vzdálenosti: staví se od 950 m, kreslí do 700 m, zahodí se za 1 700 m. Drobná
  výzdoba (většina trojúhelníků) se staví až 150 m před svým dosahem (za jízdy a letu dřív, o 4 s cesty) a zahodí se o 150 m dál. Je vidět do 260 m, stín hmoty do 420 m, stín výzdoby do 70 m. Dál platí běžný model i jeho zástupce, takže
  silueta z dálky je stejná. Oba modely se prolínají šestnácti stupni bez průhlednosti.
- Jižní průčelí Hradu (`castle.ts`) běžný model nenahrazuje: je to plášť těsně před zástavbou, s dosahem 1 000 m. V noci mu zůstává světlo reflektorů z dálky (`farFlood`) a stálá záře vybraných oken (`LIT_CASTLE`), aby ladil s hmotami za sebou.
- `landmarkWorker.ts` dekóduje textury, stáhne sochy a postaví geometrii mimo hlavní vlákno. Po chybě se žádost opakuje
  s prodlevou `retryDelay`, do té doby stojí běžný model.
- `mason.ts` je stavebnice: stěna s otvory, ostění, šambrána a římsa z profilu, kružba, fiála, zábradlí. Díly `fine`
  jsou drobná výzdoba, díly `part` se hýbou (ručičky a apoštolové orloje) podle polohy dílu běžného modelu.
- `gothic.ts`, `ornament.ts` a `clock.ts` jsou větší hotové články: okno, nároží, helmice, hlavice, nápis, ciferník.
- `stone.ts` je jediný materiál. Povrch určuje vrchol: barva, vrstva textury, kresba (řádkové zdivo, kvádry, sklo
  v olovu, zlato, bronz, žula), drsnost, kovovost a zčernání. Bere noční lampy, nasvícení, sníh i mokro. Sníh
  si počítá sám (`applySnow` do něj neumí zasáhnout, protože materiál nahrazuje výpočet normály): na vodorovných
  plochách leží celý, na strmých střechách řidší poprašek, pod římsami a na skle žádný. Hlídá to test materiálu.

**Mosty** jsou součástí dávky `bridges`. `Bridges.ts` předá osu, výšky, klenby a pilíře (`charlesBody`, `palackehoBody`, `cechBody`, `legiiBody`),
`Landmarks.ts` most zapíše mezi umístěné modely a `Bridges.showBody` při výměně skryje jen díly, které podrobný model
nahrazuje. Kolize se nemění. Každý most má vlastní test (`ultraCharles`, `ultraPalackeho`, `ultraCech`).

**Nová památka:** funkce `(m: Mason, sochy) => void` v rámci z `landmarkRules.TOWERS` a řádek v `models.ts`. Test
`tests/unit/ultraLandmarks.test.ts` pak hlídá vadná čísla, výšku a rozpočet.

## Cena

- Jedna památka = 1 až 2 draw cally hlavního průchodu (hmota a výzdoba), k tomu pohyblivé díly orloje. Stín přidá stejný
  počet v každé kaskádě, do které zasahuje.
- Textury: dvě pole po šesti vrstvách 512 × 512 RGBA8 s mipmapami, společná pro všechny památky, asi 17 MB na kartě.
  Stažení povrchů 2,3 MB a soch 2,2 MB, jen v Ultra.
- Snímková frekvence na samostatné kartě **není změřená**: cloud, kde snímky vznikají, grafickou kartu nemá.

## Sochy

`tools/ultra-landmarks/statues.ts` je offline sochař. Postaví postavu z těl MakeHuman (CC0, stejná data jako
`tools/people-ultra`), oblékne ji do rouch a plášťů popsaných vzdálenostní funkcí a výsledek zjednoduší na 9 až 22 tisíc
trojúhelníků. `npx vite-node tools/ultra-landmarks/statues.ts namesti` zapíše `public/models/ultra/sochy-namesti.bin`.
Figury jsou obecné, nejde o kopie konkrétních soch ani skeny.

Karlův most má tytéž sochy i ve střední a vysoké kvalitě. `npx vite-node tools/ultra-landmarks/charles-medium.ts` vezme
skladbu z `charles.ts`, vynechá kartuše, nápisy a profily a každou sochu zjednoduší nejvýš na počet trojúhelníků, který
měly dřívější obecné postavy (`TRIANGLES` v `src/world/charlesFigures.ts`). Do vrcholů uloží i zastínění koutů z Ultra. Výsledek
je `public/models/sochy-most.bin` (396 kB). Po změně sochy v Ultra je potřeba spustit ho znovu. Soubor se stahuje až po načtení
světa; do té doby stojí na mostě obecné postavy. Každá se vymění za podrobnější, až je od kamery dál než 220 m nebo za jejími
zády (`carveStatues` v `Landmarks.ts`). Kdo začíná do 400 m od mostu, tomu se soubor stahuje souběžně s dlaždicemi a všechny
sochy se vymění ještě před startem; na pomalé síti načítání čeká na soubor nejvýš 2 s navíc.
Bronz sv. Jana Nepomuckého a Kalvárie je podle fotografií tmavý se šedozelenou patinou na vystouplých plochách.

## Povrchy

`python3 -I tools/ultra-landmarks/build.py <prázdná složka> public/textures/ultra` stáhne CC0 mapy a uloží je jako dvojice
WebP (barva; normála a drsnost). Zdroje jsou v `public/data/LICENSE-DATA.md`.

## Snímky

`node tests/dev/landmark-ultra-shots.mjs <výstup> [místa] --quality=ultra --states=den,noc,dest` proti běžícímu serveru.
Softwarové vykreslování Mesa se u některých pohledů se 4× MSAA zasekne; pro snímky v cloudu pak pomůže dočasně nastavit
`SAMPLES = 0` v `src/render/UltraPipeline.ts` a kreslit ve větším rozlišení.

### Před a po (Staroměstské náměstí)

Vlevo stav před podrobnými modely, vpravo po nich, tytéž kamery, Ultra, den.

| Snímek | Co ukazuje |
| --- | --- |
| pamatky-ultra-tyn.jpg | Týnský chrám z náměstí a zblízka |
| pamatky-ultra-zvon.jpg | dům U Kamenného zvonu |
| pamatky-ultra-radnice.jpg | radniční věž, orloj a pohled od trhu („ulicka“) |
| pamatky-ultra-sloup-hus.jpg | Mariánský sloup a Husův pomník |
| pamatky-ultra-mikulas.jpg | sv. Mikuláš a silueta z dálky |
| pamatky-ultra-noc-dest.jpg | jen po: noc a déšť |
| pamatky-vysoka.jpg | vysoká úroveň: sloup, věž radnice a dům U Kamenného zvonu |

Hlavní průchod, trojúhelníky / draw cally:

| Pohled (Ultra, den) | Před | Po |
| --- | --- | --- |
| Týn z náměstí | 409 tis. / 89 | 747 tis. / 89 |
| Týn zblízka | 360 tis. / 68 | 548 tis. / 74 |
| Kamenný zvon z náměstí | 393 tis. / 79 | 1 033 tis. / 82 |
| Kamenný zvon zblízka | 316 tis. / 71 | 502 tis. / 76 |
| Mariánský sloup | 419 tis. / 78 | 900 tis. / 87 |
| Husův pomník | 591 tis. / 131 | 1 301 tis. / 138 |
| Orloj | 323 tis. / 68 | 714 tis. / 90 |
| z dálky | 454 tis. / 81 | 806 tis. / 92 |

### Náměstí se sněhem a zpřesnění

| Snímek | Co ukazuje |
| --- | --- |
| pamatky-ultra-snih.jpg | Týn, dům U Kamenného zvonu a orloj se sněhem: vlevo před opravou, vpravo po ní |
| pamatky-ultra-snih-2.jpg | jen po: Husův pomník, Mariánský sloup, sv. Mikuláš a „ulicka“ se sněhem |
| pamatky-ultra-zdivo.jpg | zdivo Týna, nápis na Husově pomníku a figury orloje ve dne, vlevo před, vpravo po |

- **Sníh:** nové modely ho předtím neměly vůbec, město kolem ano.
- **Zdivo:** řádky opuky 17 cm místo 23, kvádry 34 cm místo 42, menší rozdíly odstínů a skoro bez růžové.
- **Nápis na Husovi** zní na kameni „MILUJTE SE · PRAVDY KAŽDÉMU“ s tečkou v půli výšky (fotografie
  [Pomnik Jana Husa w Pradze](https://commons.wikimedia.org/wiki/File:20190816_Pomnik_Jana_Husa_w_Pradze_0954_5212.jpg));
  poslední slovo PŘEJTE na ní není vidět, doplňuje ho známé znění výroku. Písmo má nově různě široké znaky.
- **Boční stěna domu U Kamenného zvonu** je ve skutečnosti hladce omítnutá, kvádry má jen průčelí a nároží
  ([fotografie](https://commons.wikimedia.org/wiki/File:043_Palaus_Kinsk%C3%BD_i_de_la_Campana_de_Pedra.jpg)). Model proto
  omítku nechává, přibyl nepravidelný kámen kolem oken a delší nárožní kvádry.
- **Orloj:** figury jsou vícebarevné (tvář, plášť, spodní roucho, zlacené lemy) a světlejší, ve stínu se neztrácejí.
- **Stříška orloje a číslice:** podle čelních fotografií orloje na Wikimedia Commons má stříška hladký oslí hřbet se zelenošedou
  měděnkou, tmavě modrý podhled se zlatými hvězdami a kraby na hraně; kruh 1–24 nese staročeské číslice. Ověřeno jen
  softwarovým náhledem modelu.
- **Kalendářní deska orloje (24. 12. 2026):** vlevo od desky stojí archanděl s křídly, mečem a štítem místo zlatého rytíře, tmavý
  střed nese znak s hradbou, dvanáct medailonů má vlastní zjednodušené výjevy prací v roce, mezi nimi jsou siluety znamení
  a kámen kolem desky je šedočerná řezba. Deska je volné dílo Josefa Mánesa († 1871), sochy kolem jsou jen obecné postavy, protože
  dnešní figury jsou chráněné. Malby nejsou překreslené z fotografie, výjevy a řezba kolem desky jsou vlastní odhad podle celkového
  dojmu. Předlohy jen ke srovnání: Radosław Botev CC BY 3.0 PL (2026), Uoaei1 CC BY-SA 4.0 (2017), BugWarp CC BY 4.0 (2025),
  všechny z Wikimedia Commons. Model Ultra má o 23 tis. trojúhelníků víc (146 tis.), běžný v nejbližší úrovni 6 560.
  Snímky z prohlížeče: kamery `orloj-deska` a `orloj-detail` v `tests/dev/landmark-ultra-shots.mjs`.
- **Poloha a velikost desky (24. 12. 2026, všechny úrovně):** poměry jsou změřené ze dvou fotografií (2026 a 2025) s opravou
  svislé sbíhavosti: průměr desky je 0,91 průměru ciferníku s prstencem 1–24 a vzdálenost středů 1,23 a 1,30 tohoto průměru.
  Deska má proto poloměr 1,41 m a střed ve výšce 4,7 m (dřív 1,15 a 3,4 m). Skutečné rozměry v metrech ani výška ciferníku nad
  dlažbou ověřené nejsou, měřítko drží ciferník modelu. Znak uprostřed se s deskou neotáčí, na všech třech fotografiích stojí
  svisle, i když je pootočení desky různé. Kolem desky je věnec s výhonkem, předsazený oblouk s kraby, po stranách svazkové
  sloupky s baldachýny, dole kamenný pás a kvádrová stěna s dveřmi. Postavičky, pták a listoví v cípech jsou volný odhad.
- **Orloj mimo Ultra (všechny úrovně kvality):** běžný model `orlojModel.ts` má nové barvy a stříšku. Obruče ciferníku
  a kalendáře jsou z tmavého kamene místo zlata, pole dne, soumraku a noci šedomodré, okrové a téměř černé, prstenec 1–24
  šedomodrý místo černého, kalendářní deska zlatá se světlým pásem dnů a tmavě fialovohnědými medailony, kámen mezi sloupky
  tmavší. Z dálky ciferník splývá do šedomodré. Zdroj barev: čelní fotografie
  [2017-06-03 Prague Astronomical Clock](https://commons.wikimedia.org/wiki/File:2017-06-03_Prague_Astronomical_Clock.jpg),
  odstíny jsou odhadnuté okem. Stříška nad okénky má obrys modelu Ultra (vrchol 13,58 m, vyložení 0,55 m, aby
  nepřesáhla obrys z OSM). Ostatní výšky, ručičky, figury ani kolize se nemění, trojúhelníků je méně. V prohlížeči neověřeno.
- **Torzo novogotického křídla radnice (všechny úrovně):** místo obecného domu z OSM (462411198, 18 m) ho kreslí model radnice.
  Výšky jsou z 3D dat IPR Praha (CC BY 4.0): střecha klesá z 22,8 na 21 m, koruna průčelí 24 m. Vzhled podle fotografií
  z kategorie [Torso of the Gothic Revival wing](https://commons.wikimedia.org/wiki/Category:Torso_of_the_Gothic_Revival_wing_of_the_Old_Town_Hall_in_Prague).
  Kolize má obrys z OSM a horní hranu 24 m, střecha je pochozí, aby na ni dron dosedl. Torzo leží celé za jižní stěnou věže,
  takže orloj nezakrývá (test `townHallTorso.test.ts`). V prohlížeči neověřeno.
- **Kámen Karlova mostu:** těleso má podle fotografií šedohnědé zdivo, v němž se po shlucích střídají zčernalé kvádry
  s občasnými načervenalými a světlými vyměněnými kusy (povrch `KIND.medley`, na zábradlí klidnější `KIND.calm`), horní řady parapetu, klenáky, sochy
  a podstavce jsou tmavší. Staroměstská mostecká věž ztmavla ve všech úrovních kvality. V prohlížeči zatím neověřeno.
- **Staroměstská mostecká věž:** vlastní model podle čelních fotografií obou průčelí a 3D dat IPR Praha (objekt 81184,
  CC BY 4.0): ochoz 33 m, věžičky 38,4 m a hřeben 46,2 m nad dlažbou, schodiště na jižní straně. Na městské straně
  nese dvojice štítů, trůnící panovníky, sv. Víta a zemské patrony, na mostní straně pamětní desku z roku 1648, v průjezdu
  klenbu s červenými žebry. Štíty jsou záměrně prázdné, sochy obecné a malby klenby chybí. Běžný model měl hřeben o 4 m
  výš a ochoz o 5 m níž než data IPR, proto se jeho výšky převádějí na stejné hodnoty (počet trojúhelníků ani kolize se
  nemění). Horní patro bočních stran je doplněné podle průčelí, jejich čelní fotografie chybí. V prohlížeči neověřeno.

Vysoká úroveň proti mainu 7236df578, tytéž kamery (Mesa, 640 × 360). Hlavní průchod, trojúhelníky / draw cally:

| Pohled (vysoká, den) | Main | Větev |
| --- | --- | --- |
| Týn z náměstí | 245 790 / 66 | 247 792 / 66 |
| Kamenný zvon zblízka | 310 528 / 70 | 309 780 / 69 |
| Mariánský sloup | 398 551 / 77 | 401 938 / 75 |
| „ulicka“ | 360 700 / 77 | 362 353 / 77 |
| z dálky | 398 743 / 80 | 400 470 / 79 |

Rozdíl dělají tři povolené změny nižších úrovní: jednoduchý sloup místo domku, věž radnice bez bytových oken a dům
U Kamenného zvonu.

## Pilíře Karlova mostu

Říční pilíř má v obou kvalitách stejný obrys: břitové zhlaví přes 4,5 m před lícem mostu do poloviny výšky, na něm jehlancový
kamenný kryt a nad ním opěrák se zkosenými nárožími pod sochy (střední končí 1,2 m pod mostovkou, Ultra až u parapetu).
Dřevěné ledolamy stojí jen proti proudu, samostatně 2,4–8,8 m před břitem (`ICE` v `Bridges.ts`), sbíhají se a klesají
k hladině; rozměry jsou odhad z fotografie „Karlův most, chrániče pilířů“ (ŠJů, Wikimedia Commons, CC BY-SA 3.0, jen jako
předloha). Zhlaví po proudu má stejný klín jako proti proudu: tupější tvar zatím nedokládá žádná fotografie s licencí.

Kvádry pilířů na Kampě kreslila Ultra do dvojnásobného staničení, takže stály uprostřed říčních oblouků nad ledolamy
a vypadaly jako pilíře bez zhlaví. Hlídá to `tests/unit/ultraCharles.test.ts`.

## Karlův most v zimě

Most má v Ultra vlastní těleso: kvádry a klenáky, pilíře u hladiny tmavší, parapety s krycími deskami, žulové kostky.
Osa, klenby a pilíře jsou převzaté z `Bridges.ts` (`charlesBody`), takže silueta a kolize sedí s běžným mostem; ten Ultra
jen skryje (`showBody`).

| Snímek | Obsah |
| --- | --- |
| pamatky-ultra-most-den.jpg | poledne se sněhem: k Hradu, ke Staroměstské věži, z nábřeží, z hladiny |
| pamatky-ultra-most-snezeni.jpg | sněžení: k Hradu, k věži, z nábřeží, z výšky |
| pamatky-ultra-most-soumrak.jpg | soumrak 16.24 se sněhem, tytéž záběry |

- **Sníh** leží na mostovce, parapetech, stříškách ledolamů a na ramenou a v záhybech soch. Strmé střechy běžných věží
  mají v Ultra poprašek (`surfaceUniforms.uSnowSteep`), v nižších úrovních je hodnota 0 a obraz stejný.
- **Hustota:** záběry na most mají v Ultra 1,0–2,2 mil. trojúhelníků a 197–265 draw callů hlavního průchodu.
- **Meze:** mostecké věže jsou dál běžné modely, zblízka jednoduché. Při sněžení mlha skryje Hrad ze všech záběrů.
- Snímky: `node tests/dev/landmark-ultra-shots.mjs výstup zima-hrad,zima-vez --quality=ultra
  --states=zima-den,zima-snezeni,zima-soumrak --date=2026-12-23`.

## Lávka nad lanovkou u Újezdu

`world/funicularFootbridge.ts`, cesta OSM 25915876, ve všech úrovních kvality. Trať pod ní povede v zářezu
(`transit/funicularCut.ts`), obecný most s deskou silnou 1,4 m a plným zábradlím by vozu překážel.

- **Vzhled lávky doložený není.** Tenká deska a černé tyčové zábradlí jsou odhad, fotografii lávky samotné nemáme.
- **Rozměry:** délka zábradlí a šířka 3,8 m podle modelu mostů IPR (objekt `1000446`), osa podle OSM. IPR má jen kvádr
  s vrchem 20,5 m nad hladinou, výšku desky z něj určit nejde. S vrchem desky 19,25 m vychází madlo na 20,35 m.
- **Podjezd:** spodek desky je 19,00 m, výška domluvená s tratí. Na obou koncích klesá krátký nájezd na dnešní cestu.
- **Kolize:** podlaha má stejný tvar jako kresba, zábradlí drží chodce, tyče nechávají průhled na trať.

## Lávka nad lanovkou u Hladové zdi

Tentýž modul (`WALL_FOOTBRIDGE`), cesta OSM 364013303, ve všech úrovních kvality.

- **Dřív** byla horní plocha asi ve 124,8 m a spodek ve 123,4 m, vůz lanovky jí projížděl.
- **Teď** je vrch desky ve 126,40 m a spodek ve 126,15 m. Vrch odpovídá modelu mostů IPR (objekt `1000444`, 126,4 až 126,6 m),
  tloušťka 0,25 m a zábradlí jsou odhad, fotografii lávky nemáme.
- **Zářez:** trať pod lávkou vede v zářezu širokém 3 m na obě strany od koleje, dno má pod horní hranou desky nejvýš 122,1 m.
  Obojí je domluvené s tratí, jedno bez druhého do hry nepatří. Konce desky jsou rovnoběžné s kolejí, cesta ji kříží šikmo.
- **Nájezdy:** skutečný terén kolem lávky je asi ve stejné výšce jako deska, síť `terrain.bin` po 10 m ho ale zahladila asi o 2 m
  níž. Na sever proto vede nájezd dlouhý 18 m a na jih 22 m, u nižšího okraje se sklonem do 14 %. Boky jsou zděné až do země.
