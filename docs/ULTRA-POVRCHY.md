# Povrchy úrovně Ultra

Domy, dlažba, střechy a památky v Ultra. Rozhraní úrovně popisuje [ULTRA.md](ULTRA.md), data licence `public/data/LICENSE-DATA.md`.
Nízká, střední a vysoká úroveň používají původní materiály; nic z tohoto dokumentu nestahují ani nepřekládají.

## Textury

`public/textures/ultra/<název>-a.webp` je barva (sRGB), `<název>-b.webp` normála x, y (OpenGL) a drsnost. Vrstvy skládá do pole textur
`src/world/ultra/surfaceArrays.ts`. Barva se používá jako odchylka od průměru vrstvy, odstín domu zůstává z dat.
Zdroje a převod: `tools/ultra-surfaces/build.py` (Poly Haven, CC0).

## Fasády (`src/world/ultra/facadeShader.ts`)

Geometrie domů se nemění: žádný nový draw call ani trojúhelník. `Buildings.ts` má pro Ultra druhou dvojici materiálů
(`useMaterials`), do které `addUltraFacade` vloží větev pro domy se styly 0–3, panel a holé zdi. Kostely, kanceláře, haly
a sgrafita kreslí původní větev a dostanou jen zrno, normály a drsnost povrchu a nový odraz ve skle.

- **Rozteč os a pater je stejná** jako v běžném shaderu. Sedí proto na LOD1, značky výloh, čísla domů i na požár.
- **Štuk** je výšková mapa `uRelief(u, v)` v metrech nad lícem zdi: šambrány, parapety, nadokenní římsy a frontony s konzolami,
  bosáž, lizény, sokl, kordonová a korunní římsa. Pohled jí prochází 18 kroky a pěti půleními, Slunce 10 kroky.
- **Otvory** se počítají přesně jako kvádr zapuštěný do zdi (okno 17 cm, dveře 30 cm, vstup do obchodu 42 cm, lodžie 1,15 m),
  včetně stínu ostění. Za sklem je pokoj nebo obchod (`uRoom`), záclony, závěsy, rolety a žaluzie.
- **Odraz ve skle** má jediné místo, `facadeReflection`. Oblohu bere z mapy okolí (`getIBLRadiance`, [ULTRA.md](ULTRA.md)), takže
  sedí na mraky, soumrak i lesk aut; pod ní je silueta protějších domů a rozmazaná ulice. Materiál by si lesk z téže mapy přičetl
  sám, na skle se proto jeho nepřímý lesk vynechá. Přímý odlesk Slunce zůstává.
- **Sklo je společné** pro domy, Hrad i podrobné památky ve všech úrovních (`world/windowGlass.ts`): ve dne tmavý základ a odraz, v noci
  nejvýš 1,4 % odrazivosti (`glassNight`), aby reflektor na průčelí neudělal z oken šedé plochy. Každá tabulka je trochu jinak
  nakloněná (`paneTilt`). Bez mapy okolí (nízká až vysoká úroveň) kreslí odraz `streetMirror`: střechy, oblohu a v noci světla ulice.
  Rozsvícené okno si drží světlou místnost (`GLASS_LIT`), aby pod reflektorem nepotemnělo; výlohy se zbožím a místnosti
  nakreslené shaderem Ultra (`gRoom`) zůstávají beze změny, za neosvětleným oknem jsou záclony slabě znát (`GLASS_ROOM_MAX`).
- **Stáří**: vlhkost od země, stékance pod parapety a římsami, prach na hranách, na vysokých holých zdech cihly.
  Síla závisí na domu (`gHs`, odvozeno z barvy a výšky domu).
- **Opadaná omítka** na průčelí je výjimka (`WORN`): do 2,7 km od Staroměstského náměstí ji má asi 1,5 % domů, dál 7 %. Na 11 m zdi
  je nejvýš jedno místo: u země, pod okapem, nebo menší uprostřed, pokaždé jinak velké a v jiné výšce. Tvar vychází z polohy ve světě a směru zdi, stěny nároží se proto neopakují.
- **Počasí**: déšť čte `Buildings.wet`, sníh řeší `applySnow` podle nové normály, světlo lamp a nasvícení beze změny.
- Štuk se s dálkou zplošťuje (velikost pixelu 3–7,5 cm na zdi), zrno mizí dřív. Okna a místnosti zůstávají.

### Průjezdy (`passageVaults.ts`)

Průjezd zděného domu má v Ultra valenou klenbu, omítnuté stěny, portál a lucernu na řetězu. Portál je kamenný s římsou
a nárazníky, bosovaný z hrubých kvádrů, nebo omítnutý: oblouk v rovině průčelí s úzkým rámem v barvě domu. Brány Ungeltu mají tvar podle
fotografií (`KNOWN`). Západní brána je v OSM jen 6,3 m vysoký domek; `knownBuildings.ts` jí na všech úrovních dává výšku domu, ke kterému
patří, zdroj je u výjimky a stejná výška platí i pro vzdálený blok z `lod.bin`. V Ultra má do ulice nad branou v obou patrech trojdílné
okno s kamenným rámem (`FRONTS`); na fotografii je průčelí širší, v OSM má jen 2,95 m. Normála ve vrcholu klenby je mírně nakloněná: světlo lamp normalizuje její vodorovnou složku.
`planVault` bere hotový půdorys průjezdu (`PassagePlan`) a skládá příčné řezy mezi oběma stěnami, zvládne i lomenou trasu.
Rovný strop zůstává na křižovatkách průjezdů, ve slepých výklencích a u panelových a kancelářských domů. Mezi navazujícími průjezdy
dvou domů portál není. Otvor, kolize a světlo lamp se nemění, klenba a portál leží před původní sítí. Každá dlaždice s průjezdem přidá
do 160 m jeden draw call; stín nevrhá.

