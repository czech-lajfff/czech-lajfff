# Přestavba dat světa

Z kořene repozitáře, s uloženým snímkem z 1. 12. 2026 v `data-raw/`
(včetně `osm-meta.json` vedle `osm.json`), bez nového stahování:

```sh
node tools/build-world.mjs --osm=data-raw/osm.json --green=data-raw/osm-green.json \
  --street=data-raw/osm-street.json --surfaces=tools/data/ground-areas.json.gz \
  --terrain=public/data/terrain.bin --out=public/data
npm run data:parapets   # až po světě, terénu a výškách ulic, viz níže
npm run verify
git add -A -- public/data/world/
```

Pro doložené výšky střech (#495, #506) použij stejný sestavený DMR jako ve hře.
`public/data/terrain.bin` je ve formátu PLTR v2 (zlib po 2D prediktoru a ZigZagu); `decodeTerrain`
ho synchronně rozbaluje přes `unpackTerrainSync` v `src/data/worldCodec.mjs`, takže ho lze
do `--terrain=` předat přímo bez ruční dekomprese.
Na větvi s čerpacími stanicemi (#494) přidej `--fuel=data-raw/osm-fuel.json` se samostatným
doplňkem ze stejného data snímku a zachovej všechny původní vstupy.
Po začlenění #499 zkontroluj
také archivované vstupy podle [postupu k manifestu](DATA.md).

Commitni celý aktualizovaný adresář `public/data/world/` včetně `pipeline.json`
a případných smazaných dlaždic. S daty připravenými na starším kódu je přestav
až po aktualizaci větve na cílový stav. Kontrola ve Vitestu je výslovně přeskočená
do prvního commitu `pipeline.json`.

Otisk sleduje kód od `tools/build-world.mjs` přes lokální importy a reexporty,
včetně dynamických importů s literálem. Zahrnuje přímá čtení přes `fs.readFile`,
`readFileSync` nebo jejich importované varianty s literálem (cesta vůči kořeni
repozitáře) nebo s `new URL('./soubor', import.meta.url)`. Počítané cesty
(konfigurace z argumentů, cesty uložené v proměnné či seznam z adresáře) předej
výslovně do `worldPipelineHash` při sestavení a produkční ekvivalent přidej do
jeho výchozího seznamu pro kontrolu. Tak se otiskuje skutečně vybraný repozitářový
doplněk `--surfaces` a DMR z `--terrain`. Fixture bez těchto vstupů je do otisku nepřidává.
Otisk počítá surové bajty vstupního souboru, takže převedení terénu z kanonického
formátu v1 na komprimovaný PLTR v2 změní `pipeline.json`, i když jsou rozbalené
výšky shodné.
Kóty střech z IPR do otisku nepatří: stavba světa je nečte (#1419).

Otisk neobsahuje surové vstupy z `data-raw/`, instalované balíčky ani všechny
přepínače příkazové řádky. Je to kontrola zastaralého sestavení, ne důkaz původu
dat. Do distribuovaných dat proto nepatří výstup z testovacího výřezu ani
ručně aktualizovaný otisk.

## Přestavba jedné části (#1404)

`tools/build-part.mjs` přestaví jen vybraný obdélník dlaždic a zbytek hotového světa nechá bajtově beze změny:

```sh
node tools/build-part.mjs --tiles=0,0,7,7 --raw=data-raw --out=/cesta/mimo/public
diff -rq /cesta/mimo/public/world public/data/world
```

Ze surových dat vybere prvky, které do části zasahují, s okolím 200 m (u ulic a budov po celé jejich délce)
a spustí nad nimi nezměněný `build-world.mjs`. Otisk `pipeline.json` se proto nemění. Výsledné dlaždice vloží do
kopie světa a záznamy části vymění i v `lod.bin`, `overview.bin`, `base.bin` a `index.json`.

- Nejdřív ověří, že ze starých surových dat (`--raw-old`, výchozí `--raw`) vychází dnešní dlaždice. Když ne, skončí
  chybou a nic nezapíše.
- Změna u okraje, která zasáhne i sousední dlaždici, skončí chybou se seznamem dlaždic. Pak rozšiř `--tiles`.
- `--out` nesmí být stejný adresář jako `--world`. `snapshot` a `pipeline.json` zůstávají z původního světa, takže po
  změně kódu pipeline je potřeba plná přestavba (hlídá ji otisk).
- Surové doplňky musí mít obvyklá jména (`osm-green.json`, `osm-street.json`, `osm-fuel.json`, `osm-addr.json`,
  `osm-pitches.json`, `osm-parizska-parking.json`) a ležet vedle `osm.json`.
- Terén, silniční graf a jízdní řády se staví vždy celé (4–8 s), po částech půjdou až s novým formátem
  (`docs/CELA-PRAHA.md`).

Surové vstupy pro nové území vyrobí bez Overpassu `tools/osm-from-pbf.mjs` z jednoho výřezu
[Geofabrik Praha](https://download.geofabrik.de/europe/czech-republic/praha.html) (© přispěvatelé OpenStreetMap, ODbL 1.0):

```sh
node tools/osm-from-pbf.mjs --pbf=praha-261201.osm.pbf --out=/cesta/raw --bbox=50.03,14.58,50.12,14.72
```

S `--ground` přidá do `osm.json` i parkoviště, dráhy, průmysl a zahrádkové osady, nové území pak nepotřebuje `--surfaces`.
Terén části bez Vltavy potřebuje hladinu y = 0 z celku: `build-terrain.mjs --bbox=… --datum=185.1`.

## Šířky vozovek a chodníků

OSM u většiny ulic šířku neuvádí, takže se bere typová podle druhu silnice a počtu pruhů. Kde by vozovka nebo dopočítaný chodník zasáhly do domu, `tools/lib/roadFit.mjs` nejdřív zúží vozovku na skutečné místo mezi domy a kolejemi a teprve potom chodník. Totéž pravidlo používá `build-world.mjs` i `build-roads.mjs`, aby dlaždice a silniční graf měly stejnou šířku. Kontrola celého města: `node tools/road-clearance.mjs [--top=5]`.

Po každé přestavbě dlaždic nebo grafu převeď vazby, které mají v sobě otisk starých dat:

- `node tools/rebind-ipr-tiles.mjs --old=origin/main` – přesné domy IPR. Bez toho hra jejich dlaždice odmítne a ukáže obecné domy z OSM. Skript otisk změní, jen když se data domů nezměnila; zmizet smí jen dům bez vazby (přístřešek zastávky, který kreslí mobiliář).
- `npx vite-node tools/rebind-marathon-route.mjs --old /cesta/ke/starému/roads.bin` – trasa maratonu (vedle starého grafu musí ležet i jeho `roads-levels.json`).

Hlídají to `dataConsistency.test.ts` a `marathonRoute.test.ts`.

## Přechody bez značení a obrubníky

`build-roads.mjs` označí v grafu místa pro přecházení, která mají v OSM `crossing:markings=no` nebo `crossing=unmarked` (`NODE.UNMARKED`, u samostatné cesty přechodu `WAY.UNMARKED`): zebra ani značky se u nich nekreslí, z cesty zůstanou jen konce mimo vozovku. Údaj na cestě přechodu má přednost před uzlem na silnici. Kde OSM značení neuvádí, přechod zůstane značený. Obrubníky (`NODE.KERB`) čte z `data-raw/osm-kerbs.json`; soubor vznikne příkazem `node tools/osm-from-pbf.mjs --pbf=praha-261201.osm.pbf --out=data-raw --bbox=50.035,14.34,50.135,14.505 --sets=kerbs`.

## Přístřešky zastávek zakreslené jako budova

Část přístřešků má v OSM vedle `amenity=shelter` i `building=yes`. Pipeline z nich dům nestaví: obrys vynechá a do mobiliáře
přidá model přístřešku (`tools/lib/shelterOutlines.mjs`). Model stojí na obrysu, zadní stěnou podél delší strany a otevřený
k nejbližší vozovce nebo koleji, a jen z vozovky ustoupí k obrubníku. Domem zůstává přístřešek s vlastním modelem IPR
(`IPR_SHELTERS`). Hlídá to `tests/unit/stopShelters.test.ts`.

## Výšky domů s jedním podlažím z RÚIAN (#1419)

`building:levels=1` z importu RÚIAN často neplatí a pravidlo „patro × 3,3 + 1“ pak dá 4,3 m i čtyřpatrovému domu. Kóty střech dodává odvozený katalog `tools/data/ruian-roof-heights.json` (kóty, CC BY 4.0) a `ruian-roof-heights-links.json` (ID a RÚIAN z OSM, ODbL). Do dlaždic nepatří, výšku z nich spočítá až hra (popis):

```bash
node tools/fetch-roof-heights.mjs   # rastr IPR 1 m, asi 66 MB do data-raw/ipr-vysky
node tools/build-roof-heights.mjs   # katalog, asi 1 minuta
node tools/build-heights.mjs        # public/data/building-heights.json a -links.json; i po každé přestavbě světa
```

- Týká se jen uzavřených cest s jedním podlažím z RÚIAN, bez výšky v metrech; garáže, kůlny, části a hradby vynechává.
- Kóta je 98. percentil převládající střechy: pásma vysokého 6 m, do kterého spadá nejvíc pixelů obrysu. U ploché střechy je to její hlavní plocha (docs/VYSKY-IPR.md).
- Opraví se jen dům, který je proti 4,3 m vyšší nejméně o 3,3 m, má střechu aspoň na 60 % obrysu a převládající křídlo aspoň na polovině.
- Dnešní území: 18 051 domů, opraveno 13 708 (medián 11,1 m), přízemních 3 936, členitých 19, bez dostatečného rastru 388. Domy, ze kterých pipeline odečetla `building:part` (55), se měří jen na zbytku obrysu z vydaných dlaždic. Po přestavbě dlaždic, která změní `building:part`, proto znovu spusť i `build-roof-heights.mjs` a po něm `build-heights.mjs`.
- Kontrola: u 652 domů s výškou v OSM je medián rozdílu rastru 0,3 m, polovina leží mezi −0,7 a 2,1 m. Ručně ověřené kóty (`surveyed-building-roofs.json`) mají přednost.
- Omezení: dům má v datech jednu výšku, nižší dvorní křídlo se tedy zvedne s ním. Naopak dům s větším nízkým dvorem dostane výšku dvora (Thunovská 10 o 5 m méně, tu drží ruční kóta).

## Pruhy autobusů a trolejbusů (#1408)

Trasy z PID GTFS vedou středem ulice a místy se od skutečnosti liší o několik metrů, takže by autobus jel v protisměrné koleji. Posuny doprava (nejvýš 5,4 m) a přejezdy přes koleje, kde autobus nemá zůstat stát, jsou v `src/transit/laneShifts.json`. Po každé změně `transit.json` je přepočti, a to před stožáry trolejí:

```bash
npx vite-node tools/build-lane-shifts.ts   # asi 1 s; shodu s jízdním řádem hlídá tests/unit/transitSpacing.test.ts
```

I po těchto posunech vedla část tras mimo vozovku a vůz stál v zastávce daleko od obrubníku. `src/transit/busSnaps.json` proto drží úseky, kde se trasa přichytí do správného pruhu silnice z dlaždic (posuny v decimetrech), a u zastávek přitáhne vůz k obrubníku. U ostrůvku společného s tramvají (stejný označník PID, sloupek nejvýš 4,5 m od koleje) jede autobus 62 m před čelem zastávky a 18 m za ním po kolejích, jinak by stál za ostrůvkem. Kde by se protisměrné trasy sešly blíž než 2,5 m, přichytí se do pravého pruhu oba směry. Přepočti po změně `transit.json`, `laneShifts.json` nebo silnic, vždy před tunely a stožáry trolejí:

```bash
npx vite-node tools/build-bus-snaps.ts -- --osm=data-raw/osm.json   # --list vypíše nepřichycená místa a důvod, hlídá tests/unit/busSnaps.test.ts
```

Pořadí po změně jízdních řádů: `build-tram-shifts.ts`, `build-lane-shifts.ts`, `build-bus-snaps.ts`, `build-bus-tunnels.ts`, `build-trolley-wires.mjs`, `clear-tram-masts.mjs`, `build-rail-yards.ts`.

### Pruhy na mostech

Na několika mostech končí nakreslená vozovka blíž ose, než odpovídá šířce silnice v grafu, a auta by jela koly za obrubou. `tools/build-roadway-shifts.ts` změří okraj vozovky podle geometrie `src/world/Bridges.ts` a do `src/roads/roadwayShifts.json` uloží posuny pruhů dovnitř, na nájezdech se rozkládají po 1 m na 10 m délky. Vedle tramvajové koleje (`bridgeRails` v `world/base.bin`) se vnější pruh posune jen tak daleko, aby se tramvaje nedotkl ani popelářský vůz a dodávka od ní měla aspoň 20 cm; kolo pak může být na krajní čáře. Kde se dodávka s tramvají překrývala už dřív, jede se jako dřív a posun se k takovému místu snižuje. Městský okruh (Barrandovský most, Jižní spojka) se neposouvá. Po změně `roads.bin`, mostů v `world/base.bin` nebo `Bridges.ts` se soubor přepočítá (po krocích, které tyto soubory mění); hlídá `tests/unit/roadwayShifts.test.ts`.

```bash
npx vite-node tools/build-roadway-shifts.ts   # asi 10 s
```

Trasa z PID nenese výšku. Úseky v silničních tunelech bez modelu (Blanka, podjezd u Proseku) jsou proto v `src/transit/busTunnels.json`: vůz tam zmizí mimo dohled hráče a cestující vidí tubus. Tabulku přepočti po změně tras, pruhů nebo silnic v dlaždicích. Kontrola celé sítě proti domům a vozovkám je `npx vite-node tests/dev/bus-routes.ts`.

```bash
npx vite-node tools/build-bus-tunnels.ts   # asi 20 s; --list jen vypíše úseky, hlídá tests/unit/busTunnels.test.ts
```

### Kolejiště nádraží

Hlavní nádraží má všechny povrchové koleje z OSM, ne jen ty, po kterých jezdí linky PID. Kreslí je `roadGeometry.ts` stejným pásem se štěrkem a pražci jako tramvajovou trať, nástupiště `src/roads/railPlatforms.ts`. Obrysy nástupišť a jízdní cesty vlaků připraví `npx vite-node tools/build-rail-yards.ts [--osm=data-raw/osm.json]` ze zadání `tools/data/rail-yards.json` (koleje linek odhadnuté); konce nástupišť odečtené z ortofota ČÚZK jsou zvlášť v `src/data/railPlatformEnds.json` a `railYards.ts` podle nich hrany z OSM při načtení zkrátí, protože data CC BY 4.0 a ODbL se nemíchají v jednom souboru. Pusť ho po každé změně `transit.json`, `transit-osm.json` nebo OSM. Koleje proloží `src/roads/trackCurves.ts` hladkou křivkou (lom nejvýš asi 2°), stejnou pro kreslení i jízdu. Na nástupiště se přichází tam, kde pod nimi v OSM vedou podchody (`exits`), služební přechody přes koleje (`service`) chodci nepoužívají, hráč ano. Svítidla (`lamps`, po 18 m) visí jen pod nízkým zastřešením (`roofed`), jinde i pod halou stojí stožáry; svítí na 60 % uličních, světlá dlažba by jinak v Ultra splynula v bílou plochu. Odhad je výška 55 cm, přidělení kolejí linkám a rozmístění svítidel; počet nástupišť je ověřený jen proti ortofotu. Prohlubně modelu terénu pod halou vyrovná při načtení `levelRailYards` na výšku z `src/data/railLevels.json` (ČÚZK, proto vlastní soubor), `terrain.bin` se nemění.

## Stožáry trolejí (#1408)

Paty stožárů závisí na šířkách silnic, kolejích a domech v dlaždicích, proto se po každé přestavbě světa počítají znovu:

```bash
npx vite-node tools/build-trolley-wires.mjs   # trolejbusy: src/transit/trolleyWires.json, asi 6 s, potřebuje data-raw/osm.json
node tools/clear-tram-masts.mjs               # tramvaje: opraví src/transit/tramSupports.json, asi 3 s, --dry jen vypíše
```

- Trolejbusová trolej je jen tam, kde ji uvádí OSM (`trolley_wire`), asi na 24 z 34 km tras. Jinde jede vůz na baterii se staženými sběrači, například linka 53 mezi Karlovým náměstím a Smíchovem. Sběrače se zvedají a stahují v zastávkách (`src/transit/trolleyWires.ts`).
- Stožár stojí na chodníku mimo vozovku, přechod, kolej, most a dům, nejvýš 9 m od troleje. Kde místo není, vynechá se.
- Tramvajový stožár z vozovky se posune podél závěsu nejvýš o 8 m. Když se nevejde, zavěsí se trolej napříč ulicí mezi stožáry za vozovkou nebo průčelími.
- `build-tram-supports.mjs` stavbu zopakuje z celého výřezu OSM, opravu `clear-tram-masts.mjs` spusť hned po ní.
- Hlídá to `tests/unit/wirePoles.test.ts` nad celými daty.

## Pevné zábrany mostních parapetů

`npm run data:parapets` (`tools/build-solid-parapets.ts`) zapíše do `src/data/solidParapets.json`, které kusy plných parapetů mají za lícem sráz přes 2 m a postavu i vozidlo zastaví. Pravidlo je v `src/world/solidParapets.ts`; za hry se nepočítá, hra soubor jen načte a výšky vezme z desky. Spusť ho **jako poslední krok**: po přestavbě `world/base.bin`, `terrain.bin`, po `build-street-levels.ts` a po změně mostů v `src/world/`. Zastaralý soubor shodí `tests/unit/solidParapets.test.ts`, který běží i v CI. Terén s vodou připravuje hra i generátor stejnou funkcí (`src/world/gameTerrain.ts`); novou úpravu výškopisu před stavbou mostů dej do ní.

## Výška ulic na nábřežích

`npx vite-node tools/build-street-levels.ts` (po každé změně `terrain.bin` a dlaždic) proloží uzly mřížky pod vybranými ulicemi výškami DMR 5G tak, aby vozovka i koleje ležely napříč rovně, a zapíše je do `src/data/streetLevels.json`. Pro nábřeží Edvarda Beneše a okolí konců Palackého mostu vznikají dvě skupiny uzlů; za nimi výška ulice plynule přejde na dnešní zem (`FULL`, `FADE`). Soubor nese otisk terénu, ze kterého vznikl, a test hlídá, že odpovídá `terrain.bin`. Zem se před výpočtem upraví stejně jako při startu (`src/world/startTerrain.ts`); ústí tunelů, předpolí mostů a kolejiště si svou výšku nechají a ulice na ni naváže. Ulice vedle sebe v různé výšce mají dvě vrstvy uzlů (`upper`, `lower`), cesty pod zdí a ve stráni (`low`) zůstávají na zemi, stezky napojené na ulici mají výšku podél osy (`paths`: x, z, výška, podíl země) a do 20 m od napojení přejdou na zem. Schody a stezky, které z ulice stoupají rovnou do svahu (`dig`), vedou zářezem se zídkami; stejně i krátký slepý vjezd, který končí ve svahu (`blind`).

Vyšehradský tunel používá samostatné pole `vysehrad`. Příkaz `npx vite-node tools/build-street-levels.ts --vysehrad` přepočte jen tuto část z vydaného terénu a dlaždice `t_-1_5`. Úplný výpočet ji zahrnuje také. Podélný spád je odhad mezi dvěma body před ústími, protože DMR zachycuje i skálu nad kolejemi. Při načtení se obě masky spojí. Pouze pro vykreslení vozovky, pěšiny, kolejí a troleje se u čtyř cest v `src/world/vysehradStreet.ts` pomine příznak tunelu. Ostatní vrstvy dál čtou původní dlaždici. Změna se nepromítá do silničního grafu.

Rašínovo nábřeží pod Palackého mostem má v z = 1625 až 1780 plný DMR (`RASIN`), k jihu přejde na dnešní zem za 80 m. Nad dnešními daty generátor jinde nevytvoří uložený soubor bajtově, proto se takový výřez přepočítá s `--vyrez=-600,1600,-440,1870`: z nového výsledku se do uloženého souboru přenesou jen uzly, zídky a cesty uvnitř obdélníku.

**Mřížka země se nemění.** Kde by vyčnívala nad vozovku nebo chodník, zapíše se maska po metru (`cut`, `src/world/streetCut.ts`): terén se tam nekreslí a `sampleHeight` i `surfaceHeight` vrátí výšku pod ulicí, takže stejnou dostane povrch, kolize i worker. Do 20 m od uzlů srovnaných ulic (`near`, `streetNear`) počítá `sampleHeight` po nakreslených trojúhelnících a do 50 m plynule přejde na bilineární výšku, která jinde ve městě platí beze změny. Okraj terénu u chodníku zakryje opěrná zídka (`src/roads/bankWall.ts`), která je i překážkou. Kde svah ulici převyšuje nejvýš o 0,3 m, je místo ní jen dlážděný okraj (`BANK_EDGE`), do 0,4 m z něj zídka plynule vyroste. Generátor masku ořízne podle opravdu nakreslené ulice (`tools/lib/street-cover.ts`), aby v terénu nebyla díra; totéž ověřuje `tests/unit/streetLevels.test.ts`. Aby nebylo z ulice ani ze schodů vidět pod zem, kreslí se podél okraje masky svislá stěna a pod ulicí podlaha (`src/roads/cutSkirt.ts`), drobné mezery zakryjí `patches` (0 asfalt, 1 kámen zídky, 2 dlažba); průhledy hledá `tools/lib/street-gaps.ts`. Zídky mají v materiálu silnic kvádry v řádcích a krycí desky v barvách nábřežních zdí. Terén chybí jen do vzdálenosti, do které se kreslí silnice, dál ulici zastupuje malovaná zem. Bok ulice nad zemí zavře zídka až dolů, mezery mezi pásy vyplní `src/roads/streetFill.ts`. Předmostí Štefánikova mostu navazuje na výšku ulice, ne na zem (`Terrain.stefanikStreet`). Měření: `npx vite-node tests/dev/street-levels.ts [--old]`. Kde by ulice ležela méně než 0,15 m pod zemí, zůstane na zemi a do 0,4 m se na spočtenou výšku plynule přejde (`SAME`), aby se kvůli několika centimetrům terén nevyřezával. Souvislé místo, kde by ulice nikde neležela aspoň 0,5 m pod zemí (`SHALLOW`), zůstane na zemi celé. Roh chodníku na Klárově drží na zemi výjimka `FLAT`: pěšiny tu kříží 70cm hranu a zářez by rovnou dlažbu rozřezal na šikmé kusy. Štěrbiny užší než půl metru, ve kterých by byla vidět podlaha zářezu, najde `streetSlits` a zakryje je záplatami 2 cm pod okolím.

Kde u srovnaných ulic leží nakreslená vozovka, kolej nebo chodník víc než 2 cm nad zemí, vrací `Collision.groundAt` tuhle plochu (`src/roads/raisedFaces.ts`), takže kola i boty leží na tom, co je vidět. Jinde ve městě se plochy nevybírají: bilineární zem je ve svahu i o decimetry jinde než nakreslená a na kraji plochy by vznikl neviditelný schod. Výjimkou je koruna opěrné zídky (`BANK_CROWN`) a dlážděný okraj na jejím místě (`BANK_EDGE`): pod ní je už zem ulice, proto se vybírá vždy, kromě míst, kde je zem v kolizích víc než 40 cm pod nakreslenou. V celém městě se mění jen hlavy kolejnic u výhybek a křížení: stoupají na 5 m místo 1,5 m (`HEAD_RAMP`), rozdíl je do několika centimetrů.
