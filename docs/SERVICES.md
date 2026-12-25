# Data pro mise: služby

1. `node tools/fetch-osm-services.mjs` stáhne samostatný snímek Overpass do
   `data-raw/services.json`. Při chybě nepřepíše minulý snímek.
2. `npm run data:services` offline sestaví **jen** `public/data/services.json`.
   Používá aktuální `public/data/roads.bin`: při změně grafu znovu sestavte
   služby a ověřte `npx vite-node tests/dev/services-routes.ts`.
   Cesty lze změnit přepínači `--raw=`, `--roads=`, `--fixes=` a `--out=`.
3. V konzoli hry spusťte `console.table((await window.game.loadServices())?.sites)`.
   Bez snímku vrátí načtení `null`. Velká mapa používá body tohoto souboru pro značky IZS a vjezdové cíle. [Docházkové cíle](#docházkový-vzorek) mají samostatný katalog.

Výstup v1 ukládá stabilní ID OSM, druh, pěší cíl `door` v lokálních metrech
[x,z] a `drive` (hrana, metry od začátku hrany a přesné x,z projekce).
Neukládá žádná jména. Dveře jsou mapovaný vstup na objektu či domě obsahujícím
bod služby, nikoli libovolný nejbližší vchod v okolí. Bez vstupu se místo
vypíše mezi vynechanými. `doorSource` rozlišuje mapovaný vstup, ruční výběr
a přibližný herní cíl u fasády. Vjezd je navigační bod na sjízdné síti,
nikoli záruka skutečného povolení vjezdu.

Ruční opravy v `tools/data/services.json` používají klíč `typ/id` OSM;
nové místo nezávislé na OSM má klíč `manual/…` a vyžaduje `kind` a `door`.
Volitelná pole: `skip`, `kind`, `door`, `road` (vodítko pro jiný příjezd),
`estimated` a neveřejná poznámka `note` (neexportuje se do hry).
V opravách jsou dvojice **[šířka, délka] ve WGS84**.

Snímek OSM z 10. 12. 2026 není úplný registr. Pro výběr slouží mj.
[seznam stanic HZS](https://hzscr.gov.cz/hlavni-mesto-praha/organizacni-slozky),
[přehled základen ZZS](https://www.zzshmp.cz/vyjezdove-zakladny/),
[informace o urgentním příjmu FN Motol](https://www.fnmotol.cz/prakticke-informace/dobrovolnicke-centrum/kudy-k-nam/)
a [urgentní příjem FNKV](https://www.fnkv.cz/interni-klinika-urgentni-interni-prijem.php).
Stanice Sokolská, Holešovice, Smíchov a Krč doplnil 24. 12. 2026 dílčí běh nad jejich
obrysy z OSM (stejný den); ostatní záznamy zůstaly ze snímku z 10. 12.
Odhadnuté body u fasád nejsou polohou ověřených dveří. Geometrie pochází
z OSM (ODbL, viz `public/data/LICENSE-DATA.md`), nikoliv z plánků institucí.

## Potraviny

`npm run data:groceries -- --osm=data-raw/osm.json` vybere ze snímku OSM
`shop=supermarket` a `shop=convenience` a zapíše
`public/data/groceries.json`. Čte i vydané dlaždice, přestavba světa není
potřeba. Zařadí jen prodejny, které jsou v dlaždicích jako POI `shop` a mají
do 18 m stěnu domu: jen u nich `Places` založí dveře, kterými se dá vejít
a uvnitř nakoupit. Vchod je bod 0,9 m před nejbližší stěnou, protože OSM
polohu dveří u prodejen skoro nemá. V načteném okolí ho mapa nahradí
skutečnými dveřmi a prodejnu, ke které se nedá dojít, neukáže.

Snímek z 1. 12. 2026 má ve výřezu 927 prodejen. V souboru je jich 872,
z toho 170 supermarketů; 99 leží do 1 km od Staroměstského náměstí.
Otevírací dobu má v OSM 574 z nich.

Dveře, štítek u nich i mapa berou stav ze stejné funkce `groceryStatus`
(`src/activities/groceryHours.ts`):

- Rozpis z OSM platí přesně („otevřeno do 21:00“). Kde chybí nebo se nedá
  přečíst (dva zápisy s otevřeným koncem `14:00+`), zůstává odhad
  z `openingHours.ts` a text říká „obvykle“.
- Velké prodejny mají zákaz prodeje podle [§ 1 zákona
  č. 223/2016 Sb.](https://www.zakonyprolidi.cz/cs/2016-223#p1) (znění od
  21. 11. 2019, ověřeno 24. 12. 2026): 1. 1., Velikonoční pondělí, 8. 5.,
  28. 9., 28. 10., 25. a 26. 12. celý den, 24. 12. od 12 hodin. Neplatí pro
  prodejní plochu do 200 m².
- **Zjednodušení:** prodejní plocha v datech není, proto má zákaz každý
  supermarket a žádná večerka. Výjimku pro nádraží a zdravotnická zařízení
  má supermarket uvnitř jejich obrysu v OSM (jeden, hlavní nádraží). Výjimku
  prodejen u čerpacích stanic z dat nepoznáme.
- Údaj `PH` z OSM platí o všech svátcích, zákaz ale nikdy neruší.
- U zavřených dveří je jen text, bez klávesy E a bez tlačítka na telefonu.
  Popisek cíle nese otevírací dobu, přístupnost zůstává na mapě.
- Zákazník uvnitř dostane upozornění 10 minut před zavřením. Po zavření má
  ještě 5 minut na dokončení nákupu, potom vyjde ven; vchodem může odejít
  kdykoli. Běžící návštěvu drží zavírací doba platná při vstupu.

Ostatní obchody, pasáže, kavárny, restaurace, občerstvení, hospody a bary mají
skutečnou otevírací dobu v `public/data/shop-openings.json`
(`npm run data:openings -- --osm=data-raw/osm.json`): z 9 710 provozoven ji má
v OSM 6 306 a přečte se 6 113, z toho 3 138 obchodů. Soubor má 183 kB (48 kB po
kompresi) a stáhne se u prvních dveří obchodu nebo podniku. Kde údaj chybí nebo se nedá přečíst („po dohodě“), zůstává odhad
a text říká „obvykle“. O svátku bez vlastního údaje `PH` platí nedělní hodiny,
stejně jako ve výlohách, dveře ale říkají jen „ve svátek může být zavřeno“;
stejně tak odhad. Údaj `PH` a provoz 24/7 se ukazují přesně. Obchodní domy a pasáže mají sváteční zákaz.

Výlohy se řídí stejnými hodinami i stejným svátečním zákazem: zavřený
supermarket nebo obchodní dům 25. 12. nesvítí, večerka ano (`shopNow`
v `src/world/shopHours.ts`, podrobně [ULTRA-POVRCHY.md](ULTRA-POVRCHY.md)).
V Ultra má každá prodejna své zavírání zaokrouhlené na hodinu, bez Ultra
nejbližší z šestnácti dob. Samostatný život postavy (`src/auto/`) do obchodů
nechodí; kavárny, restaurace a hospody mu otevírá odhad podle druhu podniku,
ne skutečná otevírací doba na dveřích.

Cíl z mapy u dveří skončí do 3 m od nich hlášením „Jsi v cíli“ s názvem místa,
i když je zavřeno. Vzdálenost k němu ukazuje jen panel navigace u minimapy.

Na velké mapě jsou z dálky vidět jen potraviny nejblíž hráči, od přiblížení
8× všechny, které nezakryjí jinou značku nebo název.

## Docházkový vzorek

Rozhraní pro navazující práci je `currentWalkingServices()` v
[`src/data/walkingServices.ts`](../src/data/walkingServices.ts). Vrací ID,
kategorii, adresu, venkovní pěší bod v metrech, způsob jeho určení, stav
bezbariérovosti a zdroje s datem kontroly. Na velké mapě se vybírá kliknutím na značku nemocnice,
knihovny nebo potravin. Trasa k těmto značkám je pěší a osobní
s předností rozběhnuté mise. Stávající značka Týnského chrámu
vede k jeho již doloženému vstupu.

Pěší cíle doplňují stávající vjezdovou vrstvu `services.json`. Ve
Šrobárově je hlavní pěší vrátnice a v mapě současně existuje samostatný
bod příjezdu k urgentu. Pro úlohu, která vyžaduje příjezd sanitkou,
slouží nadále vjezdová vrstva. V katalogu je i záznam
o plánovaném pavilonu urgentní medicíny FNKV bez cílové souřadnice.
Výběr vyžaduje stav `current` a plánovaná zařízení se termínem
v herním kalendáři sama nepřepínají. Ve hře stav označuje existující
provozovnu a nikoli hodinu, kdy má otevřeno.
[Doklad plánovaného pavilonu, MZ ČR, 2026](https://mzd.gov.cz/wp-content/uploads/2026/05/145.pdf#page=1)

### Podklady a ověření vstupů

| Zdroj a vydavatel | Datace a pokrytí | Použití, licence a atribuce |
| --- | --- | --- |
| [Prognóza obyvatel a veřejné vybavenosti, IPR Praha](https://uap.iprpraha.cz/cisla/pov) | Stavová studie IPR Praha 2024 pro Prahu, bilanční územní celky a městské části. Výhled do roku 2050. | Oddělení stavového hodnocení a budoucích kapacit. Srovnání hranic pro potraviny 600 m a knihovny 800 m podle souvisejících map. Licence konkrétních výstupů k dalšímu výdeji nebyla ověřena. Použito jako reference, IPR Praha. [Podklady a analýzy](https://iprpraha.cz/vybavenost) · [Mapa 600m docházky k prodejnám](https://iprpraha.cz/assets/files/files/5042ef31ed27329df6c969fa7cdf3b33.pdf#page=11) |
| [Praha 15minutová, IPR Praha](https://gp-dc.iprpraha.cz/portal/apps/dashboards/fe26df1e33f24161b0043e7b720ea4e7) | Praha, prostorové agregace. Dashboard vydán 2. 12. 2024, aktualizován 9. 7. 2026. Poslední evidovaný zápis tematické služby 25. 6. 2026, samostatné datum základních vstupních dat těchto vrstev metadata nezobrazují. | V místě odchodu odečtena třída celkové vybavenosti a kategorie dostupnosti prodejen. Mapové služby jsou podle [pravidel hl. m. Prahy](https://geoportalpraha.cz/backend/getdokument/1) (část I, bod 8) pod CC BY 4.0, datový podklad © IPR Praha. [Celková dostupnost VV](https://gp-dc.iprpraha.cz/arcgis/rest/services/Hosted/KAM_DPP_Praha15min_TematMapy/FeatureServer/0) · [Dostupnost prodejen](https://gp-dc.iprpraha.cz/arcgis/rest/services/Hosted/KAM_DPP_Praha15min_TematMapy/FeatureServer/6) |
| [Atlas ÚAP, IPR Praha](https://uap.iprpraha.cz/mapy/atlas) | Průběžný prohlížeč pro Prahu. Mapy veřejné vybavenosti ÚAP 2024 mají uvedená podkladová data IPR 2023, souhrn je v mřížce 100 × 100 m. | Tematický kontext a druhy sledované vybavenosti. Licence exportu konkrétní použité mapy neověřena. Použito jako reference, IPR Praha. [Veřejná vybavenost v ÚAP](https://uap.iprpraha.cz/texty/800/1) |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Herní uliční síť ze snímku z 1. 12. 2026, samostatný snímek IZS z 10. 12. 2026, kontrolní odečet uzlů a obrysů 11. 12. 2026. | Souřadnice vstupů a obrysů ve výřezu hry. ODbL 1.0, © přispěvatelé OpenStreetMap. [Atribuce herních dat](../public/data/LICENSE-DATA.md) |

Na dashboardu se u bodu na Petřinách zobrazuje celková třída 5–6, u Flory
7–8. Pro oba body vychází kategorie prodejen 2. K reprodukci odečtu lze
v prohlížeči zvolit uvedené tematické vrstvy nebo dotázat jejich službu
v bodech WGS84 z tabulky níže. Agregace pomohla vybrat odlišné lokality.
Konkrétní cíle určila následující kontrola adres, vstupů a provozu.
[Podmínky vydaných otevřených dat Geoportálu](https://geoportalpraha.cz/data-a-sluzby/otevrena-data)

| Čtvrť a kategorie | Doložený pěší vstup, kontrola 11. 12. 2026 |
| --- | --- |
| **Petřiny a přilehlé Střešovice, nemocnice** | U Vojenské nemocnice 1200, bod před již ověřeným hlavním vstupem do nemocnice. Bezbariérový vstup podle podkladů nemocnice a #565. [Uzel 11244416469](https://www.openstreetmap.org/node/11244416469) · [Informace ÚVN](https://www.uvn.cz/cs/informace-pro-pacienty-uvn/informace-pro-handicapovane) |
| **Petřiny, potraviny** | Na Petřinách 1945/55, přízemní vstup z ulice Na Petřinách. Venkovní bod odvozený ručně na severní straně obrysu podle polohy vstupu na fotografii a vůči zastávce. Přesná poloha je odhad v řádu metrů, bezbariérovost prahu neověřena. [Aktuální adresa v roce 2026](https://www.letakyslevy.cz/billa/praha-6/billa-praha-6-na-petrinach-1945-55) · [OSM POI 308724912](https://www.openstreetmap.org/node/308724912) · [ŠJů, 28. 1. 2012, CC BY-SA 3.0](https://commons.wikimedia.org/wiki/File:Na_Pet%C5%99in%C3%A1ch,_obchon%C3%AD_centrum_Pet%C5%99iny_(01).jpg) |
| **Vinohrady, nemocnice** | Šrobárova 1150/50, hlavní vrátnice č. 1 pro pěší. Jde o vstup do areálu z ulice. Přesná poloha uzlu podle OSM dovede pěšky ke vrátnici. Bezbariérovost celého přístupu není ověřená. [Uzel 296802103](https://www.openstreetmap.org/node/296802103) · [Kontakt a příjezd FNKV](https://www.fnkv.cz/kontakt.php) |
| **Vinohrady, knihovna** | Korunní 2160/68, hlavní vstup od Korunní, podél schodů je alternativní nájezd. Orientační venkovní bod před průčelím určený z obrysu a fotografie, přesnost v řádu metrů. Bezbariérový vstup potvrzen provozovatelem a mapováním. [Obrys 42733220](https://www.openstreetmap.org/way/42733220) · [Městská knihovna](https://m.mlp.cz/pobocky/korunni/) · [Přes bariéry](https://www.presbariery.cz/cz/item/9333-mestska-knihovna-v-praze-pobocka-korunni) · [Alena Pokorná, 27. 6. 2017, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Knihovna_Korunn%C3%AD_02.jpg) |

Weby provozovatelů a dokument MZ ČR slouží jako reference k provozu
a popisu vstupu, licence k jejich dalšímu výdeji nebyla ověřena. Atribuce
a licence referenčních fotografií jsou v tabulce.

### Výpočet na pěším grafu

`npx vite-node tests/dev/service-walks.ts` použije herní `RoadGraph`
v režimu `foot`, včetně přichycení obou konců na povolenou pěší hranu
do 60 m. Výsledný čas je vzdálenost na síti plus oba přípojné úseky,
dělená herní rychlostí 1,4 m/s. Srovnání vychází ze dvou konkrétních bodů,
bez měření doby čekání na přechodech či sklonů tras.

| Výchozí místo (šířka, délka) | Cíl | Vzdušnou čarou | Po grafu | K hraně na začátku / konci | Chůze |
| --- | --- | ---: | ---: | ---: | ---: |
| Petřiny, u Stamicovy (50.08887, 14.35550) | Hlavní vstup ÚVN | 507 m | 1 061 m | 2,3 / <0,1 m | 12,65 min |
| Totéž | Potraviny | 777 m | 897 m | 2,3 / 7,0 m | 10,79 min |
| Vinohrady, okolí Flory (50.07800, 14.46124) | Pěší vrátnice FNKV | 1 029 m | 1 218 m | 3,2 / <0,1 m | 14,54 min |
| Totéž | Knihovna | 859 m | 1 049 m | 3,2 / 4,5 m | 12,58 min |

Knihovna v městské metodice používá pásmo 800 m. V našem vzorku je
tato konkrétní pobočka od Flory dál již vzdušnou čarou. U Petřin má
vybraný obchod delší trasu než 600m pásmo. Agregovaná kategorie 2 vychází ze všech sledovaných prodejen.
Herních 897 m popisuje jediný vybraný vstup.
[Metodika dostupnosti knihoven](https://iprpraha.cz/assets/files/files/e17d8872ccba5381c2a52bf0616b487d.pdf#page=8)

**Mezera u ÚVN.** Západní testovací bod vede grafem přes Stamicovu
a Talichovu. ÚVN popisuje také příchod od tramvajové zastávky po
kratším přímém spojení do areálu. Kontrolní odchod ze stanoviště
`U858Z1P` v herním `transit.json` má k vybranému vstupu 344 m
vzdušnou čarou a 901 m po pěší síti. Trasa k jižnímu prahu je v grafu
dosažitelná, ale propojení doloženého severního vstupu s vnitřními
pěšinami si zaslouží další zaměření. Souřadnice zastávky jsou z herního
snímku GTFS (PID, prosinec 2026), podle [atribuce herních dat](../public/data/LICENSE-DATA.md).
[Příchod do ÚVN](https://www.uvn.cz/cs/kde-nas-najdete) · [Mapa areálu, Ministerstvo obrany, 2023](https://doarmady.mo.gov.cz/file/edee/ke-stazeni/brozury/acr-ubytovani-uvn-zdarma.pdf#page=2)