**Podloubí** historických domů (`ultra/arcadeVaults.ts`) má křížovou klenbu v každém poli, ob jedno pole lucernu na řetězu se skutečným světlem a na volném
nároží kamenný pilíř, aby se výklad v podloubí nedotýkal okna na boční stěně. Podloubí ostatních domů má rovný omítnutý strop, který přijímá světlo lamp, a stejné lucerny.
Bez vlastního stropu, a tedy v noci tmavé, zatím zůstávají dostavby mezi podloubími (`links`) a chodby `halls`, i u historických domů.
Stěny a stropy průjezdů mají omítku a sokl z téhož shaderu (`uBare`).

### Odstíny, štíty a historické jádro

- **Odstíny domů** (`houseTones.ts`): dům bez barvy v datech má v síti jednu z 15 omítek `PLASTER_TONES`. Ultra každou přesně
  vymění za výraznější, ale střízlivý odstín (okr, losos, šedozelená, šedomodrá, slonová kost). Výměna jde po bajtech barvy
  vrcholů, takže je domu stálá, sedí na LOD0 i LOD1 a po vypnutí Ultra vrátí původní hodnoty. Barvy z OSM a z popsaných
  průčelí v tabulce nejsou a nemění se.
- **Štíty** (`gableFrames.ts`): z hotové sítě se dopočte svislice pod vrcholem, výška a šířka výplně (atributy `aGab` a `aGabEnds`,
  28 B na vrchol, jen v Ultra). Nad zdí s okny dostane štít lem, římsy a řady podkrovních oken, kolik se jich pod šikminou
  vejde; nad slepou zdí zůstane omítka s oprýskanými místy.
- **Okna nástaveb** (`gableFrames.ts`): stěna nad nižší střechou téhož domu (rozsahy vrcholů `GeoArrays.steps`) a výplň nad zdí
  s okny mají okna ve stylu domu, když je jejich rovná část vyšší než 2,6 m a delší než 4 m. Řada je po 2,9 m, stěna do 5,2 m má
  tedy jednu. Hladké zůstávají štíty nad slepou zdí k sousedovi, stěny se šikmou patou a skupiny stěn s půdorysem do 25 m²
  (výtahové hlavy, světlíky). Panelové domy se nemění.
- **Stékance** (`uStreaks`): tři vrstvy pruhů s náhodnou šířkou, délkou, polohou i sílou, asi polovina zdi je bez nich. Za deště
  tytéž pruhy ztmavnou a lesknou se.
- **Staré Město a Malá Strana** (`OLD_TOWN`): zubořez pod římsou, pilastry s hlavicí, šambrány s ušima, pole pod okny, kartuše
  a na části domů domovní znamení (malované pole bez námětu). Hladké domy tu dostanou některý z historických stylů, k okraji
  jádra výzdoba plynule mizí. Losuje se podle čísla domu (`GeoArrays.houses`, `addHouseDraws`),
  takže ji mají všechna průčelí domu stejnou i při různé výšce okapu. Zeslabí se až při pixelu 7–17 cm na zdi, aby byla vidět i přes náměstí. Památky kreslí jiný
  materiál, ty se nemění.

### Výklady podle druhu provozovny (`shopKinds.ts`)

- **Data:** `public/data/ultra/shops.json` (107 kB, 43 kB po kompresi, stahuje se jen v Ultra) má pro 10 994 provozoven z dlaždic druh a zavírací dobu
  ve všední den, v sobotu a jestli je otevřeno v neděli. Názvy ani značky v něm nejsou. Vytvoří ho `node tools/shop-kinds.mjs [osm.json]`;
  otevírací dobu má v OSM 7 221 provozoven, přečte se 7 034, ostatní mají obvyklé hodiny svého druhu (`USUAL`). Ve státní svátek platí nedělní hodiny. Supermarkety, obchodní domy a pasáže mají navíc bit svátečního zákazu prodeje
  (zákon č. 223/2016 Sb.) a v jeho dny jsou zhasnuté; prodejny potravin bez údaje mají stejný odhad 7–22 jako jejich dveře. Když se seznam nestáhne, výlohy mají obvyklou směs druhů a fasády zůstanou.
- **Druhy:** potraviny, oblečení, restaurace, kavárna, bar, lékárna, knihy, květiny, kadeřník, kancelář, víno, dárky, technika, nábytek, obyčejný
  obchod a prázdný výklad. Pole výlohy dostane nejbližší provozovnu téhož průčelí. Rušná ulice má výlohy i tam, kde mapa provozovnu
  nemá; ty jsou neutrální (obchod, dárky, kancelář).
