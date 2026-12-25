# Pohyb a fyzika (#239): návrh k revizi

**Rozhodnutí:** normální pohyb postavy zůstane kinematický. Chůze, běh,
skok i lezení potřebují předvídatelný dosah a stejný výsledek na schodu
bez ohledu na počet probuzených těles v ulici. Souřadnice bude nadále
vlastnit `Player`, který v Rapieru pouze posouvá svůj kolizní protějšek.
Pěší řadič v `Player.ts` používá `nextMove` s pevným krokem 1/60 s;
stisk mezi kroky podrží do dalšího kroku. Pózu přepočte jen jednou za snímek.
Načtené dlaždice poskytují ploché a běžné šikmé střechy z geometrie LOD0,
skutečné korunní římsy i ragdoll. Zvlášť osazené střechy IPR zůstávají bez
opory, dokud pro ně nebude přenášena jejich vlastní triangulace.

**Ovládání hran:** ve skoku i pádu držet mezerník čelem ke hraně. Dosah
rukou je 0,75 m před tělo a 1,95 m nad aktuální chodidla (se skokem asi
2,6 m nad zem). A/D ručkuje rychlostí 1 m/s, W vytáhne postavu na
ověřenou plochu, puštění mezerníku nebo odebrání dlaždice vis ukončí.
Sonda čte místní kolizní úseky, přední líc vymodelovaných říms a skutečné
úseky mostních parapetů včetně sklonu. Samotné zábradlí není podlaha.
Současné dlaždice nemají záznamy žebříků, lešení ani svodů; šplh po nich
se proto nenabízí.

