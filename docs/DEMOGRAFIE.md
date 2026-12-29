# Složení postav ve hře

Vzhled chodců, cestujících, posádek a obecenstva losuje `generatePerson` v `src/people/generator.ts`. Dřív se pleť vybírala
rovnoměrně ze šesti odstínů, takže třetina lidí měla jeden ze dvou nejtmavších, a vlasy se losovaly nezávisle na pleti. Teď mají
oba losy váhy. Nabídka vzhledu hráče se nemění.

## Z čeho váhy vycházejí

**Barvu pleti žádná česká statistika neuvádí.** Váhy jsou náš odhad z původu obyvatel a hostů, ne změřený údaj.

| Údaj ČSÚ | Hodnota | Zdroj |
| --- | --- | --- |
| Cizinci v Praze k 31. 12. 2025 | 366,2 tis., 26,0 % obyvatel | [Cizinci v Praze v letech 2019 až 2025](https://csu.gov.cz/pha/cizinci-v-praze-v-letech-2019-az-2025) |
| Nejčastější státní občanství | Ukrajina 174,5 tis., Slovensko 33,5 tis., Rusko téměř 24 tis., Vietnam 16,3 tis., USA 7,8 tis., Čína 6,9 tis. | tamtéž |
| Hosté v hromadných ubytovacích zařízeních 2025 | 8 271 962, z toho 81 % ze zahraničí | [Cestovní ruch v Praze v roce 2025](https://csu.gov.cz/pha/cestovni-ruch-v-praze-v-roce-2025-opet-posunul-rekordy-v-poctu-hostu-i-poctu-prenocovani) |
| Zahraniční hosté podle světadílu | 71,4 % Evropa, 15,2 % Asie, 8,7 % Severní Amerika | tamtéž |
| Děti do 15 let a lidé nad 65 let | 15 % a 18 % | [Charakteristika hlavního města Prahy](https://csu.gov.cz/pha/charakteristika-hlavniho-mesta-prahy) |

Počet obyvatel 1 407 084 a podíl žen 51,2 % k 31. 12. 2025 (publikace 330138-26) jsou převzaté ze zadání, na webu ČSÚ jsme je
sami nedohledali. Článek ČSÚ za leden až září 2025 uvádí 51,3 % žen.

## Váhy

| Odstín | Místní | Střed města |
| --- | --- | --- |
| tři světlejší | 94,8 % (35 / 45 / 14,8) | 88,5 % (28 / 42 / 18,5) |
| čtvrtý | 4 % | 8 % |
| dva nejtmavší | 1,2 % (0,8 / 0,4) | 3,5 % (2,2 / 1,3) |

- **Střed města** platí pro chodce na Královské cestě včetně Karlova mostu a náměstí na ní (jména v `ROYAL_ROUTE`,
  `crowdOrigin` v `crowdPlaces.ts`), skupiny s průvodcem a zákazníky vánočního trhu. Všude jinde platí váhy pro místní,
  i pro sedící lidi v centru.
- **Vlasy** se losují podle pleti: u dvou nejsvětlejších odstínů je 71 % hnědých a tmavě blond a 2 % zrzavých, u čtvrtého až šestého jen černé
  a tmavě hnědé. Modré oči tmavší pleť nemá.
- **Pohlaví a věk** určují váhy `BODIES`: 51 % žen, 14 % dětí, 21 % seniorů. Od ČSÚ se liší o jednotky procent, proto se nemění.
- **Při práci** jsou jen dospělí v produktivním věku: posádky služebních vozů, řidiči taxi a dodávek, personál v uniformě a prodavači
  (`generateWorker`). Kdo ze semínka vyšel jako dospělý, zůstal stejný; dítě nebo senior se vylosuje znovu jako dospělý.
- **Soukromá auta** řídí i senioři. Řidič je ze semínka tak, jak vyšel, jen místo dítěte nastoupí dospělý (`generateDriver`).
- **Vánoční trh** losuje pleť i vlasy stejně: prodavači podle vah pro místní, zákazníci podle středu města. Zrzavých jsou v obou skupinách
  nejvýš jednotky procent: na skutečném rozmístění trhu 1 ze 76 dospělých prodavačů a zpěváků a 1,5 % zákazníků. Hlídá to
  `tests/unit/ultraMarket.test.ts`.

Los spotřebuje stejně náhodných čísel jako dřív, takže tělo a výška jsou u stejného semínka tytéž. Hlídá to
`tests/unit/demography.test.ts` (rozložení na 20 000 semínkách ve čtyřech řadách, blízká semínka, otisk těla a výšky z předchozí verze).
Snímky stejných semínek před změnou a po ní dělá `tests/dev/demography-shots.mjs`:
srovnání.

Na každém místě stojí 60 lidí z téže řady semínek; řada není vybíraná, takže náhodná skupina vpředu nemusí odpovídat průměru. Počty
platí pro samotné lidi (vysoká kvalita, hlavní průchod, ve scéně zapnutá jen jejich dávka), předchozí stav je `main` 909c969a6:

| Místo | Draw cally před / po | Trojúhelníky před / po | Dva nejtmavší odstíny před / po |
| --- | --- | --- | --- |
| Staroměstské náměstí | 1 / 1 | 24 924 / 24 924 | 24 / 4 z 60 |
| zastávka tramvaje Národní divadlo | 1 / 1 | 24 590 / 24 590 | 16 / 0 z 60 |
| sídliště Invalidovna | 1 / 1 | 24 982 / 24 982 | 21 / 1 z 60 |

## Oblečení podle počasí

Oblečení určuje pocitová teplota (`dressTemp`): teplota v danou hodinu, déšť, sníh a v zimě a v létě malý posun podle zvyku. V mrazu mají
bundu nebo kabát všichni, čepici nebo šálu asi polovina. V 10 °C má bundu nebo kabát zhruba 70 % lidí, v 25 °C skoro nikdo.

V prosinci, při sněžení a dokud leží sníh, jsou venku všichni v zimním bez výjimky (`deepWinter`): bunda nebo kabát a dlouhé kalhoty.
Čepici má v prosinci kolem 1 °C asi 77 % lidí, šálu 69 %, obojí 54 % a nic z toho 8 %; při sněžení si čepici vezme 92 %. Platí to i pro hráče s výchozím vzhledem (`wornLook`); vlastní vzhled hráče se nemění a ukládá se vždy původní volba.
Výjimkou jsou uniformy a v Ultra posádky aut, které v kabině bundu a čepici nemají.

Když se pocitová teplota změní aspoň o 4 °C, lidé se převléknou (`src/people/wardrobe.ts`). Kdo je mimo záběr, hned, kdo je vidět, až
ze záběru zmizí. Po skoku v čase (jiné datum, spánek) se převléknou všichni naráz, protože se mění celá scéna. Týká se to chodců, výprav,
cestujících, lidí na zastávkách, lavičkách, ve frontách a na trhu. Tělo, místo i počet lidí zůstávají, draw cally nepřibývají.
Kontrola: `tests/unit/wardrobe.test.ts` a ve hře `tests/dev/season-clothes.mjs`.

## Osobní styl

Vrch, spodek, látku, vrstvu pod bundou, čepici, šálu, rukavice, brýle proti slunci a tašku losuje `src/people/wear.ts` každé zvlášť z vlastní řady
semínka. Stejné semínko a počasí dají stejného člověka, jiné počasí nezmění tělo, tašku ani střih kalhot. Pleť, vlasy a oči mají také vlastní řadu
a obličej, účes, vousy a brýle se odvozují jen z nich, z těla a z výšky (`personFeatures`), takže tatáž osoba má po převlečení stejnou tvář. Žádná statistika toho, co lidé na ulici
nosí, neexistuje, podíly jsou proto **náš odhad**.

- Lidé se liší zimomřivostí (nejvýš 2,4 °C na obě strany), takže v 16 °C jde jeden v tričku a druhý ve svetru a oblečení přibývá plynule.
- Pod rozepnutou bundou je tričko, košile, svetr nebo v chladu rolák v barvě, která se od bundy liší. Proužkovanou košili má pod bundou méně než 15 % lidí.
- Čepice a šály mají tlumené barvy, výraznou čepici asi každý sedmý a soupravu ve stejné barvě asi čtvrtina lidí.
- Rukavice (`gloveShare`) má v mírném mrazu nejvýš 80 % lidí v bundě nebo kabátu; při −12 °C velká většina a děti skoro všechny. Pod střechou je sundají všichni. Podíl je odhad.
- Čepici i šálu si každý bere zvlášť (`bareShares`). Tvary: pletená čepice hladká, s bambulí nebo volná vzadu, baret, bekovka, ušanka,
  čelenka, klobouk, kšiltovka a u bundy kapuce, na péřovce i s kožešinovým lemem. Jednoduchá postava má místo chybějící čepice
  vlasy a místo šály límec v barvě svršku, takže při výměně modelů zůstává stejná. Čelenku jen podrobná postava v Ultra.
- Odlišné rukávy bundy jsou vždy tmavé a neutrální.
- Za deště nad 0,3 má deštník 80 % dospělých a seniorů; kdo ho nemá (i děti, běžci a výpravy), vezme si bundu a v 90 % případů kapuci, i v zimě. Do kanceláře a do divadla se chodí v kabátu, ten kapuci nemá. Podíly jsou odhad.
- Ve frontách a na zastávkách (`PeopleGroup.carry`) kouká při čekání do telefonu asi třetina dospělých, ostatní stojí, přešlapují nebo mají založené ruce;
  dva sousedé nikdy nečekají ve stejné póze. Za deště se telefony schovají a deštník má nejvýš 60 % dospělých, nikdy dva hned vedle sebe. Podíly jsou **náš odhad**.
- Ve voze MHD a v metru (`sheltered`) si asi polovina lidí sundá čepici a třetina šálu, rukavice a kapuci všichni; v prosinci je v metru bez čepice i šály třetina. Bundu mají dál na sobě.
- Důvod cesty (`src/city/occasions.ts`): večer u divadla společensky, na Královské cestě turisté s batohem, v pracovní dobu lidé z kanceláří,
  v parku ležérně, běžci sportovně. Losuje se ze semínka a po převlečení zůstává.
- `distinguishNeighbours` hlídá, aby lidé do 8 m od sebe neměli stejný svršek ani čepici. Platí pro chodce, zastávky, lavičky, fronty, trh a metro v Ultra.
- Cestující metra v Ultra vybírá `src/transit/riderLooks.ts` tak, aby složení obyvatel odpovídalo už prvním lidem před kamerou.

Test `tests/unit/wear.test.ts`, snímky `people-ultra-shots.mjs --only=lide-*` (stejných 24 lidí v každém měsíci) a `people-seasons.mjs`
(stejná ulice ve čtyřech obdobích).

## Pracovní oděv

Ve všední den mezi šestou a osmnáctou jdou po ulici v pracovním 3 % dospělých (`WORKWEAR_SHARE`), na Královské cestě méně a v parku nikdo.
Obory: stavba a úklid s reflexní vestou, řemeslo v montérkách, kuchyň ve světlém rondonu (`src/people/workwear.ts`). Kolik lidí jde do práce
rovnou v montérkách, žádná statistika neuvádí; podíl i zastoupení mužů a žen v oborech jsou **náš odhad**. Bez značek a nápisů.

## Sváteční masky a školní výlety

`src/people/festive.ts` rozhoduje podle data a hodiny, dál platí stejná pravidla jako jindy:

- 5. prosince od 16 do 21 h jde asi 5 % skupinek dospělých, na Staroměstském náměstí a dalších náměstích s trhy asi 15 %, jako Mikuláš, anděl
  a čert. Trojice je vždy celá, drží pohromadě a častěji vyjde tam, kde jsou do 45 m děti.
- 30. dubna od 14 do 23 h mají klobouk a dlouhou sukni čarodějnice asi 2 % žen a dětí, na Kampě a Ladronce, kde se 30. dubna 2026 pálily čarodějnice
  ([Praha 1](https://www.praha1.cz/?p=203760), [Kudy z nudy](https://www.kudyznudy.cz/aktuality/carodejnice-se-opet-sletnou-na-ladronce)), 15 %.
- Maratonce řeší `src/attractions/Marathon.ts`, běžecké oblečení je společné (`run`).
- Důvod cesty `school` dá dítěti žlutou reflexní vestu přes vlastní bundu. Zatím ho v ulicích nikdo nedostává: třídy na výletě doplní Život města
  se skupinami dětí.
- Od 1. do 24. prosince nese papírovou tašku s dárky asi 10 % dospělých, na náměstích s trhy 20 %; na Štědrý den jen do 14 h.
- Na Velikonoční pondělí od 7 do 13 h nese pomlázku asi 12 % mužů a 36 % chlapců, turisté ne (`src/city/seasonalCarry.ts`).

Zvyky jsou skutečné, podíly jsou **náš odhad**. Podoby masek jsou obecné a vlastní, bez předlohy.

## Hosté podle země

`generatePerson(…, country)` přijme `id` země z `src/data/visitorOrigins.ts` a podle `COUNTRY_LOOKS` změní jen váhy pleti, vlasů a očí.
Tělo, oblečení i rozsah rysů tváře zůstávají a v každé zemi vycházejí různí lidé. Podíly jsou **náš odhad** ze složení obyvatel daných
zemí (včetně menšin), žádná statistika vzhledu hostů neexistuje. Pro `other` a bez údaje platí rozložení středu města. Zemi je potřeba
u člověka držet: tvář se odvozuje i z barvy pleti a vlasů. `similarFaces(a, b)` v `src/people/features.ts` pozná dva lidi, kteří by
vedle sebe vypadali jako dvojčata; u náhodné dvojice vyjde asi dvakrát z tisíce.

## U vody

V plavkách jsou jen dospělí, jen na slunci u řeky, od června do srpna, od 25 °C a bez deště (`swimWeather` v `src/people/generator.ts`).
Plavky má 78 % z nich, ostatní zůstávají v tričku a kraťasech. Děti mají u vody vždy tričko a kraťasy. Kdo jde po náplavce nebo sedí na
lavičce, je oblečený jako v ulicích. Podíly i střihy (šortkové a přiléhavé pánské, jednodílné a dvoudílné) jsou **náš odhad**.

Počet lidí řídí `bathing()` v `src/city/batherLogic.ts`: přibývají od půl desáté, nejvíc jich je kolem třetí, po půl osmé večer nikdo.
Při 25 °C je obsazená asi třetina toho, co při 31 °C. Ručníky, místa na hraně a dráhy plavců skládá `src/city/bathers.ts`; najednou plave
nejvýš 7 lidí, jen u břehu a jen po dráze, která celá leží ve vodě.

| Místo | Co říkají zdroje | Ve hře |
| --- | --- | --- |
| Žluté lázně | v řece se koupe na vlastní nebezpečí, plavčík tu není ([prague.eu](https://prague.eu/cs/objevujte/zlute-lazne/), [Kudy z nudy](https://www.kudyznudy.cz/aktuality/letni-koupani-v-praze-tipy-na-mista-kde-si-skvele)) | ručníky na trávě a plavci (lidé na lehátkách zatím sedí, póza vleže čeká na zapojení) |
| Náplavka, Rašínovo nábřeží | výslovný zákaz ani povolení jsme nedohledali; Povodí Vltavy v roce 2008 koupání v řece nedoporučovalo ([Pražský deník](https://prazsky.denik.cz/zpravy-region/vltava20080811/)) | několik ručníků, lidé na hraně a pár plavců, na přání autora projektu |
| Branická pláž | oficiální koupací místo ([MZe](https://mze.gov.cz/public/portal/mze/-a97712---Hmbjn36w/branicka-plaz)) | leží mimo dnešní mapu |

Ve skutečnosti se u náplavky pohybují lodě a voda má proud, scéna proto není doporučení ke koupání.

Test `tests/unit/bathers.test.ts`, snímky ze stejných kamer v červenci, květnu a říjnu `tests/dev/river-bathers.mjs`.