- **Rozestavění** (`shopLooks`): kavárna, restaurace a obecný obchod mají po čtyřech, bar a pivnice po dvou (OSM je rozlišuje, pivnice má výčep,
  těžké stoly s lavicemi a tlumenější světlo). Ostatní druhy střídají barvu stěn, některé i stranu pultu. Nejbližší provozovna téhož druhu
  má vždy jiné; mezi dlaždicemi se to nehlídá.
- **Sváteční zákaz:** velké potraviny a oblečení mají vždy rozestavění 3, malé 0–2. Shader je tak pozná bez dalšího bitu v atributu, vzhled výlohy se u nich podle rozestavění neliší.
- **Svícení:** všechna okna jednoho podniku mají stejné hodiny, takže po zavření zhasnou společně a zůstane nejvýš tlumené světlo. Platí to i bez Ultra: tam má podnik nejbližší z šestnácti otevíracích dob (`ROOM_HOURS`).
  Vybrala je `npx vite-node tools/shop-room-hours.ts` ze stejných dat, tabulka `src/data/shopHours.json` má 15 kB (7 kB po kompresi). Ve všední den
  zavírá 92 % podniků nejvýš o hodinu jinak než v Ultra a 75 % ve stejnou hodinu. Doby jsou vybrané tak, aby zavřený podnik raději zhasl dřív: déle než v Ultra svítí jen 4 %. Podle téhož kódu svítí i okénka mezipatra a chodník před výlohou.
- **Podnik za rohem:** když na zeď s výlohou nedosáhne žádná provozovna, vezme si nejbližší do 8 m za jejím koncem (`SHOP_END_REACH`), jinak by výloha neměla ceduli a vnitřek by byl náhodný. Platí ve všech úrovních.
- **Uložení:** `aGab.xy` (druh 4 b, rozestavění 2 b na pole) a `aGabEnds` zdí s výlohou, které jinak patří jen štítům; nový atribut ani textura nepřibyly.
- **Vnitřek** kreslí shader bez geometrie: zadní stěna, kulisa uprostřed místnosti a zboží 45 cm za sklem.
- **Světlo:** svítí jen otevřené (`shopClock`, po půlnoci platí předchozí den), polovina zavřených má tlumené světlo a část obchodů mříž.
  Záře na chodníku (`Buildings.shopGlow`, `openFronts`) má jen úseky, kde je otevřeno; mapa světla se překreslí, jen když
  v jejím dosahu někdo otevře nebo zavře (kontrola po šesti minutách).
  Uvnitř i venku se zhasíná společně, 0–18 minut po zavírací hodině podle druhu.
  V ostatních úrovních se část podniků zavírá o 12 minut později.
- **Čas GPU** rozestavění změřený není; cíl je nejvýš 0,3 ms navíc proti výkladům bez nich, měří se před Betou.

### Úzké a slepé stěny, déšť

- **Úzké stěny**: okna mají zdi od 1,8 m (`MIN_PORTAL_WALL`), tedy i zkosené nároží a boky arkýře. Dřív začínala až na širší zdi.
- **Svah**: kde terén zakryje spodní část okna, má okno vyšší parapet. Dřív se vynechalo celé a na Mostecké zbyla holá zeď.
- **Slepé zdi** sousedů a štítů mají svislé pásy po komínech a vyspravená místa omítky, okna jim nepřibývají.
  Pásy jsou jen na zdi od země a na štítu, který na slepé zdi stojí, ne na nástavbách nad střechou.
- **Déšť**: zeď ztmavne odshora pod římsou a od země, pod římsami je pár mokrých stop v nepravidelných místech. Jinak je
  povrch jen o něco tmavší a hladší.

### Dvě stěny v téže rovině (všechny úrovně)

V OSM se půdorysy domů a jejich částí často překrývají: celý dům bývá zakreslený i uvnitř vyššího, věž stojí na podnoži se společnou hranou. Obě stěny pak ležely v jedné rovině a v dálce blikaly. [`coplanarWalls.ts`](../src/world/coplanarWalls.ts) ve workeru najde v každé dlaždici stěny se stejným směrem do 10 cm od sebe a nechá v každém místě jen jednu:

- **Dům celý uvnitř vyššího** se nekreslí, jen když ten vyšší stojí na zemi, nemá průchod, podloubí ani dvůr a jeho okap je nad celým menším domem. Dům s provozovnou zůstává.
- **Ostatní překryvy** se řežou přesně na hraně. Přednost má stěna s nižší patou, pak provozovna, stěna vpředu a nižší dům; stěna nad ní začíná až na jejím okapu. U podnože tak zůstane přízemí.
- **Bez škvíry:** uprostřed stěny smí krycí stěna stát nejvýš 3 cm vzadu, jinak zůstanou obě.
- **V dálce stejně:** bloky LOD1–3 používají stejná pravidla. Provozovny a paty částí domů v jejich datech nejsou, proto pořadí doplňuje [`sharedWalls.json`](../src/data/sharedWalls.json) (`npx vite-node tools/build-shared-walls.ts`, opakovaně do výpisu „změněno 0“, po každé změně dat města).

