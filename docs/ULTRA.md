# Úroveň grafiky Ultra

Ultra je navržená pro počítače se samostatnou grafickou kartou, výchozí je ale pro všechny. Nízká, střední a vysoká úroveň kreslí stejně jako dřív a jejich
rozpočty z `CLAUDE.md` platí beze změny. Všechno nové pro Ultra se proto stahuje a počítá jen v ní.

## Jak poznat Ultra

- `isUltra(settings)` ze `src/settings/Settings.ts`. **Nezjišťuj ji podle `settings.quality === 'ultra'`**: hráč může
  Ultra upravit (třeba vypnout stíny), úroveň je pak `custom`, ale položka `ultraEffects` zůstává zapnutá.
- `ultraMode.active` ze `src/render/ultraMode.ts`, když nemáš po ruce `Game` ani nastavení.
- V prohlížeči `?quality=ultra`. V nabídce *Nastavení → Grafika → Kvalita*, samotné efekty přepíná *Efekty Ultra*.

Ultra je výchozí pro každého, kdo si kvalitu ještě nevybral, i na telefonu (`initialQuality` v `Settings.ts`). Výjimky:

- Softwarové vykreslování (`isSoftwareGpu`) začíná na nízké úrovni.
- Automatický prohlížeč (`navigator.webdriver`) bere úroveň podle `detectQuality`; testy a rozpočty ji mají zadávat přes
  `?quality=`.
- Uložená volba se nemění (`qualityChosen`). Záznam z doby před touto změnou se bere jako volba vždy, i když v něm
  člověk změnil třeba jen hlasitost: tehdejší úroveň se ukládala spolu s ostatním nastavením a poznat to nejde.

Start a náhlý konec hlídá `src/settings/startGuard.ts`. Úroveň platí za ověřenou po deseti sekundách kreslení, u Ultra až se
staženými daty. Když stránka předtím spadne nebo prohlížeč zahodí grafický kontext, začne příští spuštění níž (`saferLevel`).

- **Náhlý konec v Ultra** se pozná i po ověření: značka běhu zůstává, dokud člověk stránku nezavře nebo neskryje. Příští
  spuštění jde o jednu úroveň níž a nabídne „Vrátit Ultra“. Uložená volba se nemění a výchozí zůstává Ultra.
- **Druhý pád v Ultra do 7 dnů** nižší úroveň podrží, dokud člověk grafiku sám nezmění (`nextStart`, klíč `prague-life-falls`).
  Padá-li i náhrada, jde se ještě níž.
- **Lehčí úrovně:** výchozí úroveň se po nedokončeném startu sníží natrvalo, vlastní volba jen pro jedno spuštění.
- **Víc karet** (`startRuns.ts`): každá má vlastní značku a zámek Web Locks. Zámek zmizí s procesem stránky, takže značka bez
  zámku patří běhu, který skončil. Bez Web Locks se počítají jen zapsaná selhání, ne náhlý konec.

`?quality=` a automatický prohlížeč pojistku vypínají.
Při pokračujícím nízkém FPS se dál nabízí nižší úroveň.

## Jak přidat data nebo modely jen pro Ultra

Přihlas doplněk. `load` se poprvé zavolá až při zapnutí Ultra, při chybě se po prodlevě zopakuje.

```ts
import { ultraMode } from '../render/ultraMode';

ultraMode.register({
  name: 'fasády',
  part: 'facades',                            // prvek z src/settings/graphicsParts.ts, který doplněk vypíná
  load: () => import('./ultraFacades'),       // nebo fetch textury z public/textures/ultra/
  apply: (m) => m.install(buildings),         // po každém zapnutí Ultra
  remove: (m) => m.uninstall(buildings),      // po vypnutí se musí vrátit přesně původní vzhled
});
```

- Hra na data nečeká, běžný vzhled proto musí fungovat, dokud nedorazí, i když nedorazí vůbec.
- `apply` běží i za hry. Nový materiál předem přelož přes `game.renderer.compileAsync(objekt, game.camera, game.scene)`,
  jinak první snímek s ním zaškube. V Ultra se shadery samy přeloží pro HDR cíl (`SceneView`).
- Modul importuj dynamicky a statickým importem ho nikde netahej, jinak naroste i pro ostatní úrovně. Přidej ho do
  `lateModules` ve `vite.config.ts`, aby produkční build zkusil neúspěšné stažení znovu.
- Textury dávej do `public/textures/ultra/` a modely mimo `public/data` (jako `public/people-ultra/`), licenci do
  `public/data/LICENSE-DATA.md` (soubory v `public/data` musí mít navíc řádek v tabulce dat a atribuci v titulcích,
  hlídá to `licenseData.test.ts`).

Podrobné památky (stavebnice, sochy, povrchy, cena) popisuje [ULTRA-PAMATKY.md](ULTRA-PAMATKY.md).

## Režim Auto (30 FPS)

`src/core/autoQuality.ts` za běhu ubírá a vrací detaily, aby se drželo aspoň 30 FPS. Zapíná se v panelu FPS nebo v nastavení grafiky a uložené nastavení nemění: po vypnutí platí přesně to, co tam bylo. Okno trvá 1 s a hodnotí se 75. percentilem doby snímku, takže jednotlivé záseky nic neberou. Dvě okna nad 33,8 ms (nebo jedno nad 50 ms) uberou stupeň, 30 oken pod 27 ms ho vrátí, při velké rezervě (pod 22 ms) stačí 10 oken; po nepovedeném návratu se čekání zdvojnásobí. Nad 50 ms na snímek se ubírají dva stupně naráz, nad 100 ms tři. Na dostavbu vzdálených bloků se před měřením čeká nejvýš 8 s. Když procesor potřebuje na snímek přes 28 ms, ubírá se nejdřív to, co šetří procesor. Rozlišení se ubírá, jen když snímek čeká na kartu: procesor potřebuje nejvýš 28 ms, nebo je snímek o víc než 20 ms delší než jeho práce, a to dvě pomalá okna po sobě, takže jediný zásek obraz nerozmaže. Stupně (`AUTO_STEPS`): odrazy, zastínění koutů, rozlišení, lidé a auta, dohled, stíny, záře, vyhlazování, nižší rozlišení, stromy, rozlišení 0,5 a úplně nakonec, až nezbyde nic jiného, stíny (schovají se silou 0 a jejich průchod se nekreslí, shadery se nepřekládají). Stupeň, který by nic neubral, se přeskočí; se základem Nízká tak zbývá jen rozlišení. Modely, fasády a textury se za běhu nemění.

Na displeji omezeném na 30 Hz (úsporný režim telefonu) rychlé okno nikdy nevznikne. Po 120 oknech v řadě se snímkem od 32 ms a prací procesoru pod 20 ms proto Auto zkusí jeden stupeň vrátit; po marném pokusu se rozestup zdvojnásobuje (až šestnáctkrát), takže brzdí-li kolem 30 FPS karta, pokusy řídnou.

Mezi spuštěními si Auto pamatuje stupeň (klíč `prague-life-auto`, `src/core/autoMemory.ts`); po nové verzi nebo na jiném hardwaru začíná znovu. Když je na dně a 30 s pod 30 FPS, hned přejde na úsporný základ (a začne z něj i příště); nepomůže-li ani ten dalších 30 s, jednou nabídne Vysokou. Úsporný základ: jemné stíny, ulice, mraky, voda, stromy, tráva, lidé, auta a vozy MHD z Ultry se vypnou (po dalším spuštění se ani nenačtou) textura okolí z výšky má po dalším spuštění stranu 2048 místo nastavené a stínová mapa nejvýš 2048 místo 4096. Po třech bězích s velkou rezervou se zkusí zase plný základ. V úsporném základu, a když už Auto nemá co ubrat, se venkovní stíny kreslí jen každý druhý snímek a výška pod nohama chodců se neměří každý snímek a minimapa se překreslí nejvýš pětkrát za sekundu. Poslední stupeň stíny úplně schová a jejich průchod přestane kreslit. Uložené nastavení se nikdy nemění. Na slabém zařízení zatím nic z toho nikdo nezměřil.

## Vypínání po jednom

Každý prvek Ultra je v registru `ULTRA_PARTS` (`src/settings/graphicsParts.ts`): skupina, odhad ceny (0–3) a zda se změna
projeví až po chvíli. Názvy a vysvětlení jsou v `ui.ts` (`part.*`). Nastavení ukládá jen vypnuté prvky (`ultraOff`), nový
prvek je proto u každého s Ultra rovnou zapnutý. Doplněk se k prvku hlásí přes `part` v `register`, průchody obrazu
vynechává `UltraPipeline.setParts` a jinde se ptej `ultraMode.has('people')`. Vypnutý prvek se nestahuje. Ověření:
`tests/dev/ultra-parts.mjs` (každý prvek vypnout a zapnout) a `tests/dev/graphics-menu.mjs` (nabídka).

### Pomalé připojení

Pod 10 Mb/s (změřeno z toho, co se při startu opravdu stáhlo, `src/core/slowNetwork.ts`) nebo se zapnutým spořičem dat se do
úvodní obrazovky stáhne jen základ. `ultraMode.hold()` data doplňků podrží, `release()` je pak stahuje po jednom podle
`DEFER_ORDER` (země, fasády, postavy, památky …). Uvolní se 3 s po připravené úvodní obrazovce, nebo po první vteřině v simulaci.
Nový doplněk do `DEFER_ORDER` přidej s přibližnou velikostí, jinak přijde na řadu poslední. Postup ukazuje panel FPS, se spořičem dat
nabídne i nižší úroveň; sama se nepřepne. Benchmark neodkládá nic. Doplněk, který se stahuje déle než minutu, další nezdržuje.
Pojistka startu (`settings/startGuard.ts`) počítá Ultra za ověřenou až po stažení všech dat. `?defer=1` a `?defer=0` odklad
vynutí nebo vypnou; test `tests/dev/ultra-defer.mjs`, přepnutí za běhu u trhu `ultra-switch.mjs`, čas startu `cold-start.mjs --profiles=5mbps --defer=0|1`.

Automatické rozlišení a omezení FPS jsou v `src/core/framePacing.ts`; automatický prohlížeč rozlišení sám nemění.

## Jak se obraz skládá

`Game.view` (`src/render/SceneView.ts`) je jediné místo, kudy se kreslí hlavní pohled (město, interiér, metro, úvodní
obrazovka, fotostudio). **Nevolej `renderer.render(scene, camera)` přímo na plátno**, v Ultra by se objevil obraz bez
efektů. Mimo Ultra `view.render` jen zavolá `renderer.render`.

V Ultra kreslí `UltraPipeline.ts` (pro okno Š × V v pixelech plátna):

| Krok | Průchody | Cíl |
| --- | --- | --- |
| scéna | běžné draw cally, jednou | Š × V, RGBA16F, MSAA 4×, hloubka 24 bitů jako textura |
| zastínění koutů (GTAO, 2 řezy × 2 strany × 6 vzorků) | 1 | Š × V, RGBA16F |
| rozostření zastínění | 2 | Š × V, RGBA16F |
| zastínění na scénu | 1 | Š × V, RGBA16F s mipmapami |
| zrcadlení na mokré zemi (nejvýš 48 kroků po hloubce, 5 půlení, na odraz 21 čtení obrazu a 21 čtení hloubky); jen když něco zrcadlí | 0–1 | Š × V, RGBA16F |
| vzduch: opar a paprsky Slunce (28 úseků paprsku, 2 stínové mapy); v poloviční velikosti, do cíle záře | 0–1 | Š/2 × V/2, RGBA16F |
| opar na obraz (váží čtyři poloviční výsledky podle vzdálenosti) | 1 | Š × V, RGBA16F |
| změřený jas obrazu pro přizpůsobení (48 vzorků z hrubé mipmapy) | 1 | 2 × 1 × 1, RGBA16F |
| záře (`UnrealBloomPass`: výběr světlých míst, 5 úrovní po 2 směrech, složení); výběr sdílí cíl s první úrovní | 12 | Š/2 až Š/32, RGBA16F |
| přičtení záře, ACES, sRGB, barevné ladění, jemný šum proti pruhům | 1 | plátno |

