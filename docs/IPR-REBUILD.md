# Přestavba světa a vazby IPR

Část #582 a #221. **Platný otisk pipeline nestačí.** Po posunu jediného testovacího vstupu do metra prošla kontrola #509 se stejným otiskem, přesto už pro nový `base.bin` neplatil součet v `osm-links.json`. Nový test kontroluje i konkrétní soubory a výšky. Jde o kontrolu před vydáním: [načítání mostu](../src/data/ipr3dBridge.ts) při neshodě základu a [načítání střech](../src/data/ipr3d.ts) při neshodě dlaždice příslušný doplněk odmítnou.

Z kořene repozitáře s nainstalovanými závislostmi podle zámku (ověřeno s Node 18.19.1):

```sh
node tests/offline/ipr-rebuild.mjs
npm test -- tests/unit/ipr-rebuild.test.mjs tests/unit/pipeline-hash.test.ts
```

První příkaz vypíše výšky a SHA-256, při neshodě skončí chybou. Vitest spouští tytéž dvě kontroly. Bez sítě, archivů a `data-raw/`. Soubory v checkoutu skript jen čte, dočasné výstupy po běhu odstraní. Níže jsou výsledky nad podklady revize `3b00b492` (12. 12. 2026).

## Syntetická zkouška přestavby