Ze 25,1 km takových stěn zbývá 2,2 km, hlavně mírně pootočené stěny s odstupem 3–10 cm. Neřeší se dvojice domů uložené v různých dlaždicích a štítové výplně nad okapem. [Test](../tests/unit/coplanarWalls.test.ts) projde celé město: za každým vynechaným kusem stojí jiná stěna, žádná provozovna nezmizí a v dálce je vidět stěna téhož domu. Na postavené síti celého města to potvrdily i paprsky zvenku a šikmo shora: ze 13 257 bodů na vynechaných kusech míjí plochu jen 20 a ty leží 4–6 m pod zemí.

Ve vrstvě LOD1 se zbytek ze dvou navazujících kusů kreslí u střech IPR jako jeden tvar L (šest vrcholů místo osmi). Dlaždice −1/0 se tak vejde do dosavadní rezervy dávky `iprLodReserve.json`.

**Stěny ve vodě** (`src/world/floodWalls.ts`, všechny úrovně): kde je hladina před stěnou výš než práh, chybí dveře, výloha i okna přízemí, která by ležela pod ní, a spodek zdi je kamenný sokl 35 cm nad hladinu. Místo dveří se opakuje sousední pole s oknem a místo zatopeného okna pruh zdi mezi okny, takže bosáž i omítka pokračují a první patro zůstává. Dveře u domu na břehu nejsou ani na stěně, před kterou terén klesá o víc než metr pod práh, a odkrytá podezdívka pod patou domu je z kamene. Rozhoduje se po jednotlivých osách průčelí podle hladiny 0,5–2 m před stěnou, jen uvnitř vodní plochy. Týká se asi 225 domů, z toho 35 lodí (Kampa, Čertovka, Troja, náplavky). Kde zeď nahradila zatopenou výlohu, chybí i vývěska a markýza. Vzdálené bloky se nemění.

### Cena

Měřit čas GPU na samostatné kartě zatím nebylo kde. Ze shaderu: zeď s výzdobou zblízka až 18 + 5 kroků pohledu, 10 kroků stínu
a 9 vyhodnocení výšky na normálu a kouty; 3–5 vzorků textur. Okno nejvýš 23 + 4 vyhodnocení výšky a jeden průchod místností.
Počet kroků klesá s velikostí pixelu (nejméně 3) a od 7,5 cm (při 1080p asi 80 m) odpadají; v historickém jádru
až od 17 cm (asi 180 m), tam je shader nejnáročnější. Textury fasád: 6 vrstev × 2 mapy × 1024², RGBA8 s mipmapami 64 MB na GPU,
2,7 MB ke stažení.

### Textury ve fragment shaderu

Řada karet dovolí 16 textur. Změřeno ve hře z přeložených programů (aktivní samplery, náměstí a ulice):

| Program fasády | dnes | se třemi stínovými mapami |
| --- | --- | --- |
| den | 6: povrchy 2, zrno, mapa okolí, odrazivost, stín | 8 |
| noc | 8: navíc dvě mapy světla lamp | 10 |

Nasvícení, sníh ani výlohy žádnou texturu nemají. Pravý sloupec je dopočet: každá další stínová mapa je jeden sampler.

### Vysoká úroveň beze změny

`?quality=high`, 1280 × 720, 10. 6. 2026 ve 14.00 a 22.36, `main` `16497ed9` proti fasádám (před přesunem na novější `main`),
draw cally / trojúhelníky domů včetně bloků v dálce, v závorce stínový průchod:

| Místo | den před | den po | noc před | noc po |
| --- | --- | --- | --- | --- |
| ulice | 31 / 266 440 (4 / 3 245) | stejně | 27 / 263 195 | stejně |
| náměstí | 31 / 221 454 (4 / 22 499) | stejně | 27 / 198 955 | stejně |
| Václavské náměstí | 27 / 199 623 (3 / 7 366) | stejně | 24 / 192 257 | stejně |
| nadhled | 32 / 291 902 (6 / 9 730) | stejně | 26 / 282 172 | stejně |

Terén, silnice a mosty jsou také shodné. V celém snímku se počty liší jen o vrstvy, které se hýbou nebo dočítají (lidé, auta,
holubi, tramvaje, lampy, u ulice i jedna vzdálená památka). Zdrojové kódy shaderů domů jsou bajt po bajtu stejné, takže
stejný je i jejich obraz. Moduly a textury Ultra se stahují jen v Ultra (`tests/dev/ultra.mjs`).

## Země (`src/world/ultra/groundShader.ts`)

Síť silnic, chodníků ani terénu se nemění. Materiály zůstávají tytéž, `groundPatch.ts` do nich v Ultra vloží větev s vlastním
klíčem programu, přeloží ji předem na dvojníkovi a po vypnutí vrátí původní shader.

- **Kámen po kameni**: vzor počítá shader (`ugStone`): řady velkých kostek ve vozovce, segmentové oblouky na náměstích, drobné
  kostky chodníků, pražská mozaika s tmavým lemem a kosočtverci, žulové desky, dlaždice, betonové pole. Každý kámen má vlastní
  velikost, výšku, sklon a odstín, takže se nic neopakuje. Textury dodávají jen zrno.