Celkem 21 průchodů navíc, za sucha 20. Při 1920 × 1080 zabírají cíle zhruba 325 MB: scéna s MSAA 4× asi 100 MB
barvy, 33 MB hloubky a 25 MB výsledku po sloučení, zbytek HDR obraz, zastínění a záře (spočteno z velikostí a formátů).
Čas GPU na samostatné kartě **změřený není**, vývojový počítač ani cloud ji nemají. `game.view.info` vypíše skutečné
velikosti cílů a počet průchodů.

Úspory, které obraz nemění: rozostření zastínění vynechá body dál než 600 m (zastínění končí na 420 m; ukázka `showAo`
rozostřuje všechno), opar bez přímého příspěvku (noc, plný déšť nebo sníh) nečte stínové mapy (až 28 čtení na bod)
a v interiérech a metru se nepočítá.

Zastínění počítá polohu i normály z hloubky. Scénu proto nekreslí podruhé a nezávisí na materiálech, `BatchedMesh`,
nočních variantách (`withNightVariant`) ani na náhradě `WEBGL_multi_draw`. three.js r188 má GTAO jen pro WebGPU,
průchod je proto vlastní. `renderer.info` obsahuje scénu a k ní jeden draw call za každý průchod efektů.

Zastínění ubírá jen světlo oblohy: `UltraWorld.ambient` je jas běžného povrchu v něm, a co je jasnější (Slunce, lampa,
okno), tomu kout skoro nevadí. Výškové rozdíly do několika centimetrů (obrubník, spára) a tenké prvky (zábradlí,
sloupek) stíní slabě. Zvlášť se počítá krátký kontaktní stín (do 0,7 m) pod nohama, koly a nádobami.

## Stíny Slunce

`UltraShadows.ts` přidává ke stínové mapě hry (180 × 180 m kolem hráče, 4096²) dvě další: podrobnou před kamerou
(40 × 40 m, 2048², texel 2 cm) a vzdálenou (640 × 640 m, 2048²). Podrobná se kreslí každý snímek, vzdálená jen po posunu
o 16 m, otočení Slunce o 0,12° nebo po 1,5 s. Obě patří světlům s nulovou silou, takže je kreslí a shaderům předává samo
three.js. Shader pozná Ultra podle `CASCADES` (`cityLighting.ts`): plynule přechází mezi mapami a okraj stínu rozšiřuje
podle toho, jak vysoko nad plochou je to, co stíní. Mřížky map se posouvají po celých texelech, okraje se při chůzi
nechvějí. Další světlo se stínem do venkovní scény nepřidávej, kaskády počítají se třemi mapami.

Tři mapy berou shaderům textury a řada karet jich dovolí jen 16. Nejvíc jich má noční terén, proto v Ultra počítá
odrazivost bez tabulky (`PLAIN_DFG` v `cityLighting.ts`) a má 15 textur.
Maska koryta Čertovky proto leží v alfě šumu země (`packCanal` v `canal.ts`), ne ve vlastní textuře; počet hlídá `ultra.mjs`.

Za pohybu je hlídá `ultra-shadow-motion.mjs`: 60 kroků chůze a 40 kroků otáčení ve dne i za nízkého Slunce, každý krok
nakreslený se starými a s posunutými mapami. Mapy se při tom posunou, vzdálená se překreslí v polovině kroků, a v obraze se
výrazně (o víc než 12 z 255) změní nejvýš 0,012 % bodů. Pootočení Slunce o 0,2° jich pro srovnání změní 0,4 až 1,2 %.
Měřeno se softwarovým kreslením a s postavami i auty mimo měření.

## Světlo, vzduch a ladění

- `ultraLight.ts` těsně před kreslením zesílí a oteplí Slunce, zjasní oblohu a přidá teplý odraz od osluněné země
  a fasád, aby ve stínu ulice zůstala vidět kresba asfaltu i barva laků. Stín je jen o málo chladnější než okolí. Po
  snímku světla vrátí, `Sky` a `Weather` o ničem neví. Pod mraky a v noci se úprava ztrácí.
- `ultraAir.ts` má tabulku podle výšky Slunce (noc, soumrak, nízké Slunce, dopoledne, poledne) a déšť: hustota oparu,
  síla paprsků, vyvážení bílé, kontrast, sytost a odstín stínů a světel. Interiéry a metro ladění nemají. Zapadající Slunce barví jen opar ve svém směru (`glow`) a to, na
  co svítí; vyvážení bílé se za soumraku drží u neutrální, jinak barva leží na celém obraze jako filtr.
- `fill` zjasní jen tmavé plochy (ve dne asi o čtvrtinu a řídí se nejsilnější složkou barvy, aby se nepřepálila sytá červená), aby asfalt ve stínu nesplýval se stínem pod auty.
- Lampy: `uLampK.z` je jen během kreslení Ultra 1. Světlo na zemi a zdech je pak teplejší, pod lampou výrazně jasnější
  a mezi lampami tmavší; kde se světla sčítají, nepřepálí se. V ostatních úrovních je nula a výpočet dává totéž co dřív.
- Přizpůsobení jasu: průchod `METER_FRAGMENT` změří jas celého obrazu a `eyeGain` ho dorovná jen zčásti, ve dne nejvýš 1,1×,
  v noci 1,12×. Za chůze trvá asi vteřinu, po přesunu se nastaví hned, dlaždice fotostudia ho nemění.
- Mraky: `DEEP_CLOUD_GLSL` v `city/clouds.ts` prochází 44 vrstev kupy a v každé hledá stín směrem ke Slunci. Základní vzor
  je společný s ostatními úrovněmi, takže velké mraky i jejich stíny leží na stejných místech. Prvek „Podrobné mraky“ (`uDeepClouds`) je vymění za ploché. Nad nimi jsou řasy, za deště potrhaná spodní vrstva.
  Hvězdy zhasnou už na měkkém okraji mraku. Osamělý mrak menší než asi 0,5 km² je řídký, nízký a má roztřepený okraj
  (`render/ultraClouds.ts`), jinak z vrcholků hladkého šumu vznikala bílá vejce. Velké mraky mají stejný základní šum jako dřív.
  Hladinu, podle které shader ostrůvek pozná, dostanou i nižší body do 4 bodů kolem něj; hranice v půlce měkkého okraje kreslila svislé čáry
  a tenký lem. Texturu připraví procesor jednou při zapnutí Ultra (v cloudu na 4 vCPU 40 až 85 ms).
  Ostrůvek se s velkým mrakem spojuje rychleji než bez této úpravy (na krok krytí 0,01 nejvýš asi 120–160 úrovní jasu z 255, dřív 70–80);
  krytí se o tolik při skutečném počasí změní nejrychleji asi za 40 sekund, běžně za minuty.
  Přímé světlo slábne podle toho, jak velká část kotouče Slunce nebo Měsíce je za nakresleným mrakem (`sunCover` v `render/ultraClouds.ts`,
  voláno z `Weather.ts` jednou za snímek): 24 míst kotouče, z každého paprsek celou výškou kupy se vzorcem shaderu, za snímek se přepočítá
  čtvrtina míst. Shader nečte nic navíc, na procesoru i3-10100T to trvá průměrně 11 až 25 µs. Od nakresleného krytí se na okrajích liší v 95 % míst nejvýš
  o 0,05. Ostatní úrovně a Ultra s vypnutými podrobnými mraky berou krytí z jednoho místa základny (`cloudDensity`) a pod oblačností 15 % světlo netlumí.
  Kotouč Slunce a Měsíce pod souvislou oblačností a v mlze zmizí, zůstane nejvýš světlejší skvrna.
  Přímé světlo se podle zakrytí ztratí celé (`directShare` v `ultraLight.ts`; ostatní úrovně nechávají 6 %), takže ani
  střecha, mokrá zem, lak a voda nemají odlesk Slunce, které není vidět.
- Záře lamp od 90 m neklesne pod velikost bodu obrazu a zesílí, aby na druhém břehu nebyl vidět jen odraz ve vodě.
- Hvězdy (`stars.ts`) jsou ve všech úrovních stejné: bod asi na jeden pixel, jasnost podle skutečného rozdělení hvězdných
  velikostí. Nad centrem jich je nad obzorem kolem 80, za městem stovky (`starLimit`); soumrak, Měsíc a opar u obzoru je ubírají.
- Zeleň pod lampami je ve všech úrovních tlumená: trávník i stébla přes `nightLawn.ts`, koruny (`trees.ts`, `treeShaders.ts`)
  berou světlo jen zespodu a nad svítidlem rychle tmavnou.

Srovnání před (vlevo) a po (vpravo) ráno, ve dne, večer, za soumraku, v noci a v dešti:
Václavské náměstí, Staroměstské náměstí,
nábřeží proti Slunci. Kamery `ultra-shots.mjs`.
Mraky, denní stín, soumrak a lampy, před a po: Václavské náměstí,
Staroměstské náměstí, auta ve stínu ulice
(`ultra-car-shots.mjs`), vánoční trh (`market-shots.mjs`).
Zřetelnější slunce a stín, teplý obzor za soumraku a klidnější stromy v noci, ve třech sloupcích (před novou oblohou,
s ní a po doladění dne): Václavské náměstí,
Staroměstské náměstí, auta a ulice,
Vltava (vzdálené lampy a déšť bez kotouče Slunce).

## Odlesky okolí

`SkyReflections.ts` kreslí malou náhradní scénu do krychlové mapy 256 × 256 (RGBA16F, 6 stran s mipmapami) a z ní
`PMREMGenerator` připraví úrovně podle drsnosti: obloha hry se svými mraky, kolem ní pás domů, zem a v noci lampy, rozsvícená
okna a výlohy. Město
se podruhé nekreslí. Mapa se obnoví jen při viditelné změně oblohy, nejvýš jednou za 4 s. Hra ji nasadí jako
`scene.environment`, takže v Ultra je v shaderech definované `USE_ENVMAP`:

- Vestavěné materiály `MeshStandardMaterial` z ní berou jen lesk (podle `roughness` a `metalness`). Rozptýlené světlo
  z ní `cityLighting.ts` vynechává, to už dává polokulové světlo. Matné povrchy (drsnost nad 0,75) z ní mají jen jas,
  ne barvu: z ulice je vidět úzký pruh oblohy a asfalt by jinak zmodral.
- Vlastní odraz piš jako `getIBLRadiance(geometryViewDir, normal, drsnost)` uvnitř `#ifdef USE_ENVMAP`. Mimo Ultra musí
  zůstat původní kód. Takhle jsou udělaná okna domů (`Buildings.ts`) a skla a laky aut (`carGeometry.ts`).
- Svislá skla ji při rozsvícených lampách čtou s drsností nejméně `uPaneRough` (`displaySpace.ts`). Lampy těsně nad hlavou
  jsou v mapě kvůli kapotám aut, v hladkém okně by z nich byl ostrý bílý kotouč.
- `MeshLambertMaterial` s vlastním shaderem bez proměnné `normal` musí vynechat `#include <envmap_fragment>`.

Kaluže a mokrá zem navíc zrcadlí to, co je v obraze (domy, stromy, auta, rozsvícená okna). Materiál zapíše do alfy
`−16 × podíl odrazu` a barvu vynásobí `1 − podíl odrazu`, průchod zrcadlení odraz doplní; co v obraze není, vezme z mapy
oblohy a z průměrné barvy domů v horní části obrazu (šest sloupců, `MIRROR_VERTEX` je počítá ve vrcholech, ať u krajů nejsou pruhy a nic neblikne). Kladná alfa znamená povrch bez zrcadlení, takže běžné, průhledné ani přičítané plochy nic měnit nemusí. Vltava má vlastní zrcadlo (viz *Vltava*).

- Průchod běží, jen když `SceneView.reflective` hlásí mokrou zem (`uWet` nad 0,001) nebo viditelné kluziště (`Game.ts`).
  **Nový povrch, který zapisuje zápornou alfu, tam musíš přidat**, jinak za sucha zčerná. Hlídá to `ultraTargets.test.ts`.