Dva nezávislé kořeny A a B obsahují kopie modulů, odkaz na nainstalované balíčky a **vlastní** vstupy na stejných relativních cestách. To je důležité: [otisk #509](../tools/lib/pipelineHash.mjs) zahrnuje i cestu a nepočítá soubory za hranicí kořene. Pouhé předání `--terrain=/tmp/…` převodníku z checkoutu by tedy tento vstup neověřilo. Povrchy mají prázdný testovací seznam. Z [umělého výřezu](../tests/fixtures/pipeline/make-fixture.mjs) používáme jen budovu 1001 s doplněným testovacím klíčem, vodu 1007, jez 1026, vstup 5023, dva úseky řeky a ASCII mřížku. Nejde o skutečné identifikátory ani měření Prahy.

1. Začít s prázdným výstupem. První `build-world.mjs` potřebuje pro otisk explicitní počáteční terén (zde rovina 185 m, 2 × 2 uzly). Z tohoto průchodu potřebujeme pro terén jen `world/base.bin` s vodou.
2. `build-terrain.mjs` z něj a z DEM vytvoří konečný `terrain.bin` a `river.json`. V tomto okamžiku **musí selhat** přepočet otisku světa. Proto `npm run data:build` spouští `build-world.mjs` po `build-terrain.mjs` ještě jednou; starý svět proti novému terénu je chyba, nikoli důkaz chyby vydaných dat.
3. Znovu spustit `build-world.mjs` se stejnými vstupy nad **konečným** terénem. Oba `base.bin` musí být bajtově shodné, jinak nelze druhý svět přijmout jako podklad už vytvořeného terénu. Povinně přepočítat `pipeline.json` včetně povrchů a terénu. Chybějící manifest znamená chybu; test ověřuje i jeho odstranění v B.
4. Teprve teď párovat IPR. Pro smyšlenou vodorovnou střechu ve 215 m používáme od prstence PolygonZ produkční [převod a párování](../tools/ipr-3d/pilot.mjs) (`prepareObjects`, `matchBuildings`, `acceptedObjects`), [ořez a kvantování](../tools/ipr-3d/tiles.mjs) a [dekodér hry](../src/data/ipr3dCodec.mjs). Test sám zapisuje jen potřebná pole dvou zkušebních katalogů. Nespouští celý import ZIP/DBF ani nenahrazuje jeho kontrolu původu.

Pro každý další pokus se B staví znovu do prázdného adresáře. Porovnáváme **seznam cest a SHA-256 každého souboru**, ne jen délky a počty. Kromě uvedených změn musí vše zůstat stejné.

| Vstup B proti A | Výška v detailu i LOD | Změněné soubory proti A | Proč neplatí stará vazba IPR |
|---|---:|---|---|
| Shoda; také návrat na závěr | 21,5 m | žádný z 12 | oba katalogy platí |
| Výška domu v OSM 21,5 → 22,5 m | 22,5 m | `world/{lod.bin,t_-1_0.bin}`, `ipr-3d/osm-links.json` | jiný otisk dlaždice světa |
| DEM nad 191 m zvýšen o 2 m | 21,5 m | `world/pipeline.json`, `terrain.bin`, `ipr-3d/manifest.json` | jiný terén |
| Vstup posunut o 0,0001° na východ | 21,5 m | pouze `world/base.bin`, `ipr-3d/osm-links.json` | jiný otisk základu při stejném otisku #509 |

Všechny tři nové světy projdou #509. Test jim předloží staré katalogy A, požaduje odmítnutí právě pro daný soubor a pak ověří opravenou dvojici. Vstupní výřez OSM není v otisku #509. Výškové datum se ani při změně souše nepohnulo, proto se nemění samotná dlaždice objektového modelu (SHA-256 `f0b0d801d80f36ae07d8b0a4c874777405aee431dceb6d1309b89e6c75aa6345`). Výška domu z OSM tuto geometrii neřídí.

**Když souhlasí i staré otisky IPR:** po změně výšek lze omylem přenést nový `pipeline.json`, ale ponechat starý detail spolu s jeho starými vazbami. Samotné otisky to přijmou. Totéž platí pro zapomenutý `lod.bin`, který IPR neotiskuje. Kóty střech z IPR ve `world/` nejsou (#1419): že je nemá detail ani LOD a že po doplnění za běhu sedí v obou, hlídá `tests/unit/buildingHeights.test.ts`.

Při skutečné přestavbě přenést [celý svět](WORLD-PIPELINE.md), ověřit finální terén a nad vydávaným světem znovu provést [import IPR](IPR-3D-IMPORT.md). Nepřepisovat samotné součty. `--out` u [převodníku IPR](../tools/build-ipr-3d.mjs) přesměruje výstup, nikoli čtení světa z `public/data/`.

## Vydané podklady: tři měření, šestnáct doložených kót

[Licenční přehled](../public/data/LICENSE-DATA.md) uvádí všech **16** doložených kót střech: původní **tři** obrysy z #495 a popisu odečtu, **osm** z #506 (z dvanácti návrhů čtyři odložil), **čtyři** z druhé dávky #512 a **jeden** z #1419. Výsledkem je [16 klíčů OSM](../tools/data/surveyed-building-roofs.json), nikoli šestnáct přepočtů tří měření. Tabulka uvádí výšky, které z kót spočítá hra (`applyRoofHeights`); v dlaždicích ani v `lod.bin` od #1419 nejsou.

| Výběr | OSM way | Kóta z rastru (m n. m.) | Odvozené h detail / LOD (m) |
|---|---:|---:|---:|
| #495 | 182671128 | 247,6 | 15,5 / 15,5 |
| #495 | 182671131 | 247,0 | 16,8 / 16,8 |
| #495 | 30657276 | 219,9 | 23,4 / 23,4 |
| #506 | 34686220 | 296,6 | 12,3 / 12,3 |
| #506 | 32119688 | 226,4 | 18,1 / 18,1 |
| #506 | 27852564 | 220,7 | 24,2 / 24,2 |
| #506 | 173673243 | 210,0 | 16,2 / 16,2 |
| #506 | 173673292 | 216,0 | 24,8 / 24,8 |
| #506 | 30787747 | 199,9 | 11,4 / 11,4 |
| #506 | 30765450 | 212,5 | 18,5 / 18,5 |
| #506 | 182671142 | 242,7 | 8,3 / 8,2 |
| #512 | 30619199 | 215,8 | 25,5 / 25,5 |
| #512 | 30825359 | 214,0 | 23,9 / 23,9 |
| #512 | 173673078 | 210,5 | 19,0 / 19,0 |
| #512 | 34114714 | 212,7 | 19,0 / 19,0 |
| #1419 | 27859034 | 213,7 | 21,9 / 21,9 |

Dům U Zlatého rohu (27859034) má v OSM čtyři podlaží, automatický katalog ho proto nebral a dům zůstával na 14,2 m, vrcholem asi 8 m pod hřebenem sousedního domu U Minuty. Rastr pokrývá 349 z 351 m² obrysu. Kromě kóty nese i výšku střechy nad okapem 5,1 m (`roofRise`) z téhož rastru, odečet 23. 12. 2026.

Zdrojem je [rastr absolutních výšek](https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290) s kontrolou [relativních výšek](https://gs-pub.praha.eu/imgs/rest/services/d3m/relativni_vysky_budov/ImageServer), odečet 11. 12. 2026, datový podklad © IPR Praha, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). SHA-256 **katalogu**, nikoli vzdáleného rastru: `68ec00076ee1315e80c6e3d02c2bbce43a8b85a731c350151d0cf11b380e1643`. Měřeným podkladem jsou hodnoty rastru. Kóta `roofAsl` je 98. percentil (P98) platných pixelů uvnitř každého obrysu, ne přímé geodetické měření hřebene ani odhad z fotografie. Katalog se uplatní jen pro odpovídající cestu, RÚIAN a podlaží, bez platné metrické výšky, odsazení paty či značky části.

Test zpětně skládá `waterLevelAsl + max(vzorků relativního terénu ve vrcholech) + h`. Tolerance 0,051 m připouští zaokrouhlení na decimetry. Zjednodušení obrysu může změnit nejvyšší patu (Nerudova 34), proto se detail a LOD ověřují samostatně. Shoda všech 16 položek dokládá výsledek, nikoli rekonstrukci původních tagů z binárních dat.

## Vydaný objektový model je jiný zdroj

- Datový podklad © IPR Praha, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Budovy Praha 7‑1](https://www.arcgis.com/home/item.html?id=bd7430489e404729b49b1f549fc3a323), revize 17. 7. 2020, ZIP 20. 11. 2023, SHA-256 `27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f`. [Mosty](https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c), revize 10. 3. 2020, ZIP 17. 10. 2023, SHA-256 `c0ba787f95c445af95447f0841cb6b13f81c98f759d4fb58e44aa59c95d99f97`. Porovnáváme [připnuté údaje](../tools/ipr-3d/sources.mjs) s [manifestem](../public/data/ipr-3d/manifest.json), nikoli stažené archivy.
- Výšky vrcholů jsou vztažené k hladině 185,1 m. Finální `terrain.bin` (DMR 5G © ČÚZK, CC BY 4.0) má SHA-256 `28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02`. [Vazby na svět](../public/data/ipr-3d/osm-links.json): © přispěvatelé OpenStreetMap, snímek 1. 12. 2026, [ODbL 1.0](https://www.openstreetmap.org/copyright). SHA-256 `world/base.bin`: `f29da871923175f3924bd48aec841a95b27e6ff27b6e9f2a7034ce3dd8097fc7`.
- Kontrola přepočítává i otisk převodníku, čtyř zdrojových dlaždic světa a všech šesti vydaných dlaždic IPR. Ověřuje soubory pro [15 obrysů](../src/data/iprBuildingTiles.json) a [dvě části mostu](../src/data/iprBridgeTiles.json), včetně dekódování, slotů a existence cílových ID. Neověřuje nové kandidáty, načtení scény ani výkon. Není to plná přestavba Prahy z archivů.