- **Hloubka**: zblízka jde pohled výškovou mapou (10 kroků) a Slunce vrhá do spár stín (3 kroky). Dál se vzor průměruje podél
  delší osy pixelu (4–9 vzorků, u desek od 2) a v dálce přejde ve střední barvu, aby se netřpytil.
  Úzké spáry desek, dlaždic a betonových polí se od šířky pixelu kolem spáry počítají přesným podílem v pixelu (`ugJoints`),
  takže se s dálkou jen zeslabí a nerozpadnou se na černé tečky.
  Drobná dlažba přechází v dálce na střední hodnoty vzoru, spáry dřív (od pěti pixelů na kámen) a odstíny kamenů později, jinak by na dvorech z výšky vznikalo
  moaré. Voda ve spárách se průměruje až po prahu, který dělí kaluž od kamene, takže mokrý chodník v noci nezrní.
- **Asfalt**: kamenivo, praskliny (tenká lomená síť s větvením) jen v popraskaných místech, zálivka, olejové skvrny, vyjeté stopy a nátěr přechodu ošlapaný hlavně ve stopách kol.
  **Obrubníky** jsou metrové kusy žuly, **poklopy** mají dezén a spáru, **kolejnice** leštěnou hlavu, žlábek a zálivku.
  Osy tramvajových kolejí (`src/roads/trackCurve.ts`, všechny úrovně) jsou křivky přes body OSM, nejvýš 0,45 m od původní lomené čáry. Lomená osa pro kreslení leží u křivky do 1 cm: dělí se jemně a přebytečné body se ubírají, takže rovná trať jich má málo a smyčka dost (ve všech dlaždicích 52 tisíc bodů místo 28 tisíc).
  Vychází z nich trať, trolej i tramvaj. Mosty, tunely a okolí Štefánikova mostu zůstávají přesně podle OSM a uhlazený úsek na ně navazuje v jejich směru.
  Pásy dvou kolejí vedle sebe (osy 2,6–3,3 m) se dotýkají, takže mezi nimi neprosvítá značení vozovky.
- **Obrubník se schodem** (`curbs.ts`): `roadGeometry.ts` staví schod jen u ulic, které mají v OSM značku chodníku. Většina ulic
  má chodník jako samostatnou cestu, vozovka se ho pak dotýkala v rovině. V Ultra se z hotové sítě dopočítá atribut `aCurb`
  (kde je kraj vozovky bez schodu a jak daleko je přechod) a shader kreslí vozovku paralaxou o 11 cm níž: žulový kámen, jeho
  stín a splavenina u kraje. U přechodu se schod snižuje na 2 cm, v křižovatce mizí. Přechod má
  jen celé pruhy a na obou koncích stejnou mezeru (`ZEBRA_FIT`), dřív poslední pruh končil uříznutý. Schod je **jen v Ultra a jen ve shaderu**:
  síť, kolize, draw cally a trojúhelníky se nemění, na nižších úrovních se nemění ani obraz. Atribut se počítá po jedné
  dlaždici za průchod a zabere 8 bajtů na vrchol silnice.
- **Předěly**: pěší pásy přes Staroměstské náměstí jsou v datech skutečné plochy s jinou dlažbou. V Ultra je po stranách lemují
  dva řádky větších tmavších kostek a tón pásu i náměstí je bližší, takže předěl nevypadá jako chyba.
- **Mokro**: voda stojí ve spárách a prohlubních (`gHollow`, drsnost 0,07), kameny nad ní jsou tmavší a hladší (0,24). Odraz
  samotný dělá mapa okolí a zrcadlení v obraze, sem patří jen drsnost, normála a barva.
- **Noc**: světlo lamp má v místě směr podle spádu mapy světla, reliéf kostek je proto vidět i v noci.

### Trávníky (`grass.ts`)

- **Zblízka stébla**: dvě pásma trsů kolem kamery (do 7 m po 13 cm, do 27 m po 22 cm), každé jeden instancovaný draw call. Trsy
  stojí v mřížce světa, takže se při chůzi neposouvají; jestli je pod nimi trávník, jakou má barvu a výšku terénu, čte vertex
  shader z malované země, masky materiálu a výškové mapy. Na dlažbě a v domech se trs smrští do bodu. Stébla se hýbou ve větru,
  pod sněhem se zkrátí, v lese rostou jen v ostrůvcích. Kreslí se, jen když je poblíž zeleň a kamera nejvýš 14 m nad zemí.
  Z kruhu se kreslí jen střed do 3 m a výsek, který kamera vidí (buňky jsou seřazené podle směru, `cellRange`), ne tráva
  za zády. Obraz se tím nemění, hlídá to `tests/dev/grass-cut.mjs`.
- **Dál textura**: trávník a lesní hrabanka z pole `uGnd`, barvu drží malovaná zem podle období; mlatové cesty mají štěrk.
- **Nábřežní zdi** (`quay.ts`): kvádry s vlastní velikostí, odstínem, zkosenou hranou a stékanci; vzor i pole textur sdílejí se zemí,
  síť je beze změny.
  Souřadnice kamenů v metrech dopočítá předem `quayMetres` do atributu `aQuay` (jen v Ultra). Staničení břehu má až 35 km,
  takže se měřítko nedá brát z derivací ve shaderu: zaokrouhlení Float32 z něj dělalo proužky a tečky na dlažbě náplavky.
  Na ohybech, kde se díl vějířovitě roztáhne, platí skutečné metry (koruna už v síti, náplavka a zeď v `quayMetres`), jinak by z kamenů byla prkna.