- `wetFresnel.ts` drží podíl odrazu podle sklonu pohledu. Stejný výraz musí použít materiál i průchod, z jejich poměru
  se pozná kaluž (ostré zrcadlo) od vlhkého povrchu (rozmazaný odraz).
- Vlhký povrch odraz protáhne svisle (`spread`, 21 vzorků, každý čte obraz i hloubku). Lampy a výlohy jsou ve hře slabší než ve skutečnosti,
  jejich odraz se proto zesiluje.
- Zásah do země se nepočítá, jinak by odraz při pohledu podél ulice zrnil. Místo pod autem nebo lavičkou neodráží oblohu.
- Za deště běží po kalužích a mokré zemi kroužky od kapek (`drops`, do 18 m od kamery).

Snímky mokrých ulic v repozitáři nejsou. Pořídí je `tests/dev/ultra-shots.mjs` (stavy `dest`, `noc-dest` a `po-desti`)
a pro ulici s auty `tests/dev/ultra-car-shots.mjs`.

Ladění v konzoli: `game.view.pipeline.tuning.showAo = true` ukáže samotné zastínění, `tuning.ao` je jeho síla a
`tuning.bloom = false` vypne záři, `tuning.air = 0` opar a `tuning.grade = false` barevné ladění.

## Vánoční trh

`src/city/ultra/`: strom s větvemi, ozdobami a žárovkami, stánky se čtyřmi druhy zboží, prodavači a zákazníci. Trh stojí ve
stejné sezóně jako v ostatních úrovních. Jeho světla platí v mapě lamp, jen když je vidět (`MarketSite.onShown`), lidé stojí
u stánků jen v otevírací době (`christmasMarketHours`). Textury dřeva a jehličí mají dohromady 640 kB ke stažení a v paměti
karty zhruba 21 MB (4 × 1024 × 1024 RGBA8 s mipmapami).

Trh se skládá za běhu, aby zapnutí Ultra a příchod na náměstí nezadrhly (`ultraMarket.ts`): geometrii počítá worker
(`marketWorker.ts`, čistý výpočet v `marketGeometry.ts`), `StepRunner` ji pak po krocích složí do scény, nahraje na kartu
(`render/uploadSteps.ts`) a přeloží shadery. V jednom snímku na to má 3 ms. Do té doby stojí běžný trh a vymění se najednou.
Vypnutí Ultra skládání zastaví a nové zapnutí na něj naváže.

Kroky s geometrií a buffery mají cíl nejvýš 8 ms. Velké buffery se nahrávají po 512 kB a po každých 2 MB se mimo hlavní
vlákno počká, až je karta zpracuje; bez toho stojí hlavní vlákno na plné frontě příkazů. Trh a dávka vozů mají společný
rozpočet `core/uploadBudget.ts`: dohromady nejvýš 2 MB bufferů za snímek, textura jde ve snímku sama. Trvají-li tři snímky po sobě déle než 100 ms
(softwarové vykreslení), smí jich být 16 MB a práce na nich desetinu snímku, jinak by přes 500 MB dat šlo na kartu čtvrt hodiny. Přijaté výjimky na softwarové
kartě: jednotlivé textury (naměřeno 19–30 ms) a překlad shaderů jednoho předmětu, dál se nedělí. Jednou při stavbě se navíc
čeká na výsledek překladu pomocného shaderu (tam 32–90 ms podle toho, co karta zrovna kreslí). Skutečná karta změřená není.

Mimo otevírací dobu mají boudy nízké úrovně zhasnuté okno v barvě prken a stánky od střední úrovně spuštěné okenice, prázdný pult a zhasnutý vnitřek, v Ultra i kruhové
občerstvení (`MarketSite.setOpen`). Řetězy na střechách, strom, pódium a betlém svítí dál. Zavřená podoba je v téže dávce a má
méně trojúhelníků než otevřená. U zavřeného stánku se ve všech úrovních ukáže dnešní otevírací doba a zítřejší otevření
(`city/marketNotice.ts`), jen jako text bez klávesy.

