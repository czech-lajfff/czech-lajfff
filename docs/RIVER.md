# Vltava: úseky hladiny mezi jezy

Řeka ve hře nemá jednu hladinu, ale pět úseků oddělených jezy a plavebními komorami (#31). Počátek y = 0 zůstává hladina pod Staroměstským jezem (u Karlova mostu), ostatní úseky leží relativně k ní.

## Úseky v herní oblasti

Hladiny změřil `tools/build-terrain.mjs` z DMR 5G (ČÚZK, CC BY 4.0): 20. percentil výšek DMR 5G uvnitř úseku, jen v buňkách dál než 12 m od břehu nebo ostrova. DMR 5G má vodní plochy zarovnané na hladinu v době snímkování. Úroveň úseku se zaokrouhluje na 5 cm, datum na 0,1 m kvůli formátu `terrain.bin`.

| Úsek (po proudu) | Hladina ve hře | DMR 5G (m n. m.) |
|---|---|---|
| Modřanský jez – Šítkovský jez (Dvorecký most, Vyšehrad, Výtoň, Jiráskův most) | +2,45 m | 187,53 |
| Šítkovský jez – Staroměstský jez (Slovanský a Střelecký ostrov, Národní divadlo) | +1,15 m | 186,27 |
| Staroměstský jez – Helmovský jez (Karlův most, Čechův most, Štefánikův most) | 0 (datum 185,1 m n. m.) | 185,12 |
| Helmovský jez – jez Troja (Štvanice, Karlín, Libeň, Holešovice, Bubenečský plavební kanál) | −4,40 m | 180,72 |
| pod jezem Troja, zdrž Klecany (Troja, Podbaba) | −9,45 m | 175,63 |

## Kontrola proti úředním údajům

| Stupeň | Rozdíl hladin ve hře | Úředně | Zdroj |
|---|---|---|---|
| Šítkovský jez (ř. km 54,2), plavební komora Mánes | 1,30 m | 1,30 m | LAVDIS, plavební komora Praha-Mánes ([1373000008](https://lavdis.cz/en/waterways/locks/1373000008)) |
| plavební komora Smíchov (obchází Šítkovský i Staroměstský jez) | 2,45 m | 2,10 m | LAVDIS ([1373000007](https://lavdis.cz/en/waterways/locks/1373000007)) |
| Staroměstský jez (ř. km 53,1) | 1,15 m | 0,95 m | [Wikipedie: Staroměstský jez](https://cs.wikipedia.org/wiki/Starom%C4%9Bstsk%C3%BD_jez) |
| Helmovský jez (ř. km 51,2), plavební komora Štvanice | 4,40 m | 4,40 m | LAVDIS ([1373000006](https://lavdis.cz/en/waterways/locks/1373000006)), [Wikipedie: Helmovský jez](https://cs.wikipedia.org/wiki/Helmovsk%C3%BD_jez) |
| jez Troja (ř. km 45,58) | 5,05 m | 2,45 m | [Wikipedie: Zdymadlo Troja-Podbaba](https://cs.wikipedia.org/wiki/Zdymadlo_Troja-Podbaba) |
| plavební komory Podbaba (ř. km 43,25) | 5,05 m | 5,60 m (5,5 m) | LAVDIS ([1373000005](https://lavdis.cz/en/waterways/locks/1373000005)), Wikipedie |

Odchylky do 0,35 m jsou v mezích měření z DMR 5G (snímkování při jiném průtoku, vyhlazení). Úřední absolutní kóty normálních hladin se ve veřejných zdrojích dohledat nepodařilo, proto jsou hladiny měřené a úřední spády slouží ke kontrole (build je vypisuje).

## Mostovky a nízké lávky

Výška obecných mostních cest se odvozuje od hladiny pod cestou a výšek DMR 5G na březích. Mostovky na trase vyhlídkové plavby drží volný profil. Některé obnovené lávky mimo trasu leží níž, aby navazovaly na břeh.

Krátký pěší přístup končící v mapované vodě mimo trasu plavby může dostat plošinu se zábradlím a kolizní hranou. Plošina navazuje na konec nájezdu 1,1 m nad hladinou. Mapovaná schodiště mají stupně s převýšením nejvýše 8 cm. Zdálky zůstává viditelná souvislá deska pod nášlapy. Kontrola celé sítě je v `tests/offline/bridge-approaches.mjs`, chůzi tam a zpět kontroluje `tests/dev/bridge-approaches.mjs`.

Rovný profil mostu polní dráhy na Císařský ostrov vychází z původního podjezdu 5,10 m, čitelného na [fotografii ŠJů z roku 2009](https://commons.wikimedia.org/wiki/File:Star%C3%BD_most_na_C%C3%ADsa%C5%99sk%C3%BD_ostrov_(01).jpg) ([CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)). [Projekt Ředitelství vodních cest](https://www.rvccr.cz/admin-data/storage/get/210-vcap_1_2021.pdf#page=18) pro dnešní repliku uvádí zdvih mostovky o 2,35 m a druhé povodňové pole. Hra zobrazuje nízký historický profil.

## Zjednodušení a odhady

- **Pod jezem Troja** řeka v herní oblasti není vodorovná. DMR 5G ukazuje pokles z asi 179 m n. m. u jezu na 175,7 m n. m. zhruba 1 km po proudu, dál k Podbabě je hladina rovná (vzdutí jezu Klecany). Hra má celý úsek v jedné výšce podle rovné části, proto je rozdíl hladin u jezu Troja 5,05 m místo úředních 2,45 m. Na prvním kilometru pod jezem tak leží voda ve hře o 1–3 m níž než ve skutečnosti. **Odhad.**
- **Ručně zadané přepážky** (`manual` v `tools/data/vltava.json`) jsou tam, kde OSM nemá souvislou čáru přes vodu. Polohy jsou odečtené z mapy, takže jde o **odhad**:
  - propusti mezi částmi Šítkovského a Staroměstského jezu,
  - přítok Čertovky u Kampy a jez u Velkopřevorského mlýna (uzel OSM `waterway=weir` 4864226520),
  - celé jižní rameno u Štvanice (dvě plavební komory a malá vodní elektrárna) jedním řezem v ose prostředních vrat,
  - plavební komory Podbaba přes obě komory pod horními vraty (uzly OSM `lock_gate` 1764416289 a 1764416310).
- Smíchov, Mánes a obě komory na Štvanici mají vlastní hladinu a pohyblivá vrata. Výletní loď na Smíchově používá pražské hodiny; hráč neovládá postup komorování. Ostatní komory zůstávají statickými řezy. Rozměry, provozní okna, omezení dat a snímky viz plavební komory.
- Rybníky a tůně, které s řekou nesouvisí (Troja, Stromovka, botanická zahrada, nádrže ČOV v Bubenči, jezírko na Rohanském ostrově, parkové nádrže u Libeňského přístavu a Botič ve Folimance), se nehloubí. Kreslí se ve vlastní výšce (medián terénu na břehu + 0,25 m) a nejsou fyzické.

## Data a pipeline

- `tools/fetch-osm-water.mjs` (`npm run data:water`) stáhne z OSM jezy, hráze, vrata komor a plavební komory (`waterway=weir|dam|lock_gate`, `lock=yes`) do `data-raw/osm-water.json`. Novější `fetch-osm.mjs` je stahuje i do `osm.json`, které build použije jako zálohu.
- `tools/data/vltava.json` je katalog úseků (semínka v řece, pořadí po proudu, `datum`) a řezů (cesty OSM, ruční přepážky, úřední spády se zdroji). Úsek `sitkov` má druhé semínko v Čertovce (50,0836; 14,4070): její jižní část nad jezem u Velkopřevorského mlýna (`up: sitkov`, `down: staromestsky`) má stejnou hladinu jako Vltava nad Staroměstským jezem, zatímco severní část pod jezem patří do `staromestsky`. Úzký cíp OSM plochy Vltavy u Kunratického potoka (plocha 26327057, buňky x ≈ -1062, z ≈ 5775) leží na suchém břehu s terénem 3,9–5,8 m (tedy 1,45–3,35 m nad hladinou modřan +2,45 m), proto zůstává mimo úseky i kolizi řeky.
- `tools/build-terrain.mjs` rastruje vodní plochy z `world/base.bin` do mřížky 4 m, vypálí řezy jako bariéry a vyplní úseky ze semínek (`src/world/riverPools.mjs`, sdílené se hrou). Pokud se dva úseky propojí, build skončí chybou s místem průsaku. Potom změří hladiny, vyhloubí koryto 3 m pod hladinou úseku a zarovná nábřeží na 0,6–4 m nad nejvyšší hladinou v okolí. Hráz mezi úseky užší než buňka mřížky (kanál vedle řeky pod jezem Troja) dostane práh 0,3 m pod horní hladinou. Výstupem jsou `public/data/terrain.bin`, `public/data/river.json` (řezy a semínka z OSM, ODbL) a `public/data/river-levels.json` (hladiny a datum z DMR 5G, CC BY 4.0). Výšky do `river.json` nepatří; oba soubory zapisuje a čte `tools/lib/river-files.mjs`, spojení `joinRiver` je v `riverPools.mjs`.
- Hra (`src/world/river.ts`) spočítá z `river.json` stejný rastr úseků. `riverLoad.ts` stahuje oba soubory souběžně, a když jeden chybí nebo si neodpovídají, platí jedna hladina v y = 0. `Collision.groundAt` vrací hladinu úseku (`level`), a podle ní plavou hráč, lodě, přívozy a závod člunů. Kamera nad řekou nezajede pod hladinu a pilíře i desky mostů se řídí hladinou pod mostem. Mesh vody je jeden (jeden draw call): trojúhelníky se rozříznou podél jezů, každý kus dostane hladinu svého úseku a u jezů je přepad s pěnou, u vrat komor stěna.
- Malé loďky (veslice, šlapadlo, prkno, motorový člun) nezajedou do přepadu ani přídí: pás od 0,3 m nad hranou jezu po 0,8 m pod patou přepadu platí v `src/vehicles/weirStop.ts` za mělčinu, takže loď zůstane celá na horní, nebo dolní hladině a dá se vycouvat. Když povodeň hladiny srovná, pás neplatí, a v plavební komoře s rejdou neplatí nikdy (konec řezu Šítkovského jezu do Mánesa zasahuje). Pěna v `Environment.ts` tvoří u hrany jen prameny, u paty úzký pás a po proudu se trhá (test `tests/unit/weirStop.test.ts`). Řezy téhož jezu, které na sebe navazují, se kreslí jako jedna čára (`weirLines`) a v lomech mají sousední díly společný roh, takže se plochy přepadu nekříží; rastr úseků a dělení hladiny zůstávají podle `cutLine`.
- Test: `tests/unit/river.test.ts`, `tests/unit/pipeline.test.ts` (fixture s jezem), `tests/unit/data.test.ts` a v prohlížeči `tests/dev/river.mjs`.

Mesh vody má po změně 10 411 trojúhelníků místo 7 216 (rozřezání a přepady). Draw cally se nezměnily (Karlův most 85 → 86 ± šum, letecký pohled 107 → 106, Troja 80 → 80).

## Snímky

Příčné řezy terénem (oranžově před, s jednou hladinou y = 0; modře po, s úseky mezi jezy). V Troji ležela voda o 9,5 m výš než skutečná hladina, tedy nad okolní nivou, a nábřeží se zvedalo jako hráz. U Podbaby se nádrže ČOV hloubily jako řeka:




Podbaba před a po (`tests/dev/river.mjs`): nádrže ČOV se dřív hloubily jako řeka a nábřeží bylo zvednuté jako hráz.

| Před | Po |
|---|---|
|  |  |

Jezy: Helmovský jez od Štvanice, Staroměstský jez od Karlova mostu a jez Troja z dolní vody.





## Dno a zdi propustí u jezů

Pipeline zvedá uzly dolní vody vedle horní skoro k horní hladině, aby držela hráz užší než buňka mřížky. Podél jezů po tom zůstaly osamělé hromady nad hladinou. `sinkWeirHumps` (`src/world/weirWalls.ts`) je při startu vrátí pod vodu, vydaná data se nemění. Úzké díry ve vodní ploše, které leží v jezu (vorové propusti Staroměstského a Šítkovského jezu, jez Troja), kreslí `RiverLocks` podle obrysu z OSM (`weirWallMesh.ts`, kámen a materiál má společný s nábřežím). Vorová propust má na každé straně tři části, jak je ukazují fotografie Šítkovského a Staroměstského jezu na Wikimedia Commons: širší hlavu z kvádrů u jezu, nižší zeď po proudu a proti proudu svodidlo z klád. Hranice částí dávají příčné zuby obrysu, pilíře jezu Troja je nemají a jsou z jednoho kusu. Výšky jsou odhad z fotografií, změřené údaje se nenašly: hlava 1,15 m nad horní vodou, zeď 1,55 m nad dolní, její snížený konec 0,95 m.

## Koryto Čertovky u Kampy

Výškopis má uzly po 10 m, takže dno ramene širokého 5–15 m přecházelo do břehu šikmo: část dlažby ležela pod hladinou a jinde z koryta trčely hromádky. `src/world/canal.ts` to upravuje při načtení, `terrain.bin` se nemění:

- uzly v korytě a do 9,5 m od něj dostanou výšku okolního břehu (`raiseBanks` ve `WorldStream`, než výšky odejdou workeru),
- břehový uzel (−860; −10) mezi ústím a Vltavou klesne z 3,3 na 1,6 m (`MOUTH_NODES`): s protějším rohem dělal sedlo a loď měla volných jen 1,7 m, teď 5,6 m,
- šest uzlů u ústí se zvedne, protože nesly výšku dna a břeh za korunou zdi ležel pod hladinou,
- voda je jen uvnitř obrysu z OSM (`RiverMask.exact`), ne v buňkách masky po 4 m,
- uvnitř obrysu se terén nekreslí (`Terrain.setCanal`); dno 2,2 m pod hladinou, kamenné zdi a krycí desky kreslí `canalMesh.ts` jedním draw callem,
- `Terrain.heightAt` vrací v korytě dno; worker počítá jen s terénem se zvednutými břehy,
- střechy domů a hladiny ploch z mapy se počítají z původních výšek (`groundBefore`),
- z vody vede osm žebříků (`canalLadders`), svislou zeď plavec jinak nepřeleze.

Jižně od z = 430 patří do úpravy jen Čertovka, východní břeh Kampy je už nábřeží Vltavy. Test: `tests/unit/canal.test.ts`.

Slalomová dráha v Troji je v OSM samostatná vodní plocha, oddělená od řeky pruhem souše širokým kolem čtyř metrů. Mřížka terénu ho nezachytí a v hladině zůstávala modrá díra. `dividers` ve `weirWalls.ts` tam staví betonovou zeď: hledá místa u jezu, kde má menší vodní plocha břeh do 4,2 m od řeky v délce aspoň 20 m. Koruna je 0,6 m nad vyšší z obou hladin (odhad) a za jezem plynule klesá.

Když jez končí do 5 m od konce jiného a jeho čára ho nedosáhne, `cutLine` konec přesune na něj. Hrany přepadu Staroměstského jezu tak navazují bez mezery.

Dlouhé dělicí zdi mezi plavebním kanálem a řekou (na Kampě od Staroměstského jezu ke Smíchovu, u Helmovského jezu) jsou v OSM úzké ostrovy. `lockWalls` ve `weirWalls.ts` z nich staví zeď metr nad vyšší z hladin po stranách; bez ní by v hladině zůstal pruh dna.
