# Zahrady podle katastru (#1404)

Stav k 24. 12. 2026: zahrady celé dnešní mapy. Ploty a stromy v nich má zatím jen zkušební dlaždice `-7,-5` v Dejvicích (ulice kolem 50.1078, 14.3759).

## Zdroj

- **RÚIAN, výměnný formát ČÚZK (CC BY 4.0)**, jeden soubor za obec Praha platný k 30. 11. 2026 (120 MB, `20261130_OB_554782_UKSH.xml.zip`). Stahuje se jednou, ne po parcelách.
- Přebírá se jen **druh a obrys pozemku**. Čísla parcel, vlastníci ani jiné identifikátory se do dat nedostanou; identifikátor parcely slouží jen uvnitř nástroje k napojení domu na jeho pozemek.
- Soubor je oddělený od `world/` (OSM, ODbL). S domy, cestami a skutečnými ploty se spojuje až za běhu.

| Druh pozemku | V Praze | Použití |
|---|---:|---|
| 5 zahrada | 80 557 parcel, 42 km² | `garden` |
| 13 zastavěná plocha a nádvoří | 163 552 parcel | `yard`, jen parcely rodinných domů a staveb k rekreaci s nezastavěnou částí aspoň 8 m² (asi 41 tisíc) |
| 14 ostatní plocha, zeleň | 29 821 parcel, 31 km² | `green`: jednobarevný trávník bez plotu a záhonů; parky, lesy a zpevněné plochy z OSM se malují přes něj |

Kód 13 bez rozlišení použít nejde: ve středu města jsou to celé bloky s dvory. U řadových domů naopak obsahuje předzahrádku i zahrádku za domem. Rozhoduje proto způsob využití stavby z téhož souboru.

Sousední parcely zeleně se spojují do jedné plochy (přesně podle společných hran), obrys se zjednoduší nejvýš o 1,6 m a kousky do 30 m² se vynechají. Jinak by přibylo o třetinu víc dat. Komunikace se neberou, ty kreslí OSM.

### Dvory a neurčené plochy podle ortofota

U dvorů (druh 13) a ostatních ploch s využitím manipulační, jiná plocha a neplodná půda (druh 14, kódy 23, 26 a 27) katastr trávu od dlažby nerozliší. Rozhoduje proto podíl zelené na **Ortofotu ČR (ČÚZK, CC BY 4.0)**, 0,8 m na bod. Snímek se čte jen offline, ven jde druh plochy a obrys zeleně.

- Počítají se jen body mimo stavby z RÚIAN. Tmavé body (průměr pod 60) jsou ve stínu a nepočítají se; když je osvětlených méně než 30 %, dvůr zůstane, jak byl.
- Zelených nad 60 %: trávník. Pod 25 %: dlažba, u ostatních ploch zůstává zem jako dosud. Mezi tím je základ dlažba (u ostatních ploch zem) a trávník jen v souvislých zelených kusech od 30 m², u ostatních ploch od 300 m².
- Malý dvůr (do 200 m²) a malá ostatní plocha (do 500 m²) se nedělí, kus zeleně by na nich při 0,8 m na bod zmizel. Trávníkem jsou od 36 % zelené.
- Za zelený se bere i zaschlý trávník; od písku a štěrku ho odlišuje menší jas a poměr zelené k modré.
- V datech přibyly druhy `court` (společný dlážděný dvůr), `yard_lawn` a `yard_paved` (dvorek rodinného domu). Dvorek, u kterého snímek nerozhodl, zůstává `yard`.

Kontrola okem 24. 12. 2026 na dvorech, které nesloužily k volbě mezí: ze 40 náhodných jsou špatně 2 (stinná předzahrádka jako dlažba, pás parkoviště jako trávník) a 1 je sporný; z 12 na Hanspaulce a v Podolí žádný, 1 je sporný. Dlažba se v datech neliší podle materiálu: beton, asfalt i kostky jsou `paving`.

Přírůstek proti samotnému katastru je 0,59 MB (dlaždice 0,51 MB, přehled 0,08 MB). Zeleň a společné dvory se kvůli tomu ukládají po půl metru.

## Data

`npm`-skript nemá, spouští se ručně: `node tools/build-gardens.mjs --vfr=<soubor.zip> [--orto=<dlaždice ortofota>] [--tiles=-7,-5]`. Trvá asi 20 s, s ortofotem 70 s a potřebuje asi 4 GB paměti (`node --max-old-space-size=7000`). Dlaždice ortofota jsou `{x}_{y}.png` po 500 m v S-JTSK (x, y = levý dolní roh / 500). Vydaná data jsou s ortofotem. Ze stejného vstupu vznikají stejné bajty.

- `public/data/gardens/index.json`: licence, zdroj, úpravy a seznam dlaždic; `g_{tx}_{tz}.bin`: tvary (formát v `src/data/gardenCodec.mjs`).
- `overview.bin`: všechny zahrady pro přehledovou texturu města (asi 3 m na bod), jen barva a obrys v celých metrech zjednodušený na 1,5 m (zeleň na 2,2 m a jen od 400 m²), bez děr a druhu hran, bez společných dlážděných dvorů. Hra ho stahuje až po startu.
- U každé hrany je, co leží za ní: ulice, soused, vlastní dům, jiná plocha, řez dlaždicí. Sousední parcely mají v katastru společné lomové body, takže se hrany párují přesně, bez hledání podle vzdálenosti. Společnou hranici nese jen jedna zahrada.
- K domu patří zahrada, se kterou má nejdelší společnou hranici. Je to odhad: vlastnictví se nezjišťuje.