V otevírací době se před pultem přes E koupí to, co na něm je (`src/city/marketSale.ts`): svařené víno 100 Kč, punč 100 Kč, čaj 70 Kč, trdelník 120 Kč, klobása 180 Kč a jako poslední limonáda 70 Kč,
v Ultra i u kruhového občerstvení. Stánky s ozdobami neprodávají. Ceny jsou ze sezóny 2026 (Pražský deník 25. 11. 2026),
účinky stejné jako v interiérech. Svařák a klobásu potvrzují i další dva zdroje (ProSvět 26. 11., Around Prague 27. 11. 2026), trdelník, čaj a limonádu dokládá jen Pražský deník. Punč letošní ceník neuvádí, cena je z prosince 2025 (Novinky 20. 12. 2025).
Koupené jídlo a pití drží hráč v ruce ve všech úrovních (`city/HeldSnack.ts`, póza `player/snackPose.ts`): svařák, punč a čaj 10 minut, klobásu 7, trdelník
a limonádu 6 (odhad skutečné doby). Energie, výdrž a alkohol přibývají po soustech, nákup sám nepřidá nic. Běh, telefon, vozidlo i vstup do budovy jídlo
odloží a potom se v něm pokračuje. Obal nebo zbytek vezme koš na ulici, s nedojedeným jídlem se další nekoupí. Postup je v uložení (`snack`).
Věk se u svařáku neověřuje: hráč má vždy dospělé tělo (`PLAYER_BODIES`) a editor postavy (#1603) jiné nenabídne.

Od střední úrovně stojí 78 stánků na stejných místech jako v Ultra: patnáct kolem stromu a uličky (`marketLayout.ts`). Nízká má dál jen patnáct jednoduchých bud kolem stromu (`attractions/marketHut.ts`). Rozložení
vychází z plánku organizátora **z roku 2023**, který otiskla [CNN Prima News](https://cnn.iprima.cz/svarak-za-90-a-klobasa-za-150-podivejte-se-jak-budou-vypadat-trhy-na-staromestskem-namesti-419152):
dlouhé řady za Mariánským sloupem, řada u severozápadní hrany a řada mezi radnicí a stromem. Plánek je perspektivní kresba bez
měřítka, vzdálenosti jsou proto odhad a letošní rozmístění se může lišit. V Ultra má trh i pódium, kruhové
občerstvení a betlém (hlavní průchod nejvýš 2 568 tis. trojúhelníků a 238 draw callů v noci u občerstvení); vyhlídkový most
chybí. „Desítky stylových stánků“ uvádí [Prague.eu](https://prague.eu/cs/akce/vanocni-trhy-staromestske-namesti/).
Sedm stánků kolem stromu míří pultem k příchozím a tři mají za zády druhý stánek.

Ve střední a vysoké je kreslí `src/world/marketStalls.ts`: jedna dávka, do 26 m od kamery nejvýš 350 trojúhelníků na stánek (pult, police,
zboží, okenice, žárovky), dál nejvýš 60. Prkna kreslí shader, pod střechu nesněží. Stín vrhá zvláštní síť se 14 trojúhelníky
na stánek, která se v hlavním průchodu nekreslí. Žárovky
jsou kulaté body natočené ke kameře (jedno kreslení, jen u blízkých stánků). Vnitřek i dlažba před pultem jsou v noci teple
osvětlené, světlo jde stejnou mapou jako pouliční lampy. V otevírací době stojí do 40 m od hráče prodavači (bez stínů) a u pultů
nejvýš 32 zákazníků; o tolik méně chodců chodí po náměstí.

Kolize stánků a kmene platí ve všech úrovních, dokud trh stojí (`src/world/marketCollision.ts`); pódium, občerstvení
a betlém ji mají jen v Ultra (`MarketSite.ultra`). V Ultra má do 17 m od kamery stánek plný detail (29–41 tis. trojúhelníků), dál tytéž díly hrubší (8–12 tis.).

Hlavní průchod bez efektů, 22. 12. v poledne / v 19 h, 1280 × 720, softwarové kreslení (Mesa):

| Pohled | Ultra bez trhu | trh bez uliček | trh s uličkami |
| --- | --- | --- | --- |
| celé náměstí | 78 / 83 draw callů, 352 / 368 tis. trojúhelníků | 85 / 89, 1 115 / 1 132 tis. | 85 / 89, 1 439 / 1 452 tis. |
| u stromu | 83 / 87, 339 / 349 tis. | 89 / 94, 1 098 / 1 107 tis. | 169 / 192, 1 901 / 1 966 tis. |
| u pultu | 78 / 81, 400 / 405 tis. | 133 / 162, 1 145 / 1 248 tis. | 206 / 211, 2 150 / 2 125 tis. |
| v uličce | – | 98 / 100, 1 177 / 1 187 tis. | 192 / 208, 2 114 / 2 170 tis. |

Nejnáročnější jsou pohledy mezi lidmi: většinu draw callů navíc tvoří podrobné postavy zblízka (`UltraCrowd`), stánky jich
mají nejvýš 16. Ve vysoké úrovni má trh
s památkami na náměstí 8 draw callů a 34 195 trojúhelníků, stejně jako před změnou; celý pohled 81 draw callů a asi 357 tis.
trojúhelníků (kolísá podle chodců). Čas GPU na samostatné kartě změřený není. Snímky před a po:
`docs/screenshots/trh-ultra-namesti.jpg`, `trh-ultra-strom.jpg`, `trh-ultra-pult.jpg` (bez uliček) a
`trh-ultra-ulicky.jpg`, kamery `tests/dev/market-shots.mjs`.

## Mobiliář ulic

Doplněk `mobiliář ulic` (`src/city/ultra/ultraStreet.ts`, `streetDetail.ts`, `ultraFurniture.ts`) nahrazuje u kamery lavičky, koše,
sloupky, stojany na kola, pítka, reklamní sloupy, kontejnery, přístřešky, zahrádky kaváren, dopravní značky, semafory pro
chodce, označníky zastávek a stožáry lamp. Kusy stojí na stejných místech a stejně natočené, kolize, místa k sezení i světlo lamp
se nemění. Zářivky přístřešku navíc v noci osvětlí lavičku, dlažbu i jízdní řád: do 160 m od kamery přidají po dvou světlech do
stejné mapy osvětlení, kterou používají lampy (`addMapLights('ultra:pristresky')`), bez dalšího draw callu a jen v Ultra. Mobiliář a značky jsou podrobné do 48 m, přístřešky do 75 m, lampy do 60 m od kamery; dál kreslí běžnou podobu.
O každém kusu rozhoduje jeho vlastní systém (`StreetFurniture.setDetail`, `StreetLamps.setDetail`), takže se žádný nekreslí
dvakrát.

- **Trojúhelníky kusu**: lavička 5,3 tisíce, stolek kavárny se židlemi 7,2, truhlík 5,8, stojan na kola 5,0, historická lampa 4,3,
  kontejnery 3,5, přístřešek 2,8, koš 2,2, sloupek 1,0, značky 1,0–3,9 tisíce. Všechny modely mají dohromady 5,4 MB geometrie.
- **Draw cally**: jeden na druh v dosahu (instance), sklo přístřešků zvlášť, ve stínech další.
- **Textury** žádné navíc, dřevo sdílí s vánočním trhem (`ultraTextures.ts`).
- Kov a lak zrcadlí okolí mapou odlesků, povrchy mají nerovnoměrné opotřebení (`worn` v `ultraMaterials.ts`).

| Pohled na | před: draw cally / trojúhelníky | po: draw cally / trojúhelníky |
| --- | --- | --- |
| lavičky, den | 125 / 584 tisíc | 128 / 690 tisíc |
| zahrádku kavárny, den | 93 / 440 tisíc | 95 / 580 tisíc |
| sloupky, den | 81 / 360 tisíc | 97 / 559 tisíc |
| pítko, noc | 90 / 431 tisíc | 105 / 645 tisíc |
| přístřešek, noc | 86 / 430 tisíc | 90 / 467 tisíc |

Hlavní průchod v Ultra, 1280×720. Ve vysoké úrovni mají všechny kusy před úpravou i po ní shodné draw cally a trojúhelníky (den,
noc, déšť). Čas GPU změřený není, snímky vznikly softwarovým kreslením. Snímky před a po ze stejných kamer: `mobiliar-ultra-den.jpg`,
`mobiliar-ultra-noc.jpg`, `mobiliar-ultra-dest.jpg` a světlo zářivek `mobiliar-ultra-pristresek.jpg` ve složce `screenshots`,
skript `tests/dev/object-shots.mjs`.

### Brána maratonu

`src/attractions/marathonGate.ts` staví závodní bránu ve všech úrovních: příhradové sloupy se závažím, plachtu START / CÍL, hodiny
s časem od výstřelu, koberec s časomírou a kovové zábrany. Ultra (prvek `street`) má hustší příhradu, vypínací lanka v okách,
zvlněnou plachtu a kov s odlesky, asi 11 tisíc trojúhelníků a 4 draw cally, zábrana 0,4 tisíce. Ostatní úrovně mají 0,9 tisíce a 3 draw cally, zábrana 38 trojúhelníků.
Od 75 m má každá úroveň zábrany hrubší.
Při přepnutí úrovně se místa závodu postaví znovu. Snímky: `tests/dev/marathon-gate.mjs`, cena
pohledů proti mainu: `tests/dev/marathon-budget.mjs`.

## Místnosti

`src/interiors/ultra/`: hospoda, restaurace, kavárna, obchod, lékárna, bufet, hotelová hala a banka dostanou
v Ultra podrobnou podobu. Zboží v regálech je z obecných krabic, lahví, plechovek, sklenic a sáčků bez značek (`roomShops.ts`).
Podrobný je i vlastní byt a pokoje hotelů, hostelu, penzionu, botelu a apartmánu (`roomHome.ts`): postele s přehozem, skříně, koupelna,
kuchyň, parkety a denní světlo z okna v severní zdi. Modul se stáhne až při prvním vstupu a textury
dřeva sdílí s mobiliářem. Lampy v místnosti opravdu svítí, stropní světlo vrhá stín a mapa odlesků vznikne přímo v dané místnosti
(`PMREMGenerator.fromScene`), takže se v pípě, skle i podlaze zrcadlí okolní vybavení. Kolize, místa hostů, obsluhu a nabídku
řeší dál `Interiors.ts`; test hlídá, že podrobné vybavení nepřesahuje kolizi běžné místnosti.

| Pohled od dveří ve dne | před: draw cally / trojúhelníky | po: draw cally / trojúhelníky |
| --- | --- | --- |
| hospoda | 107 / 419 tisíc | 111 / 638 tisíc |
| restaurace | 107 / 442 tisíc | 111 / 686 tisíc |
| kavárna | 99 / 393 tisíc | 103 / 576 tisíc |
| obchod | 58 / 219 tisíc | 62 / 753 tisíc |
| lékárna | 58 / 219 tisíc | 62 / 737 tisíc |
| bufet | 58 / 214 tisíc | 62 / 258 tisíc |
| hotelová hala | 34 / 123 tisíc | 38 / 205 tisíc |
| banka | 34 / 122 tisíc | 38 / 166 tisíc |
| vlastní byt | 2 / 1 tisíc | 6 / 70 tisíc |
| hotelový pokoj ★★★★ | 1 / 1 tisíc | 6 / 105 tisíc |
| hostel | 12 / 32 tisíc | 16 / 78 tisíc |

Většinu draw callů tvoří hosté. Hlavní průchod v Ultra, 1280×720, čas GPU změřený není. Vysoká úroveň má před úpravou i po ní
shodné draw cally a trojúhelníky. Snímky před a po: `screenshots/mistnosti-ultra-hospoda.jpg`,
`mistnosti-ultra-obchody.jpg` a `mistnosti-ultra-byt.jpg`, skript `tests/dev/room-shots.mjs`.

### Historické interiéry

Stejným způsobem se v Ultra obléknou i sály s vlastní scénou (háček `ultra` v `BuiltInterior`). Kolize, vstup, body interakce
a prohlídky zůstávají v běžném modulu, test každého sálu porovnává podrobné vybavení s jeho kolizemi.

| Místo | Modul | Co přibylo |
| --- | --- | --- |
| kostel | `roomChurch.ts` | trojlodí s křížovou klenbou, vitráže a jejich barevné stopy na podlaze, barokní oltář, varhany, křížová cesta |
| katedrála sv. Víta | `roomCathedral.ts` | arkáda, triforium, bazilikální okna, růžice, kvádrové zdivo, kaple s leštěnými kameny, křídlový oltář |
| muzeum | `roomMuseum.ts` | sál se světlíkem, vitríny s exponáty podle sbírky, velryba, kluzák, armilární sféra |
| divadlo a Rudolfinum | `roomTheatre.ts` | portál s oponou a kulisami, dvě patra lóží, křesla, křišťálový lustr; při představení hlediště zhasne |
| Klementinum | `roomLibrary.ts` | skříně s tisíci svazky, tordované sloupy, ochoz, glóby, malovaná klenba |
| Obecní dům | `roomMunicipal.ts` | síň s barevným světlíkem, lóžemi a varhanami, vestibul, kruhový sál s malovanou kopulí |
| Fantova hala | `roomFanta.ts` | žebrová kopule se štíty, sochy a štukový vlys, velká vitráž průčelí, kované zábradlí kolem otvoru, kavárna |
| Anežský klášter | `roomConvent.ts`, `courtWalls.ts`, `courtGarden.ts`, `conventPanels.ts`, `conventLabels.ts`, `conventView.ts` | klenutý ambit s dvojicemi lomených oken a čtyřlistem, rajský dvůr se starým ovocným stromem podle ročního období, prázdný kostel s čirými okny a náhrobkem Václava I., reprodukce gotických desek a skeny sádrových odlitků soch (CC0) |

V klášteře mají okna tři různé části, proto denní světlo počítá vlastní funkce `zoneDay` (parametr `zone` v `roomObjectMaterial`):
dvůr je pod širým nebem, do ambitu a kostela svítí jen jejich okna a sluneční skvrny mají přesný tvar kružeb. `zoneWall` kreslí
v ambitu několik malých míst s opadanou omítkou, `zoneCover` barvu trávy a sníh na dvoře ze stejných proměnných jako venku.
Zdi dvora (okna, opěráky, okénka patra, okap, střecha) jsou v `courtWalls.ts`, zem, strom, keře a břečťan v `courtGarden.ts`. Strom
používá kostru druhu `ovocny` z Ultra zeleně, sníženou a rozloženou do šířky; listy, květy, plody a stín koruny se řídí datem.
Listy a květy jsou prohnuté karty s obrysem v atlasu 1024 × 512, který `courtLeaves.ts` nakreslí při vstupu (nic se nestahuje), a prosvítá jimi
slunce; kreslí se jedním draw callem navíc. Bílé plátky odrazí jen polovinu světla (`PETAL_SUN`) a část propustí z rubu (`PETAL_THROUGH`),
aby se na slunci nepřepálily a ve stínu nezešedly; za dne od 2 do 6 m plynule zesvětlají (`PETAL_FAR`), takže strom z dálky září bíle. Kůra má reliéf
počítaný v shaderu z UV podél větve (`relief` v `RoomZone`), z dálky zmizí. Na dvůr
svítí strmější slunce než do ambitu, jinak by ho střechy nechaly skoro celý ve stínu. Kartičky u obrazů kreslí `conventLabels.ts` v jazyce hry.
Desky a sochy (2,6 MB) se stáhnou až při vstupu do kláštera; zdroje jsou v `tools/ultra-convent/zdroje.json`. Ambit, kostel
a galerie se kreslí samostatně podle toho, co je z místa vidět průchody (`conventSeen`): předsálí v červnu 442 tis. a v prosinci
393 tis. trojúhelníků, rameno ambitu 353 a 305 tis., galerie 134 tis. (spočítáno z geometrie, bez stínového průchodu). Lamp zůstává všech deset,
povrch v každém bodě počítá jen ty, které na něj dosáhnou. Ve hře i s lidmi to před
úpravou dvora bylo 426 tis. a 34 draw callů v předsálí, 363 tis. a 34 v ambitu, 228 tis. a 8 v kostele, 233 tis. a 29 v galerii; místnost se na hlavním
vlákně staví 0,4–0,7 s (cloud, 4 vCPU). Čas GPU na skutečné kartě zatím chybí.

Z čeho jednotlivé části kláštera vycházejí. Fotografie sloužily jen k ověření podoby, do hry se z nich nic nepřevzalo.

| Část | Doložené | Odhad nebo úprava pro hru |
| --- | --- | --- |
| půdorys | pořadí ambit, kostel sv. Františka a galerie podle plánu areálu Národní galerie | rozměry a počet oken určuje místnost společná všem úrovním |
| okna ambitu | dva lomené otvory a čtyřlist v kruhu, rozevřené ostění, tmavá mříž ([2009 uvnitř][k1], [2009 ze dvora][k2], [2007][k3]) | rozměry |
| zdi dvora | cihlové a kamenné opěráky, římsa, okénka patra, podbití s krokvemi, žlab, prejzy a vikýře ([2007][k3], [2009][k2]), okno s cihlovým ostěním a holá hlína pod stromem ([2018][k4]) | která strana má které opěráky, výška okapu |
| zem a zeleň dvora | nízký rozložitý strom se žlutozelenými plody, nízký kruhový kamenný prstenec, trávník se žlábkem, drobná dlažba, plůtek pod okny, stálezelené keře a břečťan ([2007][k3], [2009][k2], [2018][k4]) | přesné rozestavění; druh uvádí jen autor cestopisu jako jabloň; k čemu prstenec slouží, zdroj neříká, hlína v něm je odhad; stav po roce 2018 a zimní podoba |
| klenba ambitu | bílá pole, kamenná žebra a konzoly ([2010][k5]) | vyšší klenba předsálí |
| dlažba ambitu | velké světlé desky ([2010][k5]) | střídání odstínů |
| odkryté zdivo ambitu | zdi z lomového kamene bez omítky ([2010][k5]) | jen několik malých míst, ve skutečnosti je odkrytá celá stěna |
| osvětlení ambitu | dvojice černých válcových reflektorů na zdi ([cestopis 2018][k4]) | počet, rozmístění a barva světla |
| kostel | prázdný prostor, vysoké dvojice oken s kruhem, přípory s hlavicemi, žebra, červená čtvercová dlažba s mřížkou podél zdí, výklenky a trojdílná sedilia, dvě miskovitá svítidla v závěru ([presbytář][k6], [klenba][k7]) | rovný závěr místo mnohobokého; celá místnost má podobu presbytáře, skutečná loď má dřevěný strop a zdi z kamene; další šestice svítidel |
| náhrobek Václava I. | kamenný rám a deska v rovině dlažby, tmavý pás s latinským nápisem a šest bodových svítidel ([presbytář][k6]) | rozměry asi 2,7 × 1,4 m podle dlaždic; písmo; věnec chybí |
| galerie | desky a sochy jsou reprodukce skutečných děl (`tools/ultra-convent/zdroje.json`) | místnost, výběr a rozmístění děl |

[k1]: https://commons.wikimedia.org/wiki/File:Anezka-okno.jpg
[k2]: https://commons.wikimedia.org/wiki/File:Anezka_dvur.jpg
[k3]: https://commons.wikimedia.org/wiki/File:Anezsky_klaster.jpg
[k4]: https://erikspragueblog.blogspot.com/2018/09/prague-blog-convent-of-st-agnes.html
[k5]: https://commons.wikimedia.org/wiki/File:Agneskloster_-_Kreuzgang.jpg
[k6]: https://commons.wikimedia.org/wiki/File:Anežský_klášter,_presbytář_kostela_sv._Františka,_hrob_Václava_I._(pohled_k_východu).jpg
[k7]: https://commons.wikimedia.org/wiki/File:Anežský_klášter,_presbytář_kostela_sv._Františka,_klenba_02.jpg

Kromě desek a soch kláštera jsou vitráže, malby a sochy vlastní obecné vzory; skutečná díla v oknech a na stropech hra nekopíruje.
Hlavní průchod Fantovy haly má v Ultra 4–6 draw callů a 508 tis. trojúhelníků (vysoká 2 a 13 tis.); výkon na samostatné
grafické kartě změřený není. Porovnání vysoké úrovně a Ultra: `screenshots/mistnosti-ultra-historie.jpg`. Vysoká úroveň se
proti mainu při stejném počasí nezměnila (shodné snímky, draw cally i trojúhelníky; liší se jen poloha chodících lidí).

## Stanice metra

Podrobné haly staví stavebnice `transit/ultra/stationShell.ts`. Které stanice ji mají, určuje `transit/metroHalls.ts`; ostatní
zůstávají běžné. Typ haly odpovídá skutečnosti, vzhled je vlastní: obklady, kámen, svítidla, grafika ani umělecká díla
nejsou kopie. Barvu linky má ta část přestupní stanice, kterou se právě jede. Modul haly i tunelu se stáhne až při první jízdě
metrem v Ultra; když se to za zatmavenou obrazovkou nestihne, jede se s běžnou stanicí a běžným tunelem.

| Stanice a linka | Typ haly ve hře | Skutečnost a zdroj |
| --- | --- | --- |
| Hlavní nádraží C | boční nástupiště (`side`) | hloubená, boční nástupiště; [Wikipedie, revize 26019275](https://cs.wikipedia.org/w/index.php?oldid=26019275) |
| Můstek A | trojlodní sloupová (`columns`) | ražená trojlodní, 24 párů sloupů; [Wikipedie, revize 25590349](https://cs.wikipedia.org/w/index.php?oldid=25590349) |
| Můstek B | trojlodní sloupová (`columns`) | trojlodní sloupová s převýšenou střední lodí; tamtéž |
| Muzeum A | trojlodní pilířová (`pillars`) | ražená trojlodní pilířová s prostupy; [Wikipedie, revize 25871115](https://cs.wikipedia.org/w/index.php?oldid=25871115) |
| Muzeum C | ostrovní nástupiště (`island`) | jedna velká hala bez sloupů, 10 m pod povrchem; tamtéž |
| Florenc B | trojlodní sloupová (`columns`) | trojlodní sloupová se zvýšenou střední lodí; [Wikipedie, revize 25442987](https://cs.wikipedia.org/w/index.php?oldid=25442987) |
| Florenc C | ostrovní nástupiště (`island`) | hloubená, bez pilířů, strop z prefabrikovaných nosníků; tamtéž |
| Staroměstská A | trojlodní pilířová (`pillars`) | ražená trojlodní, 8 párů prostupů; [Wikipedie, revize 23976366](https://cs.wikipedia.org/w/index.php?oldid=23976366) |
| Malostranská A | trojlodní pilířová (`pillars`) | ražená trojlodní, 4 páry prostupů; [Wikipedie, revize 25493346](https://cs.wikipedia.org/w/index.php?oldid=25493346) |
| Hradčanská A | trojlodní pilířová (`pillars`) | ražená trojlodní, 9 párů prostupů; [Wikipedie, revize 26499297](https://cs.wikipedia.org/w/index.php?oldid=26499297) |
| Náměstí Míru A | trojlodní pilířová (`pillars`) | ražená trojlodní, 7 párů prostupů; [Wikipedie, revize 25767661](https://cs.wikipedia.org/w/index.php?oldid=25767661) |
| Jiřího z Poděbrad A | trojlodní pilířová (`pillars`) | ražená pilířová, 7 párů prostupů; [Wikipedie, revize 26499334](https://cs.wikipedia.org/w/index.php?oldid=26499334) |
| Náměstí Republiky B | trojlodní pilířová (`pillars`) | ražená pilířová, 18 párů prostupů; [Wikipedie, revize 23784373](https://cs.wikipedia.org/w/index.php?oldid=23784373) |
| Národní třída B | trojlodní pilířová (`pillars`) | ražená pilířová, 15 párů prostupů; [Wikipedie, revize 25800518](https://cs.wikipedia.org/w/index.php?oldid=25800518) |
| Karlovo náměstí B | trojlodní pilířová (`pillars`) | ražená trojlodní pilířová; [Wikipedie, revize 24182949](https://cs.wikipedia.org/w/index.php?oldid=24182949) |
| Anděl B | trojlodní pilířová (`pillars`) | ražená pilířová, 27 párů prostupů; [Wikipedie, revize 25170847](https://cs.wikipedia.org/w/index.php?oldid=25170847) |
| Křižíkova B | trojlodní pilířová (`pillars`) | ražená trojlodní, 7 párů prostupů; [Wikipedie, revize 25511741](https://cs.wikipedia.org/w/index.php?oldid=25511741) |
| Vltavská C | ostrovní nástupiště (`island`) | hloubená, ostrovní nástupiště; [Wikipedie, revize 25374257](https://cs.wikipedia.org/w/index.php?oldid=25374257) |
| Nádraží Holešovice C | ostrovní nástupiště (`island`) | hloubená, ostrovní nástupiště; [Wikipedie, revize 26311031](https://cs.wikipedia.org/w/index.php?oldid=26311031) |

Scéna bez oblohy může průchodu zastínění koutů říct jas odraženého světla v `scene.userData.ambient` (`SceneView.ts`). Vůz
metra to dělá (`CABIN_AMBIENT`), takže světlé stěny a obličeje pod stropními světly kouty ztmaví méně a tmavé povrchy stejně.

Ostrovní nástupiště na lince C dokládá článek o Hlavním nádraží: sousední stanice ho na rozdíl od něj mají.
I. P. Pavlova C (ostrovní s šestibokými sloupy) a Vyšehrad C (nástupiště v mostě s okny) zůstávají běžné, dokud pro ně nebude
vlastní typ haly.
Z Wikipedie pocházejí jen údaje o typu haly, texty ani obrázky hra nepřebírá. Délka haly, počet sloupů a schody jsou
zjednodušené. Metro jezdí vpravo, ostrovní nástupiště tedy leží vlevo od vlaku a pohled z vozu tam v Ultra míří také.

Tunel (`transit/ultra/tunnel.ts`) je při každé jízdě v Ultra tmavý: na stěnách střídavě vlevo a vpravo svítí po 11 m
malá svítidla, jejich světlo na ostění počítá shader. Bodová světla tubusu ve scéně nejsou, dřív přepalovala cestující
i stěny vozu. V oknech se odráží osvětlený vůz: zrcadlový obraz (960 × 540) se vykreslí čtyřikrát během prvních 2,4 s
jízdy, potom ho kreslí jedna plocha za okny (1 draw call). Cestující i čekající závisí na trase a dvouminutovém intervalu
(`rideSeed`), oblečení na teplotě a měsíci jako na ulici. Mezi vlaky se liší i počet cestujících, ne jen lidé: `rideFill`
bere ze semínka výkyv 0,75–1,25×. Ve voze metra jsou podrobní všichni (nejvýš 32). V tramvaji, autobusu a vlaku mají cestující hráčova vozu přednost před
chodci venku, podrobných postav je pak nejvýš 52: 44 ve voze a 8 nejbližších venku.
Připraví se všichni najednou za zatmavenou obrazovkou (`PeopleRenderer.settle`, nejvýš 2,5 s, jízda zatím stojí); kdo se
nestihne, objeví se přechodem 0,25 s podle času, ne podle vzdálenosti. Po ustálení se každý kreslí jen v jedné úrovni
(test `ultraRiders.test.ts`). Ruce sedících leží na stehnech, v klíně, na tašce nebo drží telefon, stojící se u tyče
chytí (`people/ultra/ultraRiders.ts`). Video konce jízdy: `tests/dev/metro-video.mjs`. Jednoduché postavy mají v Ultra tvarovanou ruku místo kvádru. Snímky z prosince `screenshots/metro-ultra-tunel.jpg` (odjezd, tunel, nástupiště, příjezd). Z vozu v prosinci:
Muzeum A 298 / 253 / 222 a Florenc C 262 / 220 / 254 draw callů při odjezdu, v tunelu a při příjezdu; počet kolísá podle
obsazení vozu a zimního oblečení. Tabulka níže je z června a z doby před touto úpravou.

Postavy těsně u kamery (`people/nearFade.ts`, všechny úrovně): než chodce začne řezat blízká rovina kamery (bere se její aktuální hodnota), celý se rozplyne
tečkovanou maskou a stín mu zůstane. Měří se mezera mezi tělem v aktuální póze a jehlanem oko – blízký obdélník: od 24 cm je
celý, od 2 cm pryč. Sedící a cestující ve voze mizí až pod 2 cm, tedy jen když by je rovina opravdu řízla. Koho hráč právě
oslovil, vyjme `people.setWhole(id, true)`; předměty kreslené mimo postavu se řídí podle `people.nearOf(id)`. Snímky `u-kamery-*`.

Světlo svítidel i odraz haly v dlažbě, obkladu a sloupech počítá přímo shader z rozměrů haly (`stationMaterial.ts`), takže
stanice nepřidává světla, stínovou mapu ani mapu odlesků. Rozměry `HALL` a `hallSpec` proto platí pro geometrii i shader zároveň. Vlak se
u podrobné stanice plynule rozjíždí a brzdí (`metroRideEase`), doba jízdy a hlášení zůstávají. Skript
`tests/dev/metro-shots.mjs`. Snímky: Hlavní nádraží `screenshots/metro-ultra.jpg`, přestupní stanice
`screenshots/metro-ultra-prestupy-1.jpg` a `-2.jpg` (z vozu před, z vozu po, z nástupiště po).

| stanice a linka | odjezd před | odjezd po | příjezd před | příjezd po |
| --- | --- | --- | --- | --- |
| Můstek A | 124 / 534 | 159 / 700 | 129 / 565 | 150 / 706 |
| Můstek B | 132 / 566 | 167 / 736 | 129 / 565 | 150 / 706 |
| Muzeum A | 132 / 566 | 160 / 698 | 129 / 565 | 150 / 704 |
| Muzeum C | 135 / 581 | 167 / 739 | 129 / 565 | 158 / 727 |
| Florenc B | 132 / 566 | 141 / 626 | 129 / 565 | 160 / 747 |
| Florenc C | 135 / 581 | 183 / 804 | 129 / 565 | 166 / 756 |
| Hlavní nádraží C | 151 / 639 | 167 / 752 | 158 / 719 | 152 / 692 |

Draw cally / tisíce trojúhelníků hlavního průchodu v Ultra, 1280×720. „Před“ je běžná stanice, u Hlavního nádraží
první podrobná verze. Muzeum C, Florenc C a Hlavní nádraží mají podrobné oba konce jízdy. Samotná hala s nápisy jsou
2 draw cally, zbytek přírůstku jsou čekající lidé; podrobných postav je na nástupišti nejvýš osm, na nástupišti Hlavního
nádraží tím počet klesl z 96 na 58. Čas GPU změřený není.

## Osobní auta

Doplněk `auta` (`src/vehicles/carUltra.ts`, `src/vehicles/ultra/`) nahrazuje vůz hráče a zaparkovaná vozidla k použití
vlastními oblými karoseriemi: spáry dveří, nárazníky, zrcátka, světlomety s čočkou, kola s pneumatikou a diskem, stěrače,
SPZ a sedadla za skly. Rozměry a kotvy bere z `carSpecs.ts`, takže kolize, nastupování, poškození a světla sedí. Nic se
nestahuje, 9 karoserií ve dvou úrovních spočítá po zapnutí Ultra worker.

Kola karoserií i autokarů mají zblízka 56 dílů po obvodu. Svozový vůz, vozy údržby a odtahovku
kreslí běžná dávka; v Ultra v ní do 40 m dostanou stejně jemná kola s dezénem, otvory ráfku a šrouby
(`roundWheel.ts`, `CarBatch.round`), 3,6 tisíce trojúhelníků na kolo. Dávka o ně naroste až při prvním použití, mimo Ultra se nic
nemění.

Vozy údržby silnic (`src/vehicles/ultra/maintenanceFine.ts`) mají v Ultra do 40 m skutečnou kabinu s okny, dveřmi, zrcátky,
sedadly, přístrojovou deskou a majáky, rám s nápravami, nástavbu podle druhu a zakřivenou radlici s rameny a břitem v dílech.
Vůz má asi 48 tisíc trojúhelníků, radlice 3 tisíce. Kreslí je stejná dávka jako ostatní vozidla, draw cally nepřibydou kromě
dávky skel, pokud v ní jinak nic není. Pohyb radlice, obrys a světla se nemění. Řidič sedí o 52 cm blíž k přídi než v dodávce,
ze které vůz přebírá rozměry; z pohledu řidiče platí dál její kabina.

Svozový vůz (`wasteFine.ts`, asi 43 tisíc trojúhelníků i s koly) dostane stejně podrobnou kabinu: rám kolem oken, dveře, stupačky,
zrcátka, sedadla a přístrojovou desku. Nástavba, světla a výsyp zůstávají z běžného modelu.

Odtahovka (`towFine.ts`) má kabinu s podvozkem za 48 tisíc trojúhelníků a posuvnou plošinu s navijákem za 33 tisíc. Naložené
auto kreslí stejný podrobný model jako u chodníku, včetně laku a značky, a sedí na plošině na skutečných kolech.

Hořící auto u zásahu hasičů kreslí společná dávka podrobných aut. Po uhašení zůstane stejná karoserie bez skel: místo barvy
laku dostane značku `BURNT_PAINT` a shader z ní udělá rez, popel a saze. Nic se nestaví znovu a nižší úrovně se nemění.

Kolo a nákladní kolo mají stojánek dole jen při stání, za jízdy je sklopený (`parkedBikeGeometry`).

Zaparkovaná auta kolem kamery mají v nízké, střední i vysoké úrovni kulatá kola s disky místo hranatých (`PARK_WHEELS_M` ve `StreetParking.ts`,
nejméně do 12 m, o 180 trojúhelníků víc na auto a bez dalšího draw callu).

Dál než 40 m (`PARK_NEAR_M`; plný model Ultra má do svého dosahu přednost) má zaparkované auto v Ultra místo dvou kvádrů boční profil své karoserie (kapota, šikmé sklo, střecha, záď)
s tmavými okny a spodkem: 30 až 32 trojúhelníků místo 24, stejná sloučená geometrie. Ostatní úrovně mají dál dva kvádry.

Světla dostane i vůz bez hráče, který má rychlost nad 0,3 m/s nebo `engineOn = true` (soupeř nočního závodu, taxík ve
frontě, vůz při zásahu). Brzdová se rozsvítí jen při brzdění. Kola se mu točí podle ujeté dráhy ve všech kvalitách.

| | nejbližší 4 auta do 13 m | dál |
| --- | --- | --- |
| trojúhelníky auta i s koly a skly | 88–104 tisíc | 16–19 tisíc |
| geometrie na GPU | 4,8–5,8 MB na karoserii | 0,8–0,9 MB na karoserii |

- **Záď v hrubších úrovních**: hrana víka a spodek zadního okna mají jemnější síť jen v posledních 30 cm a značka leží v rovné
  prohlubni pod plechem. Test `ultraCars.test.ts` hlídá u všech karoserií a úrovní, že před přední ani zadní značkou nic není.
- **Geometrie na GPU: dávka aut 160 MB** (rozpis níže), k ní textura znaků SPZ 624 × 80 (0,2 MB) a textura údajů o autech 128 × 7 (14 kB).
- **Draw cally**: všechna podrobná auta kreslí 1 dávka karoserií a 1 dávka skel, ve stínech další 1.
- **Zapnutí bez zaseknutí** (`gradualBatch.ts`): modely spojí do polí dávky už worker, hlavní vlákno je jen převezme
  (`adoptBatch`) a na grafickou kartu nahrává nejvýš 2 MB za snímek (`uploadParts`). Do té doby kreslí běžná auta. Nahraná
  pole pak zmizí z paměti stránky (`render/releaseBatch.ts`, měření); po ztrátě kontextu se stránka načítá znovu. Dávka má 160 MB, z toho 88 % nejpodrobnější stupeň 13 karoserií.
- **Vypnutí Ultra**: dávka aut (160 MB) i MHD (326 MB) zůstane 2 minuty (`KEEP_MS` v `ultraMode.ts`) jen na grafické kartě, brzké
  zapnutí tedy nic nenahrává. Pak ji `unload` zahodí i tam a při dalším zapnutí ji worker postaví znovu, mezitím jezdí běžné vozy.
  Rozdělané nahrávání se vypnutím přeruší, jeho data počkají v paměti (`UltraCars.hide`, `releaseParts`).
- **Postavy po vypnutí Ultra**: po stejné době `releaseUltraGpu` (`ultraAssets.ts`) uvolní z grafické karty textury a sítě
  postav. Stažené soubory, obrázky i pole vrcholů zůstávají v paměti stránky, další zapnutí je jen znovu nahraje.
  Zjednodušenou postavu hráče (`people-light`) nechává být (`tests/unit/ultraRelease.test.ts`).
  Vlasy položené na oděv (`ultraHairLay.ts`) mají kombinací tisíce: nenošených se drží nejvýš 64 (`SPARE_HAIR`). Na 3 000
  lidí v Node tak geometrie postav narostla na 44 MB atributů a 25 MB indexů, bez stropu na 74 a 27 MB.
- **Povrchy, stromy, památky a ulice po vypnutí Ultra**: po stejných 2 minutách `unload` uvolní z karty pole povrchů
  (země, fasády, kámen památek), atlasy stromů a textury trhu s mobiliářem. U polí `uploadOnce` už zdrojová data
  v paměti nejsou, další zapnutí je proto složí znovu ze stažených obrázků; obrázky trhu a postav zůstanou a jen se
  nahrají. Kdo úrovně jen porovnává, do dvou minut nic znovu nestaví. Rozměr `ULTRA_TEXTURE_PX` se nemění.
  Vltava už při vypnutí vrací zrcadlo, vlny a stopy; k tomu teď pustí i mapu hloubky, pěnu a odlesky lamp.
- **Odraz oblohy** bere `carEnv` v `carMaterials.ts` z mapy odlesků (`getIBLRadiance`) a před ni staví pomyslnou ulici
  s okny, která se při jízdě posouvá v laku. Vestavěný lesk z mapy (`lights_fragment_maps`) shadery aut vynechávají,
  aby se obloha nezapočetla dvakrát.

Hlavní průchod v měřené ulici při 1280 × 720, před → po (počítají se i chodci a auta v pohybu, proto drobný rozptyl;
čas GPU na samostatné kartě změřený není):

| záběr | den | soumrak | noc | déšť | noční déšť |
| --- | --- | --- | --- | --- | --- |
| auto zblízka, trojúhelníky (tisíce) | 437 → 639 | 458 → 665 | 420 → 529 | 312 → 519 | 296 → 404 |
| auto zblízka, draw cally | 107 → 110 | 113 → 116 | 96 → 98 | 110 → 113 | 98 → 100 |
| ulice, trojúhelníky (tisíce) | 325 → 534 | 347 → 558 | 310 → 421 | 250 → 459 | 232 → 341 |
| ulice, draw cally | 105 → 108 | 109 → 112 | 94 → 96 | 109 → 110 | 97 → 99 |

V laku a sklech se před mapou odlesků zrcadlí pomyslná ulice (`carEnv` v `carMaterials.ts`), která se při jízdě posouvá.
V noci v ní svítí okna, výlohy a lampy u obrubníku, ale jen tam, kam dosáhne světlo skutečných lamp (`vLampL`). Snímky před
a po: `docs/screenshots/ultra-auta-noc.jpg`.

Mimo Ultra se nemění nic. `tests/dev/ultra-cars-high.mjs` to porovnal s `main` na vysoké úrovni ve dvou místech ve dne,
v noci a v dešti: stejné draw cally i trojúhelníky, laky a obraz aut bod po bodu, i po zapnutí a vypnutí Ultra. Snímky před a po:
`docs/screenshots/ultra-auto-zblizka.jpg` a `docs/screenshots/ultra-auta-ulice.jpg` (vlevo před, vpravo po; shora den,
soumrak, noc, déšť, noční déšť), pořizuje je `tests/dev/ultra-car-shots.mjs`.

## Provoz a interiéry aut

- **Provoz** (`TrafficRender.ts`) i zaparkovaná auta kreslí stejná dávka jako vůz hráče: tři úrovně podrobnosti (do 13 m
  nejvýš 6 aut, do 32 m, do 110 m), světla, blinkry, otáčení kol a náklon podle vozovky. Dávka má 768 míst, z toho 128
  drží `MOVING_RESERVE` pro auta v pohybu; bez rezervy je v ulici plné zaparkovaných aut provoz nedostal a zůstal hranatý.
  Vozidla IZS mají zatím původní tvar. Snímky před a po ve dne a v noci: `docs/screenshots/ultra-auta-provoz.jpg`.
- **Interiér**: palubní deska, přístroje s rychlostí a výkonem, displej, volant, který se otáčí s koly, a sedadla. Je
  součástí karoserie, v první osobě i skrz skla je proto vidět totéž a nic se nekreslí navíc.
- Devět karoserií ve třech úrovních zabírá na GPU 104 MB, nejbližší auto má 141–159 tisíc trojúhelníků včetně skel.

### Vozidla IZS

Policie, sanitka a pohotovostní vůz mají stejnou stavebnici jako osobní auta (`carShell.ts`), hasičská cisterna vlastní
(`fireShell.ts`). Barvy jsou obecné české (`EMERGENCY_LIVERY`), bez znaků a nápisů. Půlky majáku blikají střídavě přímo
v karoserii: stav nese `CarLamps.beacon`, vertex shader podle něj přepne `MAT.BEACON` na `MAT.BEACON_ON`. Odlesk na ulici
zůstává v `beacons.ts`. Podrobný model má 127–165 tisíc trojúhelníků. Z místa řidiče je vidět
vnitřek téhož modelu (`interior.ts`). Odtahový a svozový vůz a vozy údržby mají zvenku i v Ultra běžný model. Z místa
řidiče místo jeho kabiny (`clipFront`, `maintenanceGeometry(…, inside)`) kreslí dávka Ultra plnou nákladní kabinu
z `truckCab.ts` podle rozměrů ve `workCabs.ts` (126–133 tisíc trojúhelníků, asi 9 MB geometrie). Kabina se postaví ve workeru až po nastoupení
(`workCabLoader.ts`), do té doby je vidět běžná, a po třech minutách bez použití se uvolní. Levý sloupek zakrývá ve výšce
očí nejvýš 12°, u nákladních kabin 14° (meze jsou vlastní odhad, ne údaj ze zdroje). Rozměry volantu jsou v `steeringRim.ts`: podle nich
se staví věnec a řidič na něj klade ruce (`RideRig.wheelRim`).

### Vyhlídkový vrtulník

Obecný lehký čtyřmístný vrtulník bez značky (`helicopterModel.ts`, tvar `helicopterShell.ts`) se stáhne až s letem. V Ultra
má asi 24,5 tisíce trojúhelníků v šesti voláních kreslení a k tomu postavu pilota, v ostatních úrovních pod 5 tisíc.

- Trup je jedna hladká plocha z řezů `HULL`; okna, dveře a spáry se do ní řežou stejně jako u aut (`meshCutter.ts`). Rozměry
  kabiny, rotorů a světel jsou konstanty na začátku souboru.
- `HelicopterModel.update` za letu vymění prověšené listy za rozmazané kotouče obou rotorů, v noci zapne poziční světla,
  přistávací světlomety a přístroje. Maják bliká i ve dne.
- Lak odráží jen oblohu a zemi, ne domy ulice (`airborne`). Kdo změní `carMaterials.ts`, ať spustí
  `tests/unit/helicopterModel.test.ts`: hlídá, že úpravy shaderu najdou své místo.
- Palubní budíky (`heliGauge`) ukazují skutečnou rychlost letu, výšku nad Vltavou a otáčky rotoru.
- Poznávací značka OK-QAW nepatří žádnému letadlu: letecký rejstřík ÚCL ji 25. 12. 2026 hlásil jako volnou.
- Předlohy z Wikimedia Commons (jen tvary a uspořádání, žádný obrázek se nepoužil): „2021-10-26 R44 Helicopter 001“,
  „2022-06-17 PA R44 001“ a „003“, „2021-10-22 R44 Landing Skid 001“ (volné dílo) a „Robinson R66 Turbine ‘G-TLMI’“ (Alan
  Wilson, CC BY-SA 2.0). Nízký hřbet pod rotorem a souměrné ocasní plochy jsou vlastní.

### Světlomety

Vozidlo hráče v noci opravdu svítí (`headlights.ts`): potkávací světla mají hranu se sklonem 1 %, takže na rovině osvětlí
vozovku zhruba do 60 m, vpravo stoupají o 15°. Klávesa U přepne dálková, na dotyku a gamepadu zatím přepnout nejdou. Světlo se počítá v materiálech, které už berou
světlo lamp (háček v `applyLampLight`): zem a stěny po pixelech, auta, značky a lidé po vrcholech. Nemá draw call, texturu
ani stínovou mapu; domy ho zastaví 12 paprsky z kolizí, zaparkovaná auta a lidé stín nevrhají. Měřítkem jasu je zem pod
lampou (2,2) na kolmé ploše kolem 25 m; zblízka je omezený a svislé plochy do 6 m dostanou nejvýš 0,7, ať se světlá zeď nepřepálí. Stromy ho zatím neberou. Pás na zemi
z `beams.ts` se u vozidla hráče v Ultra nekreslí; provoz, MHD a nižší úrovně ho mají dál. Mimo Ultra se kód světlometů
nepřeloží (`setHeadlightShaders`); kopie materiálu se světlem lamp ho proto potřebuje přihlásit přes `withHeadlights`.

### Motorový člun

Podrobný člun (`motorboat.ts`, stanoviště kormidelníka `boatHelm.ts`) má trup se zalomením dna, příďovou palubu se zábradlím,
prosklenou kormidelnu, lavice, přívěsný motor a poziční světla (vlevo červené, vpravo zelené, na stožáru bílé). Postaví ho worker,
až když je některý člun do 200 m (`boatShells` v `carUltra.ts`), a po třech minutách bez člunu poblízku se uvolní; dál než 260 m
kreslí člun běžný model. Zblízka má 55,6 tisíce trojúhelníků, střední model 10,3 a hrubý 1,3 tisíce. Hráč sedí u kormidla
(jen v Ultra), klávesa V přepne pohled z očí, volant a plynová páka se hýbou podle řízení.

### Cisterna u zásahu

`Vehicle.deployed = true` otevře u vozu `fire` dveře kabiny dopředu o 70° a na obou bocích vytáhne přední roletu; za ní je skříň
s policemi, hadicemi, proudnicemi a hasicím přístrojem (`fireLocker.ts`, v běžné kvalitě `openFireParts` v `carGeometry.ts`).
Příznak nastavuje mise, neukládá se a při řízení neplatí. Model Ultra staví worker až po otevření (`openTenders` v `carUltra.ts`),
do té doby je vůz zavřený. Zblízka má 204 tisíc trojúhelníků (zavřený 154), střední 24 a hrubý 5,6 tisíce; hrubý nechává dveře
zavřené. Běžný model má 1 384 a zdálky 300 trojúhelníků a kreslí se ve společné dávce aut. Kolize se nemění.

### Letadlo

`lightPlane.ts` (rozměry místa pilota `planeCabin.ts`) nahrazuje v Ultra jednoduchý model: křídlo s profilem, vzpěry, ocasní
plochy, podvozek s kryty, prosklená kabina pro čtyři s dvojím řízením, pákou plynu a přístroji. Trojúhelníky: blízko 70 604,
středně 12 222, daleko 3 252, k tomu 12 na sklech. Se zataženým podvozkem se kreslí podoba `plane-up`. Staví se, až když je
letadlo do 350 m nebo v něm hráč sedí (`planeShells`), po třech minutách bez letadla se uvolní a dál než 500 m kreslí jednoduchý
model. Vrtule je zvlášť (`propeller.ts`): stojící má zkroucené listy, běžící je průsvitný kotouč.

Klávesa V přepne do kabiny: pilot drží řízení, které se otáčí s křidélky, a pohled se naklání s letadlem
(`Vehicles.pilotView`, volá `AirportSystem.adjustView`). Displej před ním (`flightDisplay.ts`) ukazuje horizont, rychlost, výšku
a kurz. Blízká rovina 10 cm by ve výšce slévala vzdálené silnice s terénem, proto se nad 45 m letadlo i s pilotem zvětší pětkrát
kolem očí a rovina se posune na 60 cm: obraz zůstává stejný, jen stín letadla na zemi je při pohledu z kabiny větší.
Fotorežim a volná kamera letadlo zase zmenší na skutečnou velikost (`setGuestView`) a jejich kameru náklon neotáčí.
Na dotyku a gamepadu se pohled zatím nepřepíná.

## Vozy MHD

Podrobný model (do 13 m od kamery) se staví jen pro druhy vozů, které jsou do 50 m, každý druh do vlastní dávky, a po 30 s
bez takového vozu se zahodí (`transit/nearCoaches.ts`); než je hotový, kreslí se střední model. Všechny druhy naráz by na
kartě zabraly asi 260 MB, jeden až dva druhy 25–90 MB.
Skla všech úrovní, i podrobná (asi 25 MB), zůstávají v základní dávce: průhledné plochy se řadí zezadu dopředu jen uvnitř
jedné dávky, a proto dávky po druzích kreslí jen neprůhledné díly.

Doplněk `mhd` (`src/transit/UltraTransit.ts`, `src/vehicles/ultra/coach.ts`, rozměry v `coachTypes.ts`) kreslí tramvaje,
autobusy, trolejbusy, vlaky a historickou soupravu po článcích. Článkové vozy se lámou podle koleje, v zastávce otevírají
dveře, v noci svítí a mají vnitřek se sedadly, tyčemi a kabinou řidiče. Platí to i pro tramvaj, kterou řídí hráč. Dál než
260 m (`COACH_REACH`) a u přívozů zůstává běžný model.

Lanovka na Petřín má podrobný vůz do 90 m (`src/vehicles/ultra/funicular.ts`, přepíná `src/transit/ultra/fineFunicular.ts`):
stupňovité oddíly se schody, sedadly, madly a stropními pásy, dveře se skly, podvozek se dvěma nápravami. Podlahy, dveře a
obrys jsou stejné jako u běžného modelu, cestující proto stojí na stejných místech. Vůz má asi 89 tisíc trojúhelníků a
o 4 draw cally víc než běžný. Tvar je obecný, bez značky výrobce; skutečné vozy 4. generace jezdí od 22. 9. 2026 (DPP).

**Stanice lanovky** (všechny úrovně, `src/transit/funicularHalls.ts`): Újezd a Petřín jsou duté haly, vůz jimi projede a
dveřmi se dojde na nástupiště. Plné budovy z OSM na stejném místě se nekreslí (`FUNICULAR_HALLS` v `landmarkRules.ts`).
Tvar je zjednodušený podle fotografií, bez nápisů a značek: bílé stěny s šedým soklem, okna pod stropem, portál s roletou.
Stanice Újezd leží pod úrovní ulice, z nástupišť se vychází po schodech nahoru na náměstíčko (`funicularCut.ts`, podrobnosti ve FUNICULAR.md).
S nástupišti má Petřín asi 1 700 trojúhelníků, mez je u obou stanic 2 500; zdi a plot zářezu u Újezdu mají 1 750. Na střeše hal zatím neleží sníh.
Předlohy z Wikimedia Commons sloužily jen k porovnání, ve hře ani v repozitáři nejsou: „Stanice Petřín - lanovka na
Petřín (říjen 2026)“, „Petřín (funicular station) (October 2026)“, „Praha, Malá Strana, Petřín, horní stanice Lanové
dráhy“, „Stanice Újezd, z mostku“, „Újezd, stanice lanové dráhy, uzavřená výjezdová vrata“, „Praha, lanovka na Petřín,
dolní stanice (1)“, „Újezd, stanice lanovky, shora“ a „Nebozízek (funicular station) (October 2026)“.

| článek | zblízka | do 32 m | dál |
| --- | --- | --- | --- |
| trojúhelníky | 48–236 tisíc | 4–20 tisíc | 0,5–7 tisíc |

Autobusy a trolejbusy mají na zádi víko motoru s mřížkou a zámky, dělený nárazník, sdružené svítilny, třetí brzdové
světlo, odrazky, registrační značku a skříňku s číslem linky (jedna síť navíc na vůz), na bocích spáry dílů a lemy
blatníků (`roadTrim` v `coach.ts`). Značka výrobce na nich není.

Geometrie všech 30 článků zabírá na GPU 291 MB (proti 369 MB před sloučením dvou řad patrových vlaků, které se liší jen
barvou `coachPaint`). Všechny vozy jsou 1 dávka karoserií a 1 dávka skel, ve stínech další 1.

**Pohled cestujícího** platí ve všech úrovních. Hráč sedí u pravého okna, rozhlíží se myší a klávesou V (na dotyku 👁️)
přepne pohled zvenku. Mimo Ultra se při nástupu vymění geometrie vozu v téže instanci dávky za vůz s vnitřkem
(`src/transit/rideCabin.ts`, 3–6 tisíc trojúhelníků), počet volání kreslení se tím nemění. Spodek podrobných modelů je až
k podlaze dutý, aby v něm nemizely nohy cestujících a ruce řidiče. Snímky tramvaje, autobusu a vlaku ve dne a v noci:
`docs/screenshots/mhd-pohled-cestujiciho.jpg` (vysoká úroveň, vlevo před, vpravo po) a
`docs/screenshots/mhd-ultra-cestujici.jpg` (Ultra, ze sedadla a zvenku), pořizuje je `tests/dev/ultra-transit-shots.mjs`.

**Pohled řidiče tramvaje** přepíná při směně klávesa V, ve všech úrovních (`src/transit/driverView.ts`). V Ultra má
nízkopodlažní tramvaj pult s rychloměrem do 80 km/h, jízdní pákou (dopředu jízda, k sobě brzda), tlačítky a displejem
(`src/vehicles/ultra/tramDesk.ts`). Displej (`driverDisplay.ts`) ukazuje příští zastávku, odjezd, zpoždění, rychlost
a její omezení; je to jedno volání kreslení navíc, jen z kabiny. Mimo Ultra se po dobu pohledu z kabiny vymění geometrie
řízené tramvaje za vůz s vnitřkem. V Ultra hráč vidí vlastní ruce: levá jde s pákou, pravá leží u tlačítek (`deskRig`). Tvar pultu je obecný návrh, ne kopie skutečného typu. V noci je kabina řízené tramvaje jen přisvícená (`coachLight`) a její světlomety svítí na trať i domy stejně jako u auta (`railHead`).

**Cestující** sedí i stojí podle hodiny, dne v týdnu, intervalu linky a polohy na trase (`rideFill` v `cabinSeats.ts`,
odhad poptávky, ne měření PID). Počet se mění jen v zastávce nebo mimo záběr. Kreslí se nejvýš 150 lidí najednou
(`ULTRA_RIDERS`), do 85 m od kamery a nejbližší vozy mají přednost. Řidič sedí na svém místě. Sedadla mají potah s drobným vzorem, podlaha
je v uličce prošlapaná, u dveří jsou označovače, tlačítka a na madlech držadla. Okna zevnitř zrcadlí osvětlený vůz, ne ulici.

## Metro

Doplněk `metro` (`src/vehicles/ultra/metroCar.ts`) nahradí vnitřek vozu v krátké jízdě metrem: čtvery dveře, podélné lavice,
tyče, držadla, schéma linky bez názvů a světla, která se odrážejí v podlaze a oknech. Vůz má asi 116 tisíc trojúhelníků
a dva draw cally, nic se nestahuje kromě modulu. Délka jízdy se nemění, tunel a odraz v oknech popisuje část Stanice metra. Snímky: `tests/dev/ultra-metro-shots.mjs`.

## Vltava

Doplněk `Vltava` (`src/world/ultra/water/`) vymění jen materiál hladiny. Tvar, hladiny mezi jezy (`terrain.waterLevelAt`),
fyzika lodí a plavání zůstávají, mimo Ultra se kreslí původní voda a nic navíc se nestahuje.

- **Vlny** (`waves.ts`): tři opakující se pole sklonů 256 × 256 o hraně 3,7, 17,9 a 73,3 m, složená z 32 vln po větru.
  Mipmapy drží i rozptyl sklonů, hladina proto v dálce přirozeně matní. Sílu a směr řídí `wind.ts`, poryvy dělají
  hladké a zčeřené skvrny, bílé čepičky přijdou jen za silného větru.
- **Zrcadlo** (`RiverMirror.ts`): město se kreslí ještě jednou zrcadlově podle hladiny nejbližšího úseku, v 0,6 rozlišení a jen
  když je voda vidět. Shader z něj čte 8 vzorků podle rozptylu sklonů, hloubka obrazu určí, jak daleko se odraz protáhne:
  loď u břehu se zrcadlí ostře, protější břeh se rozpustí ve vlnkách. Úseky v jiné výšce berou tentýž obraz.
  Před výpočtem mipmap se z něj odstraní neplatné body (NaN, Inf) a jas se omezí na 30 (`MIRROR_MAX`); jediný vadný pixel
  domu by jinak na vodě udělal bílou záři přes půl řeky (před a po).
- **Stopy** (`riverMarks.ts`): mapa 640 × 640 m kolem kamery (1280²) s pěnou a vířením u jezů a pilířů.
- **Dno a pěna** (`riverDepth.ts`, `riverFoam.ts`): u břehu prosvítá dno, do 420 m se průhlednost ztratí. Vzor pěny se počítá
  po zapnutí, nic se nestahuje.
- **Lampy** na nábřeží a mostech dělají ve vodě pruhy v barvě světla (`lampGlitter.ts`): u břehu úzké, ke kameře se ve vlnách trhají a slábnou. Vzdálenější lampa svítí slaběji. Déšť dělá kroužky a matnější hladinu. Větší kapky dělají širší kroužky, viditelné asi do 80 m.
- **Pěna pod jezem a u pilířů** (`riverMarks.ts`) se trhá do chomáčů a po proudu plynule mizí, z výšky z ní zbude světlejší voda
  (před a po).

Hladina čte 14 textur i se třemi stínovými mapami, do limitu 16 zbývají dvě. Pro každý bod vody je to 8 vzorků zrcadla,
4 vzorky jeho hloubky a 5 až 6 vzorků vln.

Celý snímek bez překreslení stínových map, 22. 12., 1280 × 720, softwarové kreslení (Mesa), před → po. Zrcadlo je v součtu,
v závorce samotné:

| pohled | draw cally | trojúhelníky (tisíce) |
| --- | --- | --- |
| u hladiny, den | 129 → 211 (82) | 523 → 961 (438) |
| u hladiny, noc | 129 → 214 (85) | 543 → 983 (441) |
| u hladiny, déšť | 131 → 214 (83) | 448 → 776 (328) |
| Karlův most k jezu, den | 162 → 243 (80) | 648 → 1 052 (403) |
| z výšky 150 m | 113 → 187 (75) | 507 → 974 (468) |
| z výšky 600 m | 114 → 175 (61) | 633 → 1 244 (612) |

Druhé kreslení města je hlavní cena. Čas GPU na samostatné kartě změřený není. Omezení: brázdu má jen loď hráče a přívoz;
rybníky a Čertovka zatím berou odraz z obrazu řeky. Snímky před (vlevo) a po (vpravo):
z Karlova mostu a z výšky (den, soumrak, déšť, 150 m),
u hladiny a z náplavky (hladina, pilíř, náplavka a Hrad v noci),
kamery `tests/dev/ultra-water-shots.mjs`.

## Zima

Jen v Ultra, řídí se skutečným počasím a sněhem na zemi:

- **Vločky** (`UltraSnow.ts`): tři vrstvy po 5 000, 11 000 a 20 000 bodech do 10, 26 a 104 m. Blízké jsou velké a rozostřené,
  vzdálené splývají v závoj, vítr je unáší a protahuje a stejně je protáhne pohyb kamery za 1/50 s (`snowShutter`, nezávisle na FPS).
  U lamp a stánků zteplají podle mapy osvětlení, za tmy je světlo oblohy ukáže jen na čtvrtinu. Nahrazují běžné vločky.
  Snímky před a po: Staroměstské náměstí, Karlův most v 16.24, Václavské náměstí v noci,
  dole posun kamery do strany 5 m/s (ve dne vpravo také).
- **Sníh jako odrazná plocha** (`ultraLight.ts`, `SkyReflections.ts`): zasněžená zem vrací světlo zdola na fasády a do odlesků.
  Expozice se přitom přivře, aby sníh na slunci neztratil kresbu (`SNOW` v `ultraAir.ts`).
- **Sněžení**: přímé světlo zmizí, zbude měkké rozptýlené a chladnější barvy.
- **Modrá hodina** (`blueHour`): mezi −1,5° a −13° výšky Slunce je obloha tlumeně modrá s růžovým pruhem u obzoru,
  mraky zřídnou a okolní světlo zeslábne, takže vyniknou okna, lampy a stánky. Na Štědrý den to platí zhruba od 16.15 do 17.35.
  Snímky v 16.40 před a po: trh před, po,
  z výšky před, po.
- **Lampy na sněhu mostu** (`stone.ts`): od 16.40 je zasněžená mostovka teplá jen u luceren, mezi nimi drží chladnou barvu
  oblohy. Snímky v 18.30 před, po;
  most v 16.24 se nemění: před, po.
- **Záře města**: zasněžené město v noci zespodu osvětlí mraky (`uCityGlow` v `Environment.ts`).

## Stromy

Doplněk `stromy` (`src/world/ultra/green/`) převezme stromy kolem kamery z prstenců (`TreeRings.detail`): stejná místa, výšky,
natočení i počty. Za dosahem prstenců a v ostatních úrovních se kreslí původní stromy.

- **Kostra** (`treeGrow.ts`): větve rostou ke světlu uvnitř obrysu koruny svého druhu, jehličnany v přeslenech. Rozměry
  drží `TREE_SHAPE`. Každý ze 17 druhů má 2 varianty a 3 úrovně podrobnosti (do 40 m, do 120 m a dál), úrovně se po bodech prolínají.
- **Větvičky a listy** (`twigAtlas.ts`) kreslí worker do dvou atlasů 2048 × 2560 (dřevo a listí zvlášť), nic se nestahuje. Každý
  list má svůj odstín, podle něj na podzim žloutne a opadává; z dálky je nahradí shluky podle velikosti bodu obrazu. Listy mají
  skutečnou velikost a mezi nimi jsou mezery, jinak by celá větvička zdálky vypadala jako jeden obří list. Shluk je vždy plný,
  nebo prázdný: v bodě krytém jen zčásti by zastínění koutů obarvilo i pozadí (před a po).
- **Kůra** je ze dvou souborů WebP (455 a 708 kB), v paměti karty dvě pole 512 × 512 × 8.
- **Zima**: listnáče jsou holé, sníh leží shora na větvích, v rozsochách a na návětrné straně kmene, za mrazivé mlhy přibude
  jinovatka. Les pod sněhem (`seasonWood` v `Terrain.ts`) v Ultra nechává prosvítat hrabanku, stráň tak zdálky není holá pláň.
- **Holé větvičky** mají vlastní dávku: průhlednou, bez zápisu do hloubky. Se zápisem by zastínění koutů ztmavilo celý bod
  obrazu i se zdí za ním a strom by vypadal olistěný.
- **Živé ploty** (`hedge.ts`) jsou dvoumetrové díly ze zastřižených větviček ve stejných dávkách jako stromy. Podrobný díl
  je jen do 18 m, zjednodušený do 80 m. Konce úseků se o 16 cm překrývají, aby se zahnutý plot v ohybech nerozevřel.
- **Záhony** (`bedPlan.ts`, `flowerBeds.ts`): do 60 m od kamery rostou květiny ve třech pásech, pod nimi je kyprá zem. Osázení
  se mění na jaře, v létě a na podzim a podle místa (`SCHEMES`), v zimě zůstává holá zem. Podrobná rostlina je do 16 m, dál má
  čtvrtinu trojúhelníků. Do vzdálené stínové mapy se nekreslí, její bod je velký jako celá rostlina.
- **Draw cally**: 2 až 3 na průchod (dřevo, větvičky s listím, holé větvičky) a nejvýš 2 za záhony.

Čas GPU na samostatné kartě změřený není.

## Pravidla pro shadery

V Ultra se scéna kreslí do lineárního HDR cíle, tone mapping a převod do sRGB přijdou až na konci.

- Vestavěné materiály fungují beze změny. Svítící plocha má mít `emissive` s intenzitou nad 1, pak kolem ní vznikne záře.
- `ShaderMaterial`, který počítá barvu **scény**, končí `#include <tonemapping_fragment>` a `#include <colorspace_fragment>`.
- `ShaderMaterial`, který zapisuje rovnou barvu **pro obrazovku** (záře lamp, déšť), končí `#include <display_color>`.
  Při přímém kreslení chunk nic nedělá, v Ultra barvu převede na lineární.
- Světla aut, vzdálený provoz a lampy je v mlze vidět dál než domy, ve dvojnásobku dohledu ale zmizí úplně (`world/fogLight.ts`, všechny úrovně).
  Světla dráhy a přiblížení na letišti mizí až v trojnásobku.
- Oblohu a mlhu převádí `displayToScene` (`src/render/displaySpace.ts`) tak, aby po ACES vyšla stejná barva jako mimo Ultra.
- Průhledné plochy se v Ultra míchají v lineárním prostoru, takže poloprůhledné okraje vyjdou o něco světlejší.
- Zastínění čte hloubku: ozdobná průhledná plocha má mít `depthWrite: false`.
- Fotostudio při větším rozlišení skládá snímek z dlaždic a záři v nich vynechá, na spojích by nenavazovala.

## Kontroly

- `node tests/dev/ultra.mjs`: modul se stáhne až v Ultra, scéna se kreslí jednou, po návratu na vysokou úroveň je
  zastavený snímek totožný.
- `node tests/dev/ultra-shadow-motion.mjs [složka]`: stíny za chůze a otáčení kamery neposkakují.
- `node tests/dev/ultra-shots.mjs [složka] [místa] --quality=ultra|high`: ráno, den, večer, soumrak, noc a déšť ze
  stejných kamer, i proti nízkému Slunci.
- `node tests/dev/ultra-cars-high.mjs <verze A> <verze B>`: vysoká úroveň má v obou verzích stejná auta (počty, laky, obraz
  bod po bodu), i po zapnutí a vypnutí Ultra.
- `node tests/dev/ultra-car-shots.mjs`: auta v ulici ze stejných kamer ve dne, za soumraku, v noci a v dešti.
- `node tests/dev/ultra-water-shots.mjs [složka] [místa]`: Vltava ze stejných kamer ve dne, za soumraku, v noci a v dešti,
  `--puvodni` pro verzi bez podrobné hladiny.
- `node tests/dev/ultra-winter-shots.mjs [složka] [místa] --states=den,snezeni,1630,1640,1650,noc`: náměstí, Vltava, Karlův most
  a pohled z výšky na Štědrý den se sněhem.
- `tests/unit/ultraRiver.test.ts`: vlny, stopy a vstupy shaderu Vltavy.
- `node tests/dev/object-shots.mjs [složka] [druhy] --quality=ultra|high --states=den,noc,dest`: mobiliář, značky a lampy zblízka;
  `vlastni.json` počítá jen je, bez chodců a aut.
- `node tests/dev/ultra-transit-shots.mjs [složka] [druhy] --views=…`: vozy MHD v ulici i pohled cestujícího ze sedadla.
- `node tests/dev/ultra-coaches.mjs [složka] [filtr]`: vozy MHD a pohledy ze sedadla v prázdné scéně, bez načítání města.
- `tests/unit/ultraTrees.test.ts`: rozměry, úrovně a atlas podrobných stromů.
- `tests/unit/ultraRender.test.ts`: převod barev a odložené stahování.