Návrh enginu pro auta, nárazy, postavy a předměty (#1347) je [na konci dokumentu](#engine-pro-celou-hru-1347-návrh-rozhodnutí).

## Smlouva pěšího kroku

Při integraci použít pevný simulační krok. Oddělit přijetí povelu na opoře
od nového kontaktu při pádu. Na vstup dát výsledek sondy a svislou rychlost
v m/s **před** vynulováním o podklad. Vstup do `jump` ze země udělí impulz
5,2 m/s právě jednou; zrychlení zůstane −19,6 m/s². Vzestup a pád odliší
znaménko rychlosti, včetně odchodu přes hranu bez skoku. Na zemi rozlišit
klid, chůzi a povolený běh (výdrž řeší hráč).

| Rychlost dolů při prvním kontaktu | Výsledek | Návrh délky zotavení |
| --- | --- | --- |
| pod 4 m/s nebo návrat běžného skoku na stejnou úroveň | přímo chůze či stání | bez zotavení |
| od 4 do méně než 7 m/s | zakolísání | 0,15 s |
| od 7 do méně než 12 m/s | kotoul | 0,45 s |
| od 12 m/s | tvrdý dopad | 1,2 s |

Hranice jsou herní návrh, ne model zranění. Po dobu zotavení neumožnit nový
skok; při ztrátě opory ihned přejít do vzduchu. `finished` dodá řadič při
vypršení času akce, nikoli callback z vykreslování. Voda dostane vlastní
přechod před vyhodnocením dopadu na pevnou zem.

Kontextový stisk dá přednost výlezu před skokem, jen je-li dosažitelná
hrana nad chodidly nejvýše 1,2 m a nahoře je místo. Běžný krok na schod
(do 0,65 m) nevyžaduje stisk. Ve vzduchu lze zachytit nabízenou hranu
držením úchopu; při visu se smí ručkovat jen na ověřený sousední úchop
ve směru vstupu. Překážka zastaví ručkování, nikoli vis. Puštění nebo
zánik úchopu vrátí postavu do pádu. Výlez sleduje tentýž cíl až do
potvrzeného stání nahoře. Vis není povolení postavit se na nepochozí římsu.

## Pochozí povrch střechy (stav #239)

- Ploché střechy a modelované římsy jsou oporou od #348. Běžné šikmé střechy
  se nyní odvozují stejnými `slopeRing`, `apexRoof`, `addBlockRidge` a
  `capPolygon` jako vykreslovaná geometrie LOD0; zkrácený posun prstenců
  proto dává stejnou nižší výšku hřebene jako obraz. Dvory zůstávají dírami.
- Worker předá horní trojúhelníky střech pouze pro načtené dlaždice.
  `Collision` je přidá do místní mřížky a při konečném `yHint` interpoluje
  výšku pod bodem; běžné dotazy bez výškové nápovědy (spawn a chodci) střechu
  nevyberou. Odebírání dlaždice odstraní i její plochy. Ploché střechy,
  terén, voda, mostovky a koruny zdí používají dosavadní cesty.
- Vlastní osazené střechy IPR se vynechávají: dokud jejich triangulace není
  součástí kolizních dat, hra jim nevymýšlí neviditelnou náhradní oporu.
  Sklon střechy se bere z existující geometrie; nejde o simulaci protiskluzové
  obuvi ani o zdravotní model.

## Hledání hrany (zbývá)
- Z `Collision.segmentsNear` vzít jen sousední úseky v dosahu rukou.
  Promítnout ruce na úsečku v XZ (omezit parametr na 0…1), zahodit hrany
  za hráčem, přes zeď a mimo výškový dosah. Doplnit druh a skutečnou výšku
  hrany: `Seg.top` u budovy často značí vrchol celého domu, ne okap.
  Rozlišit hranu zdi, římsu, zábradlí a parapet mostu od např. sloupku;
  okapovou rouru, žebřík a lešení zavést jako explicitní data.
- Vybrat nejbližší přípustný bod, při shodě podle stabilního klíče
  dlaždice a hrany. Pro vis ověřit prostor pod rukama; pro výlez otestovat
  celý přesun kapsle i pochozí plochu za hranou. Pro ručkování sledovat
  tečnu, znovu ověřit prostor a spojitost u konce úseku. Neplatná kotva
  po unloadu znamená pád, nikoli hledání jiné střechy přes ulici.

## Volná těla a volba knihovny

| Kandidát (přesná distribuce npm) | Licence | Rozbalený balíček | Vstupní ESM gzip v bajtech |
| --- | --- | ---: | ---: |
| [@dimforge/rapier3d-compat 0.21.0](https://registry.npmjs.org/@dimforge/rapier3d-compat/0.21.0) | Apache-2.0 | 15 038 573 B | 1 652 925 |
| [cannon-es 0.20.0](https://registry.npmjs.org/cannon-es/0.20.0) | MIT | 773 946 B | 74 507 |

Ověření: `npm view <balíček>@<verze> license dist.unpackedSize`; ESM je
`gzip -nc9` nad distribuovaným `dist/rapier.mjs` (včetně vloženého WASM),
resp. `dist/cannon-es.js`. Není to velikost počátečního přenosu hry.
Menší druhý engine by znamenal další svět a synchronizaci kontaktů;
**ponechat již připnutý Rapier**, bez nové závislosti. Sdílet svět
`PhysicsProps`, jeho statické kolidery v okolí 36 m a zahřátí mimo pohyb
hráče (viz špičky při inicializaci v PERF.md).

- Předměty: tělesa jen v aktivním okolí, po 30 s klidu uložit transformaci
  a tělo uvolnit. Nesení přebírá kinematika; při odhození vrátit dynamiku.
- Ragdoll: jen po nárazu předat pózu kostry omezené soustavě těl a kloubů.
  Po uklidnění ověřit místo pro kapsli, převzít polohu pánve, prolnout pózu
  do vstávání a klouby odstranit. Neprovozovat druhý aktivní řadič postavy.
- Lana: nejprve kotva a délkové omezení mezi konci; pružnost bungee řešit
  tahem při napnutí. Řetěz článků až pokud je třeba kontakt po délce,
  s omezeným počtem článků jen v okolí hráče.

## Rozpočet a pořadí ověření

Návrhový limit **p95 ≤ 1,0 ms CPU na vykreslený snímek** na referenčním
UHD 630 (medium, 1280 × 720): 0,25 ms řadič a dotazy, 0,75 ms součet
kroků Rapieru, vazeb a přenosu poloh. Jde o podíl cíle CPU 13,5 ms
v `workBudget.ts`, ne čas navíc. Logiku opory neodkládat; z rezervy
snímku postupně stavět kolidery a aktivovat nepovinná těla. Zachovat
krok 1/60 s a nejvýše tři kroky za snímek, nedohánět skrytou kartu.
Při překročení omezit probouzení předmětů a počet kloubů, ne přesnost hráče.
Tento modul sám nepřidává kreslení ani krok simulace.

1. Po revizi plánu sdílet popis střech a index úchopů. Unit test: dvůr,
   sedlová střecha, průchod pod střechou, hrana na hranici dvou dlaždic.
2. Teprve pak zapojit řadič, vstupy a pózy. Ověřit skriptem garáž → vis →
   výlez → hřeben → seskok, stejný výsledek při různých FPS a po unloadu.
3. Přidávat dynamická těla jednotlivě. Na referenčním stroji porovnat
   A/B proti main dle PERF.md, zvlášť centrum v klidu a s aktivními těly;
   měřit celý úsek fyziky, nejen `PhysicsProps.stats.stepMs`. Bez zhoršení
   p95 snímku; při 60 Hz p95 ≤ 17,2 ms a ≤ 1 % snímků nad 25 ms.
   Přeskok, šplh, skluz, běh po zdi, zranění a kamera nejsou v této části.

## Implementace pádů (#239)

Řadič nezpomaluje měkký kontakt pod 4 m/s ani návrat obyčejného skoku
na plochu odrazu. Tvrdý dopad přidá po zotavení dvě sekundy rozcházení
bez sprintu a skoku. Nejde o zdraví ani součást savu.

Při tvrdém dopadu nebo nárazu kola rychlostí alespoň 6 m/s **kolmo na
překážku** převezme postavu sdílený svět `PhysicsProps`. Vytvoří 14 těl
v aktuálních světových transformacích a 13 kloubů. Pěší řadič stojí,
jeho kinematická kapsle ze světa zmizí. Po zpomalení pánve (nejdříve
po 0,85 s, pojistka po 2,4 s) řadič ověří místo pro vstání, převezme
polohu a během 0,45 s prolneme poslední pózu do animace. Klouby a těla
už při prolínání nejsou potřeba. Není-li fyzika připravena, počkáme
na stávající líný import; do té doby funguje
kinematické zotavení; po jeho skončení se opožděný pád nespustí.

`tests/dev/falls.mjs` ověřuje tři výšky, návrat sprintu a skoku, čelní
náraz skutečného řadiče kola, vytvoření i odstranění kloubů. CPU p95
aktivního pádu zahrnuje volání Player.update a PhysicsProps.update
(včetně přenosu kostí); jde o izolovanou scénu na rovině při kroku
1/60 s, nikoli náhradu měření v centru na UHD 630.

## Zdroje střech v Praze

Tvary střech a jejich odvozené rozměry v obecné geometrii vycházejí z
atributů budov v OpenStreetMap; význam `roof:shape` popisuje
[dokumentace OSM](https://wiki.openstreetmap.org/wiki/Key:roof:shape).
Jako místní kontrolní příklad uvádí oficiální pražský portál u domu Bellevue
na Starém Městě jednoduchou stanovou střechu
([Praha stověžatá – Dům Bellevue](https://virtualni.praha.eu/veze/dum-bellevue)).
Do hry se nepřidává nový externí model ani textura; platí stávající atribuce
a licence dat OSM v `public/data/LICENSE-DATA.md`.

## Reakce chodců na hráče

Fyzická reakce chodce na trase ve stejné výškové úrovni je aktivní do
15 m; spustí se jen tehdy, když se hráč skutečně přibližuje. Předpověď na
2,2 s spustí bezpečný úkrok při nejbližším přiblížení do 1,35 m. Při kontaktu
do 0,74 m krátký kinematický impuls (nejvýše 3 m/s, obvykle méně než
0,8 s) posune chodce od hráče a zapne vlastní pózu zakolísání.

Posun se vzorkuje po nejvýše 14 cm; každým vzorkem musí projít kolize
celého těla a musí zůstat opora na suchém povrchu stejné výškové úrovně.
Zablokovaný krok impuls ukončí. Postava hráče zůstává beze změny, bez
zdravotního ukazatele nebo zranění. Úhyb respektuje stávající ochranu
přechodů, kolejí a vozovek; při úzkém prostoru chodec raději zůstane stát.
Zakolísání trvá 0,55–0,82 s podle uzavírací rychlosti; po uvolnění místa
se chodec bezpečně vrací ke své trase.

Časování úhybu je návrh podle měření v jiné situaci, ne údaj o Praze:
studie [Nie et al.](https://www.nature.com/articles/s41598-021-82331-z)
při virtuálním střetu s vozidlem naměřila 0,17–0,24 s
na rozhodnutí a 1,52–1,84 s na provedení úhybu. Hra z toho přebírá jen
řád potřebného předstihu; krok reagující na hráče zůstává jednoduchým
kinematickým modelem.

Pražská data odůvodňují místní důraz na blízké pěší setkání, ne herní
rychlosti: ve [zprávě MHMP *Praha – Životní prostředí 2019*](https://praha.eu/documents/d/portalzp/elzpravazp19_kapd) jsou ve všední
den na „zlatém kříži“ uvedeny intenzity 5–8 tisíc chodců za hodinu a na
navazujících trasách k Hradu, Malé Straně a Starému Městu až 4 tisíce.
Hra nepřebírá ani nešíří tabulku z této zprávy. Chodníky, stěny a vozovky
při kontrole úkroku pocházejí ze stávajících dat OpenStreetMap pod
[ODbL 1.0](https://www.openstreetmap.org/copyright)
(viz `public/data/LICENSE-DATA.md`).

## Pád chodce po silném střetu

Přímý kontakt běžícího hráče od 5,2 m/s nebo skutečný překryv s kolem či
koloběžkou od 3,2 m/s spustí pád. Auto chodce srazí jen při rychlosti do
15 km/h; střety rychlejších aut dál řeší existující pravidla nehod
(`Vehicles.ts`, #192). Pád nepřidává krev, zdravotní ukazatel, zranění ani
účet. Postava chvíli leží, vstane a zamíří zpět na nejbližší bezpečnou trasu.

V okolí hráče se nejvýše tři padající chodci stanou 14tělovými ragdolly
na sdíleném Rapieru s lokálními statickými kolidery terénu a zdí; při
vyčerpání limitu zůstává jednoduchá dávková animace pádu a vstávání.
Zobrazení nadále používá existující dávku `PeopleRenderer`, takže pád
nepřidává vykreslovací volání. Limity rychlosti, čas ležení a délka vstávání
jsou herní rozhodnutí, nikoli odhad zdravotních následků.

Místní důvod pro blízké pěší situace potvrzuje zpráva MHMP uvedená výše.
Studie [Nie et al., *Scientific Reports* 11, 3996 (2021)](https://www.nature.com/articles/s41598-021-82331-z) naměřila v simulovaných
střetech s vozidlem 0,17–0,24 s na rozhodnutí o úhybu a 1,52–1,84 s na jeho
provedení; jde o reakci na hrozbu, nikoli o dobu pádu, zotavení či léčby.
Pražská kolizní ani zdravotnická data se nepoužívají k odvozování prahů
nárazu nebo délky pádu.

## Engine pro celou hru (#1347): návrh rozhodnutí

**Návrh: zůstat u jediného enginu Rapier 0.21.0 a nad ním napsat vlastní vrstvu kol.** Jolt nezavádět. Vestavěný
podvozek Rapieru (`DynamicRayCastVehicleController`) nepoužít. Návrh schvaluje vlastník, do hry zatím nic nevstoupilo.

Stejné scény jsme pustili v Rapieru a Joltu 1.1.2 v samostatné laboratoři
[tools/physics-lab](../tools/physics-lab/README.md) (postup, zdroje skutečných hodnot, výsledky v JSON, video).

### Proč

1. **Rapier na realismus stačí, ale ne sám.** Vestavěný podvozek brzdí ze 100 km/h na 27,8 m místo 35,1 m a zatáčí
   s 1,36 g. S vlastní vrstvou kol vychází Rapier stejně blízko skutečnosti jako Jolt, někde blíž.
2. **Rozhoduje model pneumatiky, ne engine.** Také Jolt potřeboval vlastní křivku přilnavosti, ABS i protiprokluz.
   Hotový podvozek proto ušetří méně práce, než se zdálo. Vrstva kol má asi 100 řádků a na enginu nezávisí.
3. **Rapier hra už stahuje a zahřívá.** Jolt by přidal 887 kB (gzip), po dobu přechodu by běžely dva světy a jeho
   sestavení si hned bere 128 MB paměti WASM proti 2,6 MB.
4. **Části města se do Rapieru vkládají asi čtyřikrát rychleji** (0,18 proti 0,77 ms na část 64 m).

Pro Jolt mluví rychlejší hromady předmětů (200 kusů o třetinu), levnější první krok a hotové omezení ramen postavy
kuželem. Hromady vyrovná SIMD sestavení Rapieru se stejným rozhraním; je to samostatné rozhodnutí, protože prohlížeč
bez WASM SIMD potřebuje záložní sestavení. K Joltu se vrátit, kdyby hra potřebovala tisíce těles nebo výpočet ve
více vláknech; ten vyžaduje hlavičky COOP a COEP, které GitHub Pages neumí nastavit.

### Srovnání se skutečností

| Zkouška | Skutečnost | Rapier vestavěný | **Rapier, vlastní kola** | Jolt |
| --- | --- | ---: | ---: | ---: |
| 100–0 km/h, sucho (kalibrováno) | 35,1 m | 27,8 | **36,1** | 36,9 |
| 80–0 km/h, mokro (kalibrováno) | 32–40 m | 19,5 | **35,1** | 37,0 |
| 50–0 km/h, sníh, zimní pneu (kalibrováno) | 27–30 m | 13,9 | **28,3** | 29,5 |
| 50–0 km/h, dlažba mokrá | 20–33 m (μ 0,3–0,5) | 12,6 | **25,8** | 28,1 |
| 0–100 km/h | 8,6 s | 7,0 | **8,4** | 10,2 |
| průměr otáčení | 11,2 m | 11,4 | **11,3** | 11,4 |
| boční přetížení, sucho | 0,6–0,93 g | 1,36 | **0,93** | 0,94 |
| náklon kola při 6 m/s (výpočet podle skutečné dráhy) | 16,4 / 14,5 / 13,5° | 21,0 | **14,2** | 9,0 |
| odhození postavy, 40 km/h | 9,5–13,7 m | 11,6 | **13,4** | 9,2 |
| odhození postavy, 30 a 50 km/h | 5,4–7,7 a 14,9–21,4 m | 8,4 a 17,8 | **8,8 a 19,0** | 4,9 a 13,4 |

- Kalibrované řádky dokládají, že model jde nastavit, ne že je pravdivý. Nezávislé jsou zatáčení, zrychlení, kolo
  a odhození. Pomalejší rozjezd Joltu jde zčásti za naším nastavením převodovky, není to mez enginu.
- Sloupkem neproletělo auto v 50 ani 130 km/h; bez měkkého CCD, resp. nižšího prahu v Joltu pronikala karoserie
  na okamžik o 16–20 cm. Při nárazu zezadu zůstala hybnost v mezích 1,3 %.
- Obrubník 12 cm přejely všechny varianty; Jolt má v 50 km/h ráz 8,2 g proti 1,9 g u vlastních kol. Dodávka se
  o zarážku převrátí od 7,5 m/s u vlastních kol i Joltu, osobní auto od 10,5 a 11 m/s.
- Kolo ve všech variantách drží vyrovnávací moment, který zastupuje jezdce. Volně stojící kolo samo nejede.

### Výkon

CPU na krok 1/60 s, medián / p95 v ms, Chromium 141, stroj v cloudu (4 vCPU Xeon 3,1 GHz), pět kol se střídáním
variant. Node 22 dal stejné pořadí.

| Zátěž | Rapier vestavěný | Rapier, vlastní kola (válec / paprsek) | Rapier SIMD | Jolt (válec / paprsek) |
| --- | ---: | ---: | ---: | ---: |
| 1 auto | 0,04 / 0,06 | 0,09 / 0,16; 0,07 / 0,13 | 0,11 / 0,24 | 0,12 / 0,19; 0,09 / 0,14 |
| 20 aut | 0,29 / 0,45 | 1,20 / 1,49; 0,84 / 1,41 | 1,31 / 1,92 | 2,10 / 2,89; 1,73 / 2,32 |
| 5 padajících postav | 0,70 / 0,81 | 0,70 / 0,87 | 0,55 / 0,68 | 0,98 / 1,41 |
| 50 předmětů | 0,26 / 0,53 | 0,26 / 0,52 | 0,15 / 0,35 | 0,16 / 0,36 |
| 200 předmětů | 3,08 / 3,99 | 3,13 / 3,91 | 1,39 / 2,53 | 1,98 / 2,79 |
| ulice: 10 aut, 3 postavy, 50 předmětů | 0,89 / 2,23 | 1,85 / 3,38; 1,21 / 2,52 | 1,81 / 2,82 | 1,82 / 3,19; 1,42 / 2,70 |

Havok zvládl 200 předmětů za 1,64 / 1,97 ms, ale z JavaScriptu nemá vozidla ani postavu a jádro je uzavřené.

| | Rapier | Rapier SIMD | Jolt | Havok |
| --- | ---: | ---: | ---: | ---: |
| JS + WASM, gzip | 1 216 kB (dnešní balík `-compat` 1 644 kB) | 1 191 kB | 887 kB | 672 kB |
| načtení a první krok ulice v Node | 197 + 204 ms | 202 + 132 ms | 261 + 23 ms | 56 + 14 ms (jen předměty) |
| paměť WASM po ulici | 2,6 MB | 2,6 MB | 128 MB, obsazeno asi 13 MB | 16 MB |

**Opakovatelnost:** osm scén dalo u všech tří variant bitově stejný konec ve dvou bězích, ve dvou procesech i mezi
Node 22, Chromiem 141 a Firefoxem 142. Ověřeno jen na x86-64 a při stejném pořadí vkládání těles.

**Firefox:** běžný Firefox ESR 153 dává podobné časy jako Chromium (ulice s vlastními koly 1,88 / 3,24 ms, Jolt
1,50 / 2,66 ms). Firefox 142 dodávaný s Playwrightem je u všech enginů asi šestkrát pomalejší, i když se spustí bez
Playwrightu. Čas fyziky ve Firefoxu proto v testech tohoto sestavení neměřit.

**Dopad na rozpočet:** limit fyziky je p95 1,0 ms na snímek (výše). Jedno plně simulované auto se do něj vejde,
deset ne. Dynamická proto mají být jen hráčovo vozidlo a auta, do kterých se právě narazilo; ostatní provoz zůstane
kinematický.

### Kolize s městem

Měřeno na skutečných datech (24 dlaždic centra přes `Collision.ts`, trasa 1,6 km po 10 m, Node, medián / p95 v ms):

| Způsob | Rapier: příprava v JS + vložení + další krok | Jolt |
| --- | --- | --- |
| dnešní kvádr na úsek, 36 m | 0,12 + 0,30 / 1,34 + 0,30 | 0,11 + 0,36 / 0,90 + 0,03 |
| kvádr na úsek, 100 m | 0,55 + 0,76 / 1,71 + 1,39 | 0,53 + 1,23 / 2,41 + 0,10 |
| **části 64 m, dosah 100 m** | **0,26 + 0,18 / 0,39 + 0,28** | 0,27 + 0,77 / 1,88 + 0,04 |
| celá dlaždice 500 m naráz | vložení 7,2 + 0,6 | 43,5 + 0,03 |

Navržený způsob: čtvercové části 64 m, každá jako jedna trojúhelníková síť stěn z `Seg` a jedno výškové pole po 2 m
s přesahem jedné buňky. Nejvýš jedna část za snímek, od nejbližší, přes `workBudget`. Při `onAdded` a `removeTile`
se přestaví jen dotčené části. Deset průjezdů tam a zpět paměť nezvýšilo, z 215 koulí leželo 95 % do 1 mm od
`groundAt`, žádná nepropadla a auto neprojelo do domu.

Omezení: `groundAt` má v bodě jednu výšku, takže most a cesta pod ním potřebují dvě vrstvy. Zkouška nezahrnula
mosty, vodu, podchody, mobiliář ani střechy IPR; mobiliář a kmeny přidat jako tenká tělesa.

### Zavedení po krocích

Každý krok je samostatný PR s vypínačem, měřením A/B proti main a návratem na dnešní chování. Pořadí podle poměru
přínosu a rizika:

1. **Základ.** Vlastní modul světa vyčleněný z `PhysicsProps` (jediný akumulátor 1/60 s, nejvýš tři kroky) a kolize
   po částech 64 m. Bez viditelné změny, předměty a pády se jen přepojí.
2. **Hráčovo auto.** Vrstva kol za rozhraním dnešního `Vehicles` (poloha, směr, rychlost). Nejdřív jen vysoká
   kvalita. Sjednotit hodnoty v `roadPhysics.ts`: suchý asfalt 0,80 a zpomalení 6,43 m/s² odpovídají zákonnému
   minimu, ne dnešnímu autu (asi 1,1 g); rejd 0,48 rad dává průměr asi 13 m místo 11,2 m; sníh 0,20 odpovídá letním
   pneumatikám, zimní mají asi 0,36.
3. **Nárazy.** Auto z provozu se po dotyku stane dynamickým, po uklidnění se vrátí na trasu. Impulz z enginu předat
   `carDamage`. Současně nejvýš čtyři dynamická auta.
4. **Jednostopá vozidla.** Stejná vrstva se dvěma koly a vyrovnávacím momentem jezdce; pád až při ztrátě přilnavosti.
5. **Postavy.** Chůze zůstává kinematická podle rozhodnutí výše. Ragdoll dostane omezení ramen (vlastní moment,
   rozhraní Rapieru pro JS kužel nemá) a náraz podle skutečné rychlosti auta.
6. **Předměty.** Vyzkoušet SIMD sestavení se záložním; teprve pak zvyšovat počet.
7. **Lodě.** Vztlak v několika bodech trupu proti `waterLevelAt` a odpor vody. V laboratoři nevyzkoušeno.

**Kvalita:** nízká a střední zůstanou na dnešním modelu, dokud A/B na referenčním UHD 630 neukáže stejné p95 snímku.
Vysoká zapne dynamické auto, více dynamických aut až podle měření. Svět se nesmí chovat jinak v misi a mimo ni.

**Uložené hry:** formát se nemění. Ukládá se poloha, směr a stav vozidla jako dnes, nikdy stav enginu; po načtení
vznikne těleso v klidu na volném místě. Tím zůstane možné engine později aktualizovat.

**Mise a sporty:** delší brzdná dráha na mokru a sněhu změní časové limity i chování `pursuitLogic`, `TowJob`,
`Courier`, `RoadMissions`, `AmbulanceJob` a `StreetChase`; limity přeměřit s novým autem. Letadlo, dron, MHD a sporty
s vlastní fyzikou zůstávají beze změny.

### Rizika a co ověřené není

- Měřeno na serverovém procesoru, ne na referenčním notebooku ani na telefonu, a bez kreslení a zbytku hry. Pořadí
  variant se tím nejspíš nezmění, absolutní časy ano.
- Těžiště, setrvačnosti a podvozek vozu jsou typické hodnoty třídy, ne údaje výrobce. Jízdní dojem nikdo nezkoušel
  rukama; scény řídí skript.
- Dotaz tvarem má v Rapieru chybu až 3,5 cm na velmi velkých tělesech. Části 64 m jsou pod mezí, kde vadí.
- Tenká síť stěn nemá tloušťku: rychlá malá tělesa potřebují CCD.
- Safari, telefony, ARM a přechod mezi verzemi enginu ověřené nejsou.

## Společný svět a kolize města po částech (#1347)

`src/physics/PhysicsWorld.ts` drží jediný svět Rapieru: líné načtení s opakováním, pevný krok 1/60 s, jeden
akumulátor a nejvýš tři kroky za snímek (přebytek se zahodí). `PhysicsProps` ho používá pro předměty, pády a míč;
další fyzika se připojí k `physics.core`, druhý svět nevzniká.

`src/physics/CityColliders.ts` staví kolem hráče části 64 × 64 m (`cityChunks.ts`):

- Část = výškové pole 21 × 21 buněk a sítě stěn po 24 úsecích. Hranoly stěn jsou uzavřené (`ORIENTED`), předmět uvnitř
  se vytlačí ven.
- Staví se do 76 m a uvolňují za 110 m, za snímek nejvýš tři řádky výšek nebo jedna dávka stěn. Krok se udělá, když
  `workLeft` nechá aspoň 1 ms, jinak každý třetí snímek.
- Načtení a odebrání dlaždice obnoví jen části, kterých se týká. Drobné změny (parkující auta, zahrádky) se jako
  dřív promítnou po posunu o 10 m, a to výměnou dotčených dávek.
- Kolidery částí nemají rodičovské těleso. U společného statického tělesa Rapier po každé změně přepočítal hmotnost
  všech sítí a krok zdražil víc než dvakrát.

**Kde zůstává původní okno 72 m** s přestavbou po 10 m: než jsou části kolem hráče hotové, do 36 m od části s mostem
(i pod ním; návrat o 8 m dál), když je hráč víc než 2 m nad ulicí (střechy), a všude s `?physchunks=0`
(`physics.city.chunksEnabled = false`). Mosty a cesty pod nimi tedy ve dvou vrstvách vyřešené **nejsou**, chovají se
jako dosud. Kola auta je obejdou, když si výšku vezmou přímo z `Collision.groundAt`.

Na hraně nábřeží (schod 3,5–5,5 m) se zem v obou způsobech liší od hry až o výšku schodu, protože body jsou po 3 m;
jinde je p95 rozdílu 1 cm.

Cena `physics.update` při jízdě 72 km/h: `tests/dev/physics-city.mjs`, krok 1/60 s bez kreslení, střídavě main a větev
na stejném stroji (4 vCPU, Chromium 141).

| Trasa | | průměr | p95 | p99 |
| --- | --- | ---: | ---: | ---: |
| Florenc – Smíchov, přes Vltavu (8 881 snímků) | main | 0,098 ms | 0,3 ms | 0,8 ms |
| | části | 0,104 ms | 0,3 ms | 0,4 ms |
| Staré a Nové Město (4 803 snímků) | main | 0,094 ms | 0,2 ms | 0,9 ms |
| | části | 0,106 ms | 0,3 ms | 0,4 ms |

Rozlišení časovače je 0,1 ms.

### Předměty na svahu

Koš se v enginu převrátí a kutálí od sklonu 16°, lavička a vozík od 18°. Stavějí se proto jen na sklonu
do 12° (`world/levelSpot.ts`), měřeném na terénu i na řidší mřížce, ze které má zem engine. Ze svahu ustoupí nejvýš
o 4 m mimo vozovku, vodu, domy a ostatní předměty, a když rovné místo není, vynechají se. Stejně ustupují koše
a kontejnery z OSM (`levelFurniture`), ty jen stojí: když není kam, zůstanou do 25° na místě, koš se zapuštěnou patkou
a kontejnery na podestě v barvě okolního povrchu (`city/furnitureBase.ts`). Její hrana vyčnívá nejvýš 0,5 m, na větším
svahu je horní stranou v zemi, a kdyby v ní měla být hluboko, kontejnery se pootočí k vrstevnici jen o tolik, kolik stačí. Do převýšení
15 cm stojí kontejnery bez podesty přímo na povrchu. Přes okraj chodníku nestojí: řada se posune nejvýš o metr celá
na chodník, nebo celá za něj (`alignContainers`), pokud vedle ní zůstane průchod 1,5 m. Předmět, kterého se
nic pohyblivého nedotklo, zůstává na svém místě (`Prop.home` v `PhysicsProps.ts`, dotyky se sbírají po každém kroku enginu): výměna sítě země v enginu ho jinak probudí
a na svahu převrátí. Kužel, bedna a balík drží i na 25°, míč se kutálet má.

## Vrstva kol hráčova auta (#1347, ve hře s `?carphys=1`)

`src/physics/car/` je jízdní model bez three.js: `carModel.ts` (parametry, pneumatika, motor),
`carControl.ts` (řízení a stabilizace) a `CarWheels.ts` (kola nad tělesem Rapieru, volá se jednou za krok 1/60 s před
`world.step()`). Výšku a přilnavost pod kolem dodává funkce `GroundProbe`, takže kola mohou stát přímo na
`Collision.groundAt` i na mostě. Medián kroku čtyř kol je 0,013 ms, p95 0,027 ms (Node; bez ceny dotazu na zem).

**Pocit z jízdy**

- Klávesa nabíhá po rampě (plný povel za 0,25 s ve městě, za 0,45 s při 130 km/h), zpět na střed za 0,17 s. Páčka a dotyk
  mají mrtvou zónu 8 %, jemný střed a krátké vyhlazení.
- Plný povel znamená při každé rychlosti úhel těsně u vrcholu přilnavosti. Auto tak zatáčí nejostřeji, jak umí, a držení
  klávesy ho neutrhne.
- Ve smyku se kola sama natáčejí po směru pohybu. Stabilizace brzdí jen přetáčení. S ruční brzdou auto sklouzne o 40–45°,
  do hodin nepřejde a po puštění se srovná do 2,5 s.
- Boční síla působí o 35 % výšky těžiště výš než dotyk. Samotné pneumatiky auto ani vysokou dodávku nepřevrátí (slalom
  50–130 km/h: náklon pod 8°); náraz a zarážka převrátit mohou.
- Tlumič a doraz pohltí dopad, auto po skoku neodskakuje. Ve svahu stojí, z brzdy přejde do zpátečky.

| Veličina | Model | Skutečnost |
| --- | ---: | ---: |
| 100–0 km/h, sucho | 34,3 m | 35,1 m |
| 80–0 km/h, mokro | 34,1 m | 32–40 m |
| 50–0 km/h, sníh, zimní / letní pneumatiky | 28,0 / 46,7 m | 27–30 / 44–51 m |
| 0–100 km/h; 60–100 km/h | 8,4 s; 4,3 s | 8,6 s; 4,8 s |
| boční zrychlení, sucho | 0,93 g | 0,6–0,93 g |
| průměr otáčení po stopě vnějšího kola | 10,0–10,8 m (meze testu) | 10,4 m (výrobce) |

Ruční brzda a prokluz (vůz `FAMILY_CAR`, rovina, hlídá `carWheels.test.ts`):

| | sucho | mokro | sníh |
| --- | ---: | ---: | ---: |
| ruční brzda v přímém směru z 32 km/h | 4,1 m/s² | 2,9 m/s² | 1,9 m/s² |
| z toho valení a brzdění motorem | 0,5 m/s² | 0,5 m/s² | 0,5 m/s² |
| podíl váhy na zadní nápravě při brzdění | 41 % | 44 % | 46 % |
| prokluz hnaných kol kolem 18 km/h, 20 % plynu | 2–3 % | 4–5 % | 10 % |
| totéž, plný plyn s regulací | 11–13 % | 12 % | 11 % |

Zadní náprava brzdí třením zablokovaného kola krát svým zatížením, nic se nepřičítá dvakrát. Se stočením do smyku je zpomalení
větší (sucho až 6,1 m/s²), protože napříč jedou i přední kola. Tření zablokovaného kola (sucho 0,90, mokro 0,55) je odhad pro dobrou letní
pneumatiku, pro samotnou ruční brzdu jsme měření skutečného auta nenašli. Plný plyn má na všech površích podobný prokluz, protože ho regulace
drží u vrcholu přilnavosti (`SLIP_PEAK`). Hra ji má vždy zapnutou. Bez ní se kola protočí, omezovač otáček motoru ale model nemá.

Brzdné dráhy jsou kalibrované, shoda proto není nezávislý důkaz. Zdroje: ADAC Autotest AT6469 a testy pneumatik. ADAC sám
naměřil průměr otáčení 11,2 m a způsob měření neuvádí. Laboratoř výše
srovnávala s touto hodnotou stopu vnějšího kola, její rejd (0,575 rad) byl proto malý; tady je 0,63 rad. Zjištěné rozdíly proti dnešnímu `roadPhysics.ts`: suchý asfalt 0,80
a brzdění 6,43 m/s² odpovídají zákonnému minimu, sníh 0,20 letním pneumatikám.

### Karoserie a zem

`car/carBody.ts` vytvoří těleso auta. Jeho kolider naráží do stěn, předmětů a jiných těles, ale výškové pole města vynechává
(skupiny `GROUND_GROUPS` a `CAR_GROUPS` v `PhysicsWorld.ts`; ostatní tělesa na poli stojí dál). Důvod: pole je po 3 m, na hraně
nábřeží ční až o výšku schodu do vozovky a světlá výška auta je 16 cm. Zem pro karoserii počítá `HullContact` v osmi rozích
stejným dotazem jako kola (`car/cityProbe.ts` nad `Collision.groundAt`): škrtnutí spodkem, ležení na boku a na střeše.
Schod vyšší než 35 cm nad spodkem karoserie auto zastaví, nevymrští ho a dá se z něj vycouvat. `impact` je rychlost nárazu
pro zvuk a poškození.

Zkouška na skutečných ulicích: `node tests/dev/car-city.mjs [--body=estate] [--kmh=40] [--at=x,z]` projede rovné úseky v okolí
hráče dvakrát, bez pole a s ním. Kolem Staroměstského náměstí při 40 km/h dojelo bez pole 129 ze 132 úseků, s polem 124:
pět úseků (tři na nábřežích, Na Rejdišti a Mánesův most) zastavilo auto jen výškové pole. Na zbylých třech auto zastaví
v obou případech, příčina není rozebraná. Náklon až 22° na nábřeží Edvarda Beneše není chyba kol, výškopis tam má u začátku úseku příčný sklon.

### Všechna auta z `carSpecs.ts`

`carFromSpec(spec, payloadKg)` převede každou ze 14 karoserií. Z tabulky bere hmotnost, náklad, výkon, těžiště, rozměry, kola
a rozchod (`track` v tabulce je polovina). Podle třídy dopočítá moment, převody, odpor vzduchu, setrvačnost a pružení. Dvě
zadní nápravy svozového vozu spojí do jedné. Rozložení váhy je zjednodušené na 50 : 50, počátek tělesa proto leží v půli
rozvoru a `cgZ` říká, o kolik je před středem karoserie.

Kontrola převodu: karoserie dostane hmotnost a výkon skutečného vozu a změří se.

| Vůz (karoserie) | 0–100 km/h model | výrobce | 100–0 km/h model | test |
| --- | ---: | ---: | ---: | ---: |
| [Opel Corsa 1.2 Turbo](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/opel/corsa/f/301658/), 96 kW (`hatchback`) | 8,2 s | 8,7 s | 34,0 m | 35,4 m ([TCS](https://www.tcs.ch/mam/Digital-Media/PDF/Auto-Test/test-de-voiture-opel-corsa-1-2-turbo-elegance.pdf)) |
| Škoda Octavia Combi 1.5 TSI, 110 kW (`estate`) | 8,5 s | 8,6 s | 34,2 m | 35,1 m (ADAC) |
| [VW Touran 1.5 TSI](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/vw/touran/ii/314766/), 110 kW (`mpv`) | 8,7 s | 8,9 s | 34,3 m | – |
| [Škoda Kodiaq RS 2.0 TSI](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/skoda/kodiaq/2generation/337819), 195 kW (`suv`) | 6,0 s | 6,3 s | 35,1 m | – |
| [VW Transporter T6.1 2.0 TDI](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/vw-nutzfahrzeuge/transporter/t61-facelift/322486/), 110 kW (`van`) | 11,7 s | 11,2 s | 36,9 m | – |
| Hasičský vůz, 298 kW, 15,5 t (`fire`), 0–65 km/h | 17,5 s | 16–20 s (`VEHICLE-DYNAMICS.md`) | – | – |

Účinnost pohonu nákladních vozů (0,58, zahrnuje řazení) je nastavená podle rozpětí u hasičů a u SUV podle Kodiaqu, tyto dva
řádky proto nejsou nezávislý důkaz. Brzdnou dráhu dodávky, SUV a MPV od výrobce ani z testu doloženou nemáme, u nákladních
vozů a sanitky je přilnavost pneumatik odhad.

Hodnoty herních aut (hmotnost a výkon z tabulky, prázdná, suchý asfalt):

| Karoserie | 0–50 km/h | 0–100 km/h | 80–0 km/h | průměr otáčení |
| --- | ---: | ---: | ---: | ---: |
| hatchback, coupe, liftback, sedan, estate, taxi, police | 3,3–3,5 s | 8,0–8,9 s | 22–23 m | 10,4–10,7 m |
| mpv | 3,5 s | 9,1 s | 22,9 m | 11,5 m |
| suv (pohon všech kol) | 2,4 s | 7,0 s | 23,8 m | 11,2 m |
| van, responseVan | 4,1–4,2 s | 12,6–13,2 s | 24–25 m | 11,9 / 13,2 m |
| ambulance | 5,3 s | 18,3 s | 24,7 m | 13,6 m |
| fire | 7,7 s | – | 34,6 m | 16,8 m |
| wasteTruck | 13,4 s | – | 34,8 m | 18 m |

Průměr otáčení je podle výrobců zástupců tříd (katalog ADAC výše, u dlouhé dodávky
[T6.1 s dlouhým rozvorem](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/vw-nutzfahrzeuge/transporter/t61-facelift/319816/)),
u hasičů podle britské tabulky pro příjezd hasičských vozů (16,8 m mezi obrubníky,
[Warwickshire County Council](https://www.warwickshire.gov.uk/fire-safety-legislation/fire-safety-commercial-domestic-planning-applications/2)).
Kupé, sanitka a svozový vůz jsou odhad. `maxSteerAngleRad` z tabulky by osobním autům dal 12–13 m, hasičům 22 m. Všech 14 karoserií prázdných i naložených
projde slalomem 50 a 120 km/h (nákladní 85) na suchu i sněhu s náklonem pod 4° a po puštění volantu se srovná.

### Napojení na `Vehicles.ts`

Zapíná se adresou `?carphys=1`, bez ní jede auto arkádově jako dosud. Týká se jen `v.carSpec`; kola, koloběžky, plavidla,
letadlo, provoz a zaparkovaná auta se nemění. Bez načteného Rapieru, za povodně a s vypnutou fyzikou zůstane arkádová jízda.

`car/PlayerCar.ts` drží těleso, kola a dotyk se zemí. `VehicleManager` ho vytvoří pro řízené auto a po vystoupení nebo výměně
vozu uvolní. Snímek vypadá takto:

1. `begin` vrátí polohu po posledních krocích fyziky. Když mezitím jiný systém změnil `v.speed`, `v.pos` nebo `v.heading`
   (mise, kurýr, náraz od provozu, test), převezme to na těleso.
2. `Vehicles.drive` pro ni jako dosud vyřeší tunel, stěny, stromy a ostatní auta (`groundCollision` s poškozením), vodu
   a strmý výstup.
3. `settle` přenese výsledek na těleso (ubere jen rychlost do překážky) a vrátí polohu mezi pevnými kroky, takže je pohyb
   plynulý i na 144 Hz.
4. Vstup řidiče se použije v následujícím `physics.update`: `PhysicsWorld` volá `beforeStep` a `afterStep` kolem každého kroku.

Obraz je proto o jeden snímek za simulací, auto, kamera i řidič stejně. Do předmětů naráží auto tělesem, kinematický kvádr
z `PhysicsProps` pro něj nevzniká. Stěny města má auto v Rapieru vypnuté (`WALL_GROUPS`), jinak by náraz řešily dva systémy.

Kola nahradila `roadSpeedAfterStep`, `steeringAngleRad`, tlumení řízení a výpočet náklonu a klopení. `maxSpeed` a `reverse`
ze `SPECS` ubírají plyn (`limitPedal`). Povrch, mokro a sníh převádí `roadGrip`, led božského režimu ji násobí. Zákaz řízení,
únava, blinkry, majáky, světla, zvuk, póza řidiče a uložení hry se nezměnily. Auto na boku nebo na střeše se po 2,5 s
v klidu postaví na kola.

Kontrola ve hře: `node tests/dev/car-drive.mjs` (rozjezd, brzda, zastavení zvenčí, couvání, zatáčka, zeď s poškozením, předmět,
vystoupení; `--arcade` totéž s dnešní jízdou). `scenarios.mjs` a `props.mjs` prošly i s `?carphys=1`.

#### Nárazy do aut v provozu

Zasažené auto z provozu dostane těleso a kola jako hráčovo auto (`car/CrashedCar.ts`) a rychlost, kterou právě jelo. Náraz pak
spočítá Rapier: hybnost se rozdělí podle hmotností, řidič po 0,3 s brzdí. Stav a návrat drží `roads/Traffic.ts`
s čistou logikou v `roads/crashReturn.ts`.

- Tělesem se auto stane od rychlosti sbližování 1 m/s, najednou nejvýš čtyři. Páté auto, auto v tunelu a jízda bez `?carphys=1`
  mají dosavadní odstrčení.
- Půl sekundy po uklidnění se těleso uvolní. Řidič čtyři sekundy stojí a pak se plynule vrátí do pruhu. Do hráčova vozu v cestě nenajede.
- Po nárazu od 14 m/s, na střeše, otočené nebo daleko od pruhu zůstane stát s výstražnými světly a zmizí až mimo dohled.
  Vůz mise a pronásledované auto se po převrácení postaví na kola a vždy pokračují, jinak by mise uvázla.
- Rozhýbané auto předá náraz dalším autům v provozu.

Meze 14 m/s a čtyři sekundy jsou herní odhad. Rozhýbané auto zatím nenaráží do chodců, tramvají a odstavených vozidel
a provoz projede autem, které skončilo v sousedním pruhu.
Test `trafficCrash.test.ts` jezdí se skutečným Rapierem, ve hře je zkouší `node tests/dev/car-crash.mjs`.

**Než se to zapne všem:**

1. Jízda člověkem s klávesnicí, gamepadem a dotykem. Testy hlídají čísla a předvídatelnost, zábavu ne.
2. Letenský tunel projede auto oběma směry i s rozjezdem z místa před ústím (`car-drive.mjs --tunnel`). Dolní ústí se při
   načtení srovnává na skutečnou výšku nábřeží (`roads/letnaPortal.ts`), ve vydaných datech k němu vede svah až 50 %. Cyklostezka nad průčelím
   je proto za běhu posunutá o 2 až 5 m do svahu, aby se nepropadla se sníženým terénem, a troubu až ke stráni kryje travnatý zásyp (`LETNA_COVER`).
3. Měření `perf.mjs --runs=2` na referenčním iGPU.
4. Kola modelu ukazují prokluz i zablokování: běžný model každé kolo zvlášť, Ultra po nápravách. Stopy, kouř a zvuk pneumatik
   zatím chybí, mohou vzít `slip` a `angle` z `CarWheels`.