| | Zahrad a dvorků | Velikost |
|---|---:|---:|
| zkušební dlaždice | 513 | 15,5 kB |
| celá dnešní mapa (563 dlaždic) se dvory z ortofota | 75 075 | 2,4 MB, přehled 0,74 MB |

Skutečné ploty a zdi z OSM jsou zvlášť (ODbL): `node tools/build-fences.mjs --pbf=<praha.osm.pbf> [--tiles=…]` → `public/data/fences/`. Zkušební dlaždice má 999 úseků (4 kB). Druh plotu OSM často neuvádí, pak je v datech 255.

Obrysy zkušební dlaždice jsem porovnal s ortofotem IPR (nálet 5.–10. 3. 2025): hranice sedí na ploty, chodníky a domy.

### Stromy

`node tools/build-garden-trees.mjs --dsm=<DSM_1m_voda.tif> --vfr=<soubor.zip> --roofs=<ipr-vysky> [--tiles=…]` → `public/data/garden-trees/`: poloha, výška a průměr koruny.

- Zdrojem je Digitální model povrchu 1 m IPR (CC BY 4.0, revize 24. 11. 2026, jeden soubor 1,8 GB). Od povrchu se odečte DMR 5G a vynechají budovy s okrajem 1,5 m; vrchol koruny je místní maximum od 3 m výšky.
- Popis zdroje uvádí jen vyhodnocení leteckých snímků, datum náletu ne. Podle názvů složek v metadatech rastru (`Jaro_DSM`, `DSM2026`) jde nejspíš o jarní snímky z roku 2026; koruny listnáčů proto mohou vyjít menší.
- Zkušební dlaždice má 1 291 stromů a vysokých keřů (6 kB), medián výšky je asi 5,6 m. Výřez jsem okem porovnal s letním i mimovegetačním ortofotem IPR a shoda je dobrá; podíl chybných stromů změřený není. Druh stromu zdroj nemá. Celá dnešní mapa by měla 142 931 stromů v 520 dlaždicích, asi 0,73 MB.
- Domluvený strop je 500 stromů navíc na dlaždici, soubor je proto seřazený od nejvyšších. Stromy z OSM do 3 m a stromy u domů vyřadí `gardenTrees()` až za běhu.

## Ve hře

- `src/world/gardens.ts`: `GardenFiles` čte soubor souběžně s dlaždicí. Když chybí nebo je poškozený, dlaždice se nakreslí jako dřív. Když nedorazí do 2 s, nakreslí se nejdřív bez zahrad, soubor se dál dočítá a zem se pak domaluje. Po 30 s bez dat nebo po chybě se stáhne ještě jednou, varování v konzoli přijde až po druhém neúspěchu.
- `groundPaint.ts` maluje zahrady do textury země pod plochy z OSM, ve všech kvalitách a bez geometrie. Každá zahrada má svůj odstín trávníku; zblízka přibude dlažba u domu, cestička od vrátek a záhony podél plotu. Rozmístění je odhad, v datech není.
- Nad 220 m výšky kamery se detailní textura nepřekresluje, zahrady proto maluje i přehledová textura (`gardenOverview()`). Barvu v obou určuje `gardenTint()`, při klesání se proto nemění. Přehled zahrad se stahuje až po startu hry a zem se domaluje po dílcích 512 px (`overviewGardens.ts`): worker mezi nimi pouští dlaždice, hlavní vlákno dílky nahrává, jen když nečeká nic jiného. Po výpadku se stahování opakuje (2–60 s, po návratu sítě hned), do té doby zůstane země z výšky bez zahrad. Když worker při malování dvakrát spadne, hra zahrady do konce běhu vynechá. Mapa v režimu God a náhradní podklad map (`terrain.overview.bitmap`) zahrady nemají.
- Barvu podle období řídí stejný shader jako u trávníků. V masce materiálů nemá trávník žádný materiál (`GROUND_MATERIAL.none`), proto na něm Ultra kreslí trávu a stébla; dlažba u domu a cestička mají `paving`, štěrkové dvorky `unpaved`.
- `gardenFences()` vrací odhad plotů po úsecích do 8 m `[x0, z0, x1, z1, výška, druh]`: jen na hranici s ulicí, sousedem nebo jinou plochou, ne po zdi domu, přes cestu ani vedle skutečného nebo živého plotu z OSM (`TileData.fences`, `hedges`); u ulice nechá vrátka v ose cestičky. `withGates()` udělá stejná vrátka i do skutečných plotů, OSM je kreslí v celku. **Kolize zatím zapojené nejsou.**

Na zkušební dlaždici je 6,7 km plotů z OSM a 9,5 km odhadu (bez OSM by odhad byl 14,8 km), výpočet trvá asi 0,05–0,09 s.

Měření 24. 12. 2026 (`209022fd7`, 4 vCPU, softwarové kreslení, střední kvalita): trojúhelníky a draw cally se zahradami i bez nich stejné (rozdíl nejvýš 2 tisíce a 2 draw cally), kreslení detailní textury zkušební dlaždice 61 ms místo 30 ms ve workeru.

Snímky: `tests/dev/garden-shots.mjs` (`--bez` = stejný kód bez zahrad), doba malování `tests/dev/ground-paint-time.mjs`.

## Zbývá

- sázení stromů ze souboru `garden-trees` (data a `gardenTrees()` jsou hotové)
- ploty a stromy pro celou mapu (data i kreslení)