- **Mosty** (`bridgeSurface.ts`): vozovky a chodníky mají stejný asfalt jako ulice, chodníky mostu Legií mozaiku (OSM `surface=sett`),
  dlažba Karlova mostu a Čertovky větší kostky.
  Síť mostů se nemění, plochy se poznají podle barvy v dávce. V zimě je na nich udusaný sníh, na Palackého mostě a mostě Legií se
  stopami kol; kolejnice jsou čisté a sníh na zábradlí, římsách a náplavkách tlumí lampy stejně jako na zemi (`snowTame.ts`).
- **Cena**: 2 draw cally a nejvýš asi 800 tisíc malých trojúhelníků (jen Ultra), bez stínového průchodu. Na samostatné kartě
  nezměřeno, je to první místo k úspoře.

Textury: jedno pole `uGnd` (asfalt, kámen, beton, štěrk, tráva, hrabanka × barva a normála s drsností, 1024², 64 MB na GPU, 3,3 MB ke stažení
navíc ke kameni z fasád). Atlas běžných povrchů v Ultra odpadá, země proto nepotřebuje **žádný sampler navíc** a noční terén
se stíny zůstává na 16.

**Kraj dvou povrchů** (`groundMaterialMask.ts`, `groundMaterialAt` v `Terrain.ts`, všechny úrovně): bod masky nese číslo materiálu a na kraji
i podíl, který v něm materiál zabírá (bity 4–6). Hranice proto vede uvnitř bodu rovně a ne po jeho krajích. Shader čte stejné čtyři body
jako dřív, stahování se nemění. V Ultra to nahradilo hledání kraje podle barvy malované země.

**Podloubí zblízka** (`ultra/arcadeTrim.ts`, jen Ultra, do 30 m od kamery): před lomený oblouk z pěti kusů, který má síť domu ve všech úrovních, se
přidá obruba se čtrnácti dílky a zkosenými hranami oblouku i pilířů. Otvor zúží nejvýš o 7 cm, aby lomy zakryla. Celé okolí je jedna síť (160 trojúhelníků na otvor).

**Kraj trávníku** v Ultra: rozpitý pruh mapy mezi trávou a hlínou kreslí holou zem a do ní řídnoucí trávu, dřív v něm prosvítala světlá barva mapy.

### Sníh na zemi (`snowShader.ts`, `src/world/groundTread.ts`)

V Ultra nahrazuje rovnoměrnou bílou vrstvu z `Weather.ts`. Čerstvý sníh má drobný reliéf, odrazivost asi 0,69
místo 0,88, takže kresba nezmizí ani na poledním slunci. Na pěších cestách z OSM je sníh udusaný, šedší a místy z něj
vystupují kameny; před pulty stánků vánočního trhu a v kolejích kol je tmavá břečka, u obrubníku zůstává val. Shader dostane 24 nejbližších
úseček cest a 16 pultů jako uniformy (terén je v noci na hranici 16 textur), žádný sampler nepřibyl. Síť, kolize, draw cally ani
trojúhelníky se nemění, nižší úrovně mají původní sníh.

Cesty v parku a v lese nikdo neuklízí (`RoadRec.green`, označí je worker v `woodland.ts`). Od 5 cm sněhu na nich proto
zůstává souvislý udusaný sníh, šedší než okolí, a zem prosvítá jen místy uprostřed pásu. Chodníky, pěší zóny ve městě a pojmenované
pěší ulice v parcích (Vyšehrad, Kampa) zůstávají vyšlapané na dlažbu.

**Vozovka podle provozu:** třídu ulice čte shader z barvy asfaltu (`roadGeometry.ts`) a z dělicí čáry, šířka nerozhoduje (zahrnuje
i parkování). Na hlavní ulici kola vyjezdí koleje až na mokrý asfalt, okraj mají roztrhaný a podél nich leží matná šedohnědá břečka.
Boční ulice zůstává bílá, jezdí se v ní prostředkem a v kolejích místy vystupuje dlažba. Přes kraj pěších cest sníh přesahuje
nepravidelně; volný konec cesty zná shader z atributu `aCurb` (`curbs.ts`). Volný je jen konec, v jehož uzlu nevede žádná jiná
cesta, most ani kus ze sousední dlaždice (`freeEnds`). Konec u nenačteného souseda se dopočte jednou, až se načtou všichni sousedé.
Kde sníh pohltil okraj cesty, pás se nekreslí (`discard`): na křížení tak zůstane vidět vyšlapaný střed obou cest.

### Stopy a bláto (#1408, `src/world/groundPrints.ts`, `printLog.ts`, `ultra/printMap.ts`)

- **Kdo stopy klade:** hráč (boty, sáně, kolo, řízené auto), všechny postavy vykreslovače `game.people` (chodci, výpravy, fronty,
  zákazníci trhu, sedící), psi a auta provozu do 60 m od středu okna. Kdo stojí nebo sedí, má pod nohama jeden pár otisků; cestující
  ve voze stopy nedělají. Tramvaje, holubi ani zaparkovaná auta stopy nekladou.
- **Mosty:** otisk si pamatuje, zda leží na zemi, na mostovce, nebo pod ní. V místě, kde jsou obě vrstvy nad sebou, kreslí mapa jen
  tu, na jejíž úrovni je kamera. Mostovku Karlova mostu v Ultra kreslí `landmarks/stone.ts` ze stejné mapy (`printGlsl.ts`),
  ostatní mosty pásy silnic. Holá mostovka bez pásu silnice (materiál `Bridges.ts`) stopy neukazuje.
- **Stopy z doby před příchodem** (`trodden.ts`): po polích 16 m do 36 m od středu okna se vyplní otisky podle tras chodců, šířky
  cesty a rušnosti místa, na trhu i příchody k pultům. Mezi otisky jsou děti, ujetá pata, starší zaoblené otisky, občas
  kočárek a pes; kde chodí nejvíc lidí, leží pod nimi slabý ušlapaný pás. Totéž místo a trasy dají vždy stejné otisky.
  V poli je jich nejvýš asi 1 800 (`CELL_MAX`), jinak by se na náměstí slily do hladké plochy.
- **Záznam** (`printLog.ts`, bez three.js) drží posledních 6 000 otisků a 5 000 dílů stop kol, takže po návratu na místo stopy zůstanou.
  Husté sněžení je zasype za 25 minut, déšť zahladí otisky v blátě za 40 minut. Když sníh roztaje, záznam se smaže.
- **Mapa** 2048² (RG8, okno 48 m se středem 15 m před kamerou, bod 2,3 cm, 10,7 MB na GPU s mipmapami a 2,7 MB pomocná textura): R = stlačení, G = vyhrnutý okraj. Nové otisky se jen
  přikreslí, nejvýš jednou za 0,1 s, a stejné výřezy se přepočítají i ve zmenšených úrovních; celá textura ani její mipmapy se
  znovu nepočítají (na Mese 3 ms místo 43 ms, celé okno 28 ms; čas na grafické kartě není změřený). Celé okno se překreslí po posunu záběru o 7 m. Z výšky nad 70 m se nekreslí. Kreslí se jen za sněhu nebo mokra.
  Kontrola mapy bez hry (chyby WebGL, úrovně, shoda přikreslení s celým oknem): `tests/dev/print-map.mjs`, pár sekund.
- **Jas v noci:** nasvícený sníh se nad jasem 0,25 stlačuje (`ugSnowTame`), aby pod lampou zůstala vidět struktura a otisky.
- **Dech a odletující sníh:** v chladu lidem jde pára od úst, souvislý potrhaný proud vznikající vždy u skutečné polohy úst (rytmus podle id, v běhu rychlejší, do 14 m), krok a kola zvedají sníh. Rozhoduje `world/stir.ts`, kreslí `ultra/puffs.ts` jednou dávkou; jas podle oblohy a lamp v místě. Kontrola bez hry: `tests/dev/puffs.mjs`.
- **Cákance a listí:** krok do kaluže rozstříkne kapky a po hladině rozběhne kruhy, u kol v kaluži je souvislý nízký vějíř (kusy po stejných kouscích dráhy, na trávě nic) a za zadními koly průsvitná tříšť, která se do pár metrů rozplyne. Vějíř i korunku kolem boty tvoří `PUFF.sheet`: jeden kus nese desítky drobných kapek, které kreslí fragment shader (boty a kola se vypínají zvlášť konstantou `WATER` ve `world/stir.ts`). Kde kaluž je,
  počítá `world/puddles.ts` stejným vzorcem jako shader země. Na trávníku a v lese krok na podzim vyhodí spadané listí (zeleň z malované země).
- **Bláto:** v trávě a na nezpevněných cestách hlína po dešti ztmavne a leskne se; otisk je hnědý s vytlačeným okrajem a místy v něm stojí voda.
- **Sampler** přibyl jeden (`uPrints`): noční terén se třemi stínovými mapami jich má ve fragmentovém shaderu 15 z 16.
- **Chybí:** vysoká úroveň, tramvaje na přejezdu, holubi, vyšlapané zkratky a rozježděné krajnice, bláto na botách a autech, zvuk,
  přilnavost podle povrchu.

## Střechy (`src/world/ultra/roofShader.ts`, `roofRidges.ts`, `roofProps.ts`)

Šikmé střechy kreslí tentýž materiál domů, větev Ultra jen vymění kresbu krytiny. Síť střech se nemění.

- **Krytiny** jsou výšková mapa `uRoofH` v metrech: bobrovka s oblou hranou, břidlice, falcovaný plech a měď. Zblízka jde pohled
  8 kroky a třemi půleními, Slunce 4 kroky; od pixelu asi 3–9 cm přejde ve střední barvu.
  Šikmo viděná strana střechy má stopu pixelu protáhlou a reliéf na ní končí blíž než na straně ke kameře. Odstíny tašek a spáry
  proto pokračují průměrem čtyř vzorků podél delší osy stopy a hladká plocha má stejný průměrný jas jako kreslená taška, takže
  na hřebeni není skok (jen taška a břidlice, plech má vlastní čáry drážek).
- **Směr řad** se bere z normály a polohy ve světě, ne z `aFac`: zaměřené střechy z IPR mají trojúhelníky pootočené o zlomky
  stupně, směr i sklon se proto zaokrouhlují (3°, 1/12) a řady na sebe navazují.
- **Krytinu určují jen data** (`roof:material`, `roof:colour`, plochá střecha v OSM), ze sklonu se nedomýšlí. Tři čtvrtiny plochy
  střech v jádru jsou v síti vodorovné, protože se šikmá střecha do členitého obrysu nevešla; ve skutečnosti jsou šikmé
  a tašková zůstává i jejich kresba. Plech je tam, kde ho mají data. Svislé trojúhelníky ve střeše jsou štíty a boky vikýřů,
  také s taškou.
- **Vodorovná plocha** má řady podél nejdelší hrany domu a hřebenáče na nejvýš třech nejdelších krajích, za které už nepřesahuje.
  Dva díly jedné střechy se proto nestýkají holou čarou a barva obou se drží blízko odstínu pálené hlíny (`CLAY`).
- **Hřebenáče a nárožní tašky**: `roofRidges.ts` najde v hotové síti vypuklé hrany mezi rovinami a uloží vzdálenost od nejvýš tří
  z nich do atributů `aGab` a `aGabEnds`, které střechy jinak nevyužijí. Paměť tedy neroste; výpočet zabere 10–20 ms na dlaždici
  v centru, jednou po načtení.
- **Stáří a počasí**: každá taška má vlastní odstín, místy vyměněná nebo přepálená, mech hlavně na severu a u okapu, na plechu
  slabé stékance a stojaté drážky čitelné i z dálky (čára s průměrem přes pixel, neblikají). Déšť krytinu ztmaví a vyleští, sníh řeší `applySnow`, na strmé krytině
  (od asi 52°) zůstává řidší poprašek, víc ve spárách, u hřebene a okapu. Podél okapu z obrysu domu běží plechový žlab.
- **Komíny, střešní okna a vikýře** (`RoofBatch.setProps`): místo kvádrů tři sloučené geometrie na stejných místech, pro každý druh
  jeden draw call. Komín má spárované cihly nebo omítku, hlavici a keramické nástavce, vikýř okno s příčlemi a vlastní stříšku.

Podíl krytin v okruhu 220 m, plocha v půdorysu, střechy z OSM bez tvarů IPR (`main` měl všude barvu z dat):

| Místo | šedá v prvním kroku střech | šedá teď | taška teď | měď a břidlice |
| --- | --- | --- | --- | --- |
| Malá Strana | 57 % | 5 % | 93 % | 2 % |
| Staroměstské náměstí | 54 % | 9 % | 88 % | 3 % |

Zubatý okraj dvora v ploché střeše na Malé Straně (kamera `strechy`, OSM 60026) je v datech: vnitřní obrys má výstupky 0,5–0,9 m po
1,5 m. Vyhladit by ho šlo jen změnou dat nebo sítě na všech úrovních, proto zůstává.

## Kontroly

`tests/unit/ultraFacades.test.ts` složí běžný materiál i materiál Ultra a ověří, že se vložily všechny kusy shaderu. Když se
v `Buildings.ts` změní text, na který se vkládá, `addUltraFacade` vyhodí výjimku a test spadne.
`tests/unit/ultraGround.test.ts` totéž hlídá u silnic a terénu, i že počet samplerů nenaroste a vypnutí vrátí původní shader.

`tests/unit/ultraCurbs.test.ts` ověří, kde obrubník vznikne a kde ne.

`tests/unit/ultraRoofs.test.ts` ověří díly střech, jejich výměnu a vzdálenosti od hřebenů.

## Snímky

`node tests/dev/ultra-surface-shots.mjs [složka] [místa] --quality=ultra|high --states=den,nizke,noc,dest,snih`; kamery jsou v
`tests/dev/lib/ultra-views.mjs`.

Sníh (23. 12., Mesa v cloudu): střechy před a po,
Staroměstské náměstí a za soumraku,
břečka u stánků, ulice s kolejemi kol
a za soumraku, Staré Město z výšky.
Nedostatky: otisky bot na náměstí vypadají zblízka (asi do 6 m) spíš jako vyvýšené hrudky, na ploché střeše je zblízka znát
pravidelný tečkovaný rastr tašek a zasněžený strom s rozsvíceným osvětlením je za soumraku přesvětlený.

Svislé štíty s krytinou nemají skvrnitý poprašek, sníh drží jen ve spárách a u horní hrany, kde ji síť střechy udává:
před a po.

Střechy (vlevo `main`, vpravo po úpravě; shora červen, prosinec, déšť): u Staroměstského náměstí,
Malá Strana, komíny a vikýře na Vinohradech.

Úzké stěny a déšť (vlevo `main`, vpravo po úpravě včetně nových střech; shora červen, prosinec, déšť):
Staroměstské náměstí, Mostecká.

Země (vlevo `main`, vpravo po úpravě; shora den, noc, déšť): kostky na Staroměstském náměstí,
vozovka a přechod, chodník v Karlově.

Druhý krok (vlevo `main`, vpravo po úpravě; shora den, noc, déšť): domy na Staroměstském náměstí,
pohled přes náměstí, Malá Strana.

První krok, srovnání před a po (vlevo `main` v Ultra, vpravo fasády; shora den, noc, déšť):
ulice, okna zblízka,
Staroměstské náměstí.
