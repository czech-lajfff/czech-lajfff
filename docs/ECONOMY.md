# Kariéra a útrata v Praze (#201)

Stav k 24. 12. 2026. Tabulku výdělků jsme srovnali s kódem: taxi jezdí podle pražského cenového výměru, kurýr, řidiči MHD a revizor dostávají mzdu za čas. Níže oddělujeme to, co se skutečně připíše do peněženky, od cen v Praze a od návrhů pro další verze.

## Kolik dá hodina hry

Hra negarantuje hodinovou sazbu. Příklady jsou **modelové směny, nikoli měření hráčů**: počet dokončení za 60 skutečných minut včetně hledání, dojezdu a čekání × částka za dokončení. Vše v Kč; příjmy před výdaji, pokud není uvedeno jinak.

**Hodinová mzda jde podle hodin, ne podle snímků.** Krok simulace je omezený na 0,05 s, takže pod 20 snímků za sekundu běží pohyb pomaleji než čas. Placený čas a odpočty na místě proto berou `GameTime.step` (`work` v `update`), lhůty a jízdní řád jízd dál jdou krokem simulace. Výplata ukáže rozpis „12 min × 200 Kč/h = 40 Kč“ (`activities/wage.ts`). Test `tests/unit/wageClock.test.ts`.

| Činnost a zdroj v kódu | Co se vyplatí dnes | Model za hodinu |
|---|---|---:|
| [Taxi](../src/activities/TaxiDuty.ts) | Taxametr 70 + 42/km + 7/min čekání (cenový výměr hl. m. Prahy č. 3/2026), nejvýš plánovaná trasa + 2 minuty čekání. **Real life, služební vůz:** jízdné patří firmě, řidič má 194/h za skutečný čas ve voze a spropitné 5/10/15 % za 3/4/5 hvězd. **Real life, vlastní zapsaný vůz:** celá tržba i spropitné, odečte se palivo a opotřebení za všechny kilometry ([podklady](#taxi-v-real-life)). Ostatní režimy: celé jízdné a spropitné. | Služební vůz, 4 jízdy po 2 km s pěti hvězdami: 194 + 4 × 23 = **286**. Vlastní vůz při stejných jízdách a 8 km bez zákazníka: 708 − 16 × 8,66 = **asi 570** |
| [Kurýr](../src/activities/courierLogic.ts) | 240/h za plánovaný čas zastávky (cesta, 10 minut na obsluhu, tašky), spropitné 13 nebo 6 za 5 a 4 hvězdy. Zpoždění odměnu krátí až na 40 %. Zrychlené tempo v aplikaci má vlastní herní sazbu 35 + 24/km. Malý nákup se platí stejně jako jídlo. | Celá hodina plánovaných zastávek: **240** + spropitné |
| [Tramvaj, autobus, trolejbus](../src/transit/driverJobLogic.ts) | Celá služba: 269,50/h za odjeté úseky jízdního řádu, u tramvaje minus postihy. Jedna jízda autobusem nebo trolejbusem má stejnou sazbu, jedna jízda tramvají odměnu za zastávky. | Hodina služby: **270** |
| [Lanovka na Petřín](../src/transit/FunicularDuty.ts) | 250,20/h za odpracovaný čas, nejvýš jeden interval na dokončenou jízdu. Tarif 6. stupně v [kolektivní smlouvě DPP](https://www.dopravniodborypraha.cz/assets/docs/kolektivni-smlouva-2026.pdf) (příloha, bod 2.2, od 1. 1. 2026). **Odhad:** smlouva lanovkáře do žádného stupně neřadí, šestý jsme zvolili sami. | Hodina služby: **250** |
| [Pěší brigády](../src/activities/jobs/shift.ts) | Letáky 200/h, údržba 160/h, stánek 150/h, mytí výloh 140/h za skutečný čas od příchodu na první místo, i s chůzí mezi zastávkami. Odchod jinam, budova, pauza a čas po deseti minutách bez úkonu se neplatí. | Hodina na trase: **140–200** |
| [Revizor](../src/transit/inspectorLogic.ts) | 256/h od nástupu do prvního vozu, po 10 minutách bez kontroly se čas neplatí. Z přirážek nic (podklady). | **256** |
| [Záchranka](../src/missions/AmbulanceJob.ts) | Mzda 466 Kč/h za skutečně odpracovaný herní čas výjezdu od přijetí po předání pacienta v nemocnici, zaokrouhleně na celé Kč; pauza se do mzdy nepočítá. Škody a průjezdy červené sníží jen hodnocení (případně odměnu nad mzdu), odpracovanou mzdu nekrátí. Zrušený, přerušený nebo vypršený výjezd nevyplácí nic. | 1 h skutečného výjezdu: **466** |
| Hasiči a technická pomoc (`src/missions/fireRating.ts`) | 339/h za čas výjezdu, nejvýš hodina na výjezd. 59 004 Kč měsíčně / 174 h, [hasič v pražské platové sféře 2025](https://nsp.cz/export/31/pdf?print=1). Pomalý dojezd, nárazy a plýtvání vodou ubírají jen hvězdy. | 1 h výjezdů: **339** |
| Policie (`src/missions/roadsideCheck.ts`) | 324/h za čas případu, nejvýš půl hodiny na případ. 56 308 Kč měsíčně / 174 h, průměr Policie ČR 2024. **Neověřeno:** částku máme jen z výsledku vyhledávání, stránka policie.gov.cz při kontrole 23. 12. 2026 neodpovídala. | 1 h případů: **324** |
| [Závod lodí](../src/attractions/BoatRace.ts) | Start 200 včetně závodní lodi. První tři místa 1 500 / 800 / 400, jinak 0. Sportovní cena, ne mzda. | Dva starty, druhé a třetí místo: 800 + 400 − 400 = **800**; bez umístění **−400** |
| [Výlet po Praze](../src/activities/tripLogic.ts) | Osm kroků dohromady 600 + 500 za dokončení; jízdenka, výstup a občerstvení jsou zvlášť. | Celý nový výlet za hodinu: **1 100** před výdaji; za už splněné kroky **0** |
| [Fotopas](../src/activities/Activities.ts), [zoo](../src/attractions/Zoo.ts) | Památka poprvé 100–400 podle dat; v zoo 80 za nový druh a 500 za komplet. | 4 nové památky po 150 = **600**; 4 nové druhy = **320** před vstupným. Po vyčerpání sbírky **0** |

### S čím porovnávat

- **Taxi:** pražský medián hrubé mzdy za rok 2025 pro širší skupinu řidičů osobních aut a malých dodávek včetně taxi byl [33 825 Kč/měsíc (CZ-ISCO 8322)](https://nsp.cz/export/4044/pdf?print=1). Při modelových 174 hodinách je to **194 Kč/h**, nikoli utržené jízdné. V Real life ji dostává řidič služebního vozu, pod vlastním vozem se od tržby odečítá palivo a opotřebení; provizi ani odvody simulace neúčtuje.
- **Kurýr:** za doručení neexistuje pražský tarif. [Český náborový údaj](https://explore.wolt.com/cs/cze/couriers) uvádí přes 300 Kč/h; [odměna za konkrétní nabídku](https://explore.wolt.com/cs/cze/couriers/learning-center) se ukazuje před přijetím. Herních 315 je podobná tržba, nikoli garantovaná čistá mzda zaměstnance.
- **Tramvaj:** [pražský dopravní podnik](https://www.dpp.cz/chci-do-dpp) uvádí po kurzu **269,50 Kč/h** plus příplatky; za červenec–září 2026 včetně příplatků asi 66 000 za 185 h, tj. **357 Kč/h**. Modelových 788 je přes dvojnásobek. V běžné hře to může zůstat odměnou za zastávky; ve skutečném životě platit čas služby.
- **Měřítko pro celé město:** [ČSÚ, Praha, 3. čtvrtletí 2026](https://csu.gov.cz/pha/prumerna-hruba-mzda-v-praze-3-ctvrtleti-2026): průměr 64 140 Kč hrubého měsíčně, tedy asi **369 Kč/h** při stejném modelovém fondu. Není to tarif žádné konkrétní profese.

### Taxi v Real life

**Přestup na letiště (#198).** Rodina s kufry jede taxíkem na parkoviště u Nádraží Veleslavín. Taxametr běží jen od nástupu do výstupu. Cesta pro rodinu se započítá pouze do odhadu času, k němuž se přidává pět minut na nástup a přestup. Přímá jízda k terminálu čeká na propojení silnic v regionu.

V městském výřezu `transit.json` linka 59 chybí. [Jízdní řád DPP](https://pid.cz/zastavkove-jizdni-rady/?cid=59&from=1799017200&type=trolejbus) ve směru Letiště uvádí první odjezd v 5:13 a poslední v 0:22 následujícího dne. [Vánoční jízdní řád](https://pid.cz/zastavkove-jizdni-rady/?cid=59&from=1797980400&type=trolejbus) mění poslední spoj po Štědrém večeru na 0:12 a po Silvestru na 2:22. Dispečink kontroluje návaznost při nabídce i při přijetí.

Platí jen v Real life (`taxiLicence` v `src/core/gameMode.ts`), ostatní režimy se nezměnily. Zdroje ověřeny 24. 12. 2026.

| Údaj | Hodnota | Zdroj |
|---|---|---|
| Průkaz řidiče | 1 000 Kč, pět let, od 21 let, bezúhonnost a řidičský průkaz | [Portál veřejné správy, S6984](https://portal.gov.cz/sluzby-vs/S6984) |
| Zápis vozu | 800 Kč přes Portál občana (jinak 1 000), nejvýš 30 dní, na přepážce obvykle hned; potřebuje koncesi | [S6910](https://portal.gov.cz/sluzby-vs/S6910) |
| Úřední hodiny | Evidence vozidel taxislužby, Škodův palác: Po a St 8–18, Út a Čt 8–15, Pá 8–11 | [Magistrát](https://praha.eu/uredni-hodiny) |
| Nálepka | žlutý kruh 90 mm s černým okrajem, zevnitř vpravo dole na čelním skle | [vyhláška 478/2000 Sb., § 11 a příloha](https://www.zakonyprolidi.cz/cs/2000-478) |
| Vůz bez taxametru | smí jen objednávky přijaté elektronicky s konečnou cenou předem a nesmí mít střešní svítilnu TAXI | [zákon 111/1994 Sb., § 21](https://www.zakonyprolidi.cz/cs/1994-111) |
| Mzda | 194 Kč/h | medián výše |
| Opotřebení | 5,90 Kč/km, od 1. 1. 2027 6 Kč/km | vyhlášky [573/2025 Sb.](https://www.zakonyprolidi.cz/cs/2025-573) a [301/2026 Sb.](https://www.zakonyprolidi.cz/cs/2026-301) |
| Benzin 95 | 34,70 Kč/l; od 1. 10. 2026 41,80; od 1. 1. 2027 39,70 | tytéž a [175/2026 Sb.](https://www.zakonyprolidi.cz/cs/2026-175) |
| Spotřeba | 6,6 l/100 km | průměr benzinových aut českých domácností 2021 podle [ČSÚ](https://statistikaamy.csu.gov.cz/domacnosti-a-automobily) (15. 12. 2022) |

Kilometr tak stojí 5,90 + 41,80 × 0,066 = **8,66 Kč**, od ledna 2027 6 + 39,70 × 0,066 = **8,62 Kč**.

Směna běží, jen když řidič sedí ve voze, tedy i při čekání na zákazníka. Končí ručně, nebo když je mimo vůz déle než 10 minut; čas mimo vůz se neplatí a mzda se vyplatí jednou. Po načtení pokračuje jen směna přerušená nejvýš před 10 minutami. Kdo jezdil před zavedením průkazu, má ho zdarma a jednou se mu ukáže, co se změnilo.

Zjednodušení proti skutečnosti:

- Úřad vyřídí žádost v úředních hodinách hned. Hodiny přepážky pro průkazy řidičů jsme samostatně neověřili, bereme hodiny evidence vozidel. O státních svátcích má zavřeno; omezení 23. a 31. 12. nemáme doložené.
- Neúčtuje se koncese, pojištění, daně ani odvody. Zkouška z místopisu se v simulaci neskládá.
- Vlastní vůz nejezdí na stanoviště a cena objednávky se zajížďkou ani čekáním nemění.
- Rozjetá jízda se po načtení neobnovuje, stejně jako dřív; směna i její odpracovaný čas zůstanou.
- Jízdy na letiště zatím nejsou.

### Placená služba hasičů, záchranky a policie (Real life)

Kdo nastoupí na stanici, dostává hodinovou mzdu za celou službu: za čekání do 60 m od vchodu (stojí-li služební vůz dál, až k němu), za čas ve služebním voze i za celý zásah, bez stropu. Odchod placení hned zastaví a po 15 minutách službu ukončí. Ohlášený výjezd se jako zásah počítá, až posádka nastoupí do vozu; do té doby platí totéž co při čekání a po 5 minutách ho převezme jiná posádka. Rozjetý zásah hasičů se platí jen do 100 m od vozu nebo místa zásahu, dál platí stejné pravidlo jako při odchodu od stanice. Vyplácí se jednou na konci, hodnocení základ nemění a odměny jsou zatím 0 Kč. Čas mimo simulaci se neplatí. Během služby už jednotlivé výjezdy nic nevyplácejí. Pravidla jsou v [serviceDutyLogic.ts](../src/missions/serviceDutyLogic.ts), sazby jsou stejné jako v tabulce výše. Mimo Real life platí dál odměna za výjezd.

| Složka | Placený čas | Střední doba mezi výjezdy posádky |
| --- | --- | --- |
| Hasiči | 24 h, z toho 16 h služby a 8 h neplacené pohotovosti ([zákon č. 361/2003 Sb.](https://www.zakonyprolidi.cz/cs/2003-361), § 53 odst. 5). Zásah v pohotovosti se v simulaci platí. | Sokolská 3,4 h (2 558 zásahů za rok 2024), Holešovice 3,8 h (2 313), Strašnice 5,5 h (1 608), Petřiny 7,1 h (1 233), Smíchov 7,3 h (1 206), Krč 8,0 h (1 092); jiná stanice 6,6 h (průměr deseti pražských stanic) |
| Záchranka | 12 h | 2,1 h |
| Policie | 10 h; při rovnoměrném rozvržení směna „zpravidla nepřesáhne“ 10 hodin (tentýž zákon, § 53) | údaj chybí, výjezdy samy nechodí |

- **Hasiči:** počty zásahů po stanicích uvádí [Statistická ročenka HZS ČR 2024](https://www.khk.cz/system/files/2025-06/rocenka_2024.pdf), s. 38, sloupec Celkem. Počítáme, že posádka cisterny vyjíždí ke každému zásahu své stanice. To je náš předpoklad, ročenka zásahy na vozy nedělí. Průměr nezahrnuje útvar na Pražském hradě.
- **Záchranka:** přes 146 000 událostí za rok 2025 ([Pražský patriot](https://www.prazskypatriot.cz/prazsti-zachranari-loni-resili-pres-146-tisic-udalosti-vzrostl-pocet-pacientu-transportovanych-na-jipky/)), ve dne 38 a v noci 31 výjezdových skupin ([ZZS HMP, červenec 2025](https://www.zzshmp.cz/aktuality/zachranna-sluzba-posiluje-v-praze-trvale-svuj-provoz-vyjezdove-skupiny-pribyly-v-ulici-28-pluku-v-uvn-a-v-bohnicich/)), tedy v průměru 34,5. Lékařské posádky se nepočítají, k pacientovi jezdí navíc. Od jara 2026 je posádek 39 a 33; roční počet událostí k nim ještě není. Délku směny uvádí přímo záchranka: posádky ve Strašnicích „budou sloužit ve 12hodinových směnách“ ([ZZS HMP, září 2018](https://www.zzshmp.cz/aktuality/prazska-zachranka-otevira-22-zakladnu-slouzi-zde-zachranari-specialiste-pro-urgentni-medicinu/)). Stejně dlouhé směny měl v dubnu 2025 i její [dispečink](https://www.zzshmp.cz/aktuality/srdce-prazske-zachranky-bije-v-novem-dispecink-zachranne-sluzby-prosel-kompletni-rekonstrukci-a-modernizaci-techniky-i-zazemi/). Novější údaj přímo o posádkách nemáme.
- **Policie:** počet výjezdů na jednu hlídku v Praze jsme nenašli a policie.gov.cz při kontrole 24. 12. 2026 neodpovídala. Číslo proto nevymýšlíme. Placená je hlídka v ulicích a kontroly, které hráč začne sám.

Rozestupy jsou náhodné se stejnou střední hodnotou (exponenciální rozdělení), denní dobu nerozlišují. Rozestup běží i během výjezdu; mimo stanici stojí.

### Co zatím nevydělává (#187)

[MissionRunner](../src/missions/MissionRunner.ts) je základ, ne další zaměstnavatel. Jednorázově při přechodu z aktivní do dokončené mise vrací základ po odečtení škody a 0/10/20 % podle hodnocení. Testovací nabídka není ceník. Záchranka (#193) vyplácí mzdu 466 Kč/h za skutečně odpracovaný herní čas výjezdu od přijetí po předání pacienta v nemocnici, zaokrouhlenou na celé Kč stejnou cestou jako ostatní práce; pauza se do mzdy nepočítá a škody či průjezdy červené sníží jen hodnocení (případně odměnu nad mzdu), ne odpracovanou mzdu. Zrušený, přerušený nebo vypršený výjezd nevyplácí nic. Hasiči (#196) a policie (#194) dostávají hodinovou mzdu podle tabulky výše, jakmile se do `main` dostane rámec misí. Směna taxi (#198) nahradila výplatu jízdného, není to druhá výplata.

Pro plán směn použít jako podklad pražské mediány 2025: [záchranář v platové sféře](https://nsp.cz/jednotka-prace/zdravotnicky-zachranar-bac5) 81 132/měs. (466/h), [hasič v platové sféře](https://nsp.cz/export/31/pdf?print=1) 59 004 (339/h), [odvoz a recyklace odpadu ve mzdové sféře](https://www.nsp.cz/jednotka-prace/delnik-pro-recyklaci) 39 313 (226/h). Přepočty při 174 h slouží jen ke srovnání, nepopisují rozpis směn. [Policejní nábor](https://nabor.policie.gov.cz/udelejte-prvni-krok) uvádí 32 900/měs. při nástupní přípravě (189/h, celostátní údaj); nepřebírat jako pražský plat specialisty. Před vydáním každé další profese doložit její vlastní sazbu a fond hodin. Revizor nemá dostávat podíl z pokut, záchranář prémii za počet pacientů ani policista odměnu podle počtu zásahů.

## Výdaje: hra a skutečnost

### Doprava

Dospělý, pouze Praha (P, 0, B); aktuální [tarif PID od 1. 1. 2026](https://pid.cz/neplatvicnezmusis/) proti [TICKETS](../src/activities/Economy.ts):

| Platnost | Hra | Aplikace | Běžná jízdenka | SMS (jen P, ne ve vlacích) |
|---|---:|---:|---:|---:|
| 30 minut | 30 | 36 | 39 | 42 |
| 90 minut | 40 | 46 | 50 | 55 |
| 24 hodin | 120 | 140 | 150 | 150 |

SMS neplatí v pásmech 0 ani B. V realistické relaci evidovat odděleně kanál nákupu, okamžik aktivace a interval platnosti: u [mobilní jízdenky](https://pid.cz/jizdne-a-tarif/jak-poridit-jizdenku/) začíná až minutu po aktivaci. Samotný nákup ani prodloužení konce staré jízdenky nestačí. Test kontroly v metru: v 59. sekundě neplatná, v 60. platná, stejně i po načtení. Okamžitou platnost lze ponechat jako zkratku mimo realistickou relaci.

**Rozdíl k opravě:** telefon má použít 36/46/140; automat má používat běžné jízdné, až hra rozliší prodejní kanál. Nyní jedna definice obsluhuje také [cestu na letiště](../src/airport/travel.ts): běžný spoj při platné jízdence zdarma, jinak nákup na 90 minut; zvláštní linka AE **200 Kč** odpovídá tarifu. Tento plán nemění tři částky bez souvisejících kontrol nákupu a zůstatku v testech economy, trip a golden.

- **Revizor:** [Metro](../src/transit/Metro.ts) i [povrchová MHD](../src/transit/Transit.ts) strhávají ihned **1 200**, i do mínusu. To odpovídá úhradě na místě; [PID](https://pid.cz/jizdne-a-tarif/pokuty/) stanoví v Praze 1 500 do 15 dnů a 2 000 základní přirážku. Hra nemá pohledávky po splatnosti; nezvyšovat okamžitou srážku na 2 000.
- **Taxi pro cestujícího:** herních 60 + 36/km bez čekání není současný městský tarif. Pro taxi s taxametrem se od 21. 10. 2026 [vrátil strop](https://ct24.ceskatelevize.cz/clanek/regiony/hlavni-mesto-praha/v-praze-opet-plati-cenova-regulace-taxisluzeb-s-taxametrem-378861) **70 nástup, 42/km, 7/min čekání**. Je to maximum, ne povinná cena ani mzda. Nižší pevnou nabídku v telefonu ponechat.
- **Půjčovné** podle [Vehicles](../src/vehicles/Vehicles.ts): auto/dodávka 150, elektrokolo 30, koloběžka 40, loď 300, šlapadlo 150, letadlo 1 500, služební taxi 0. Jsou to herní poplatky, nikoli skutečné denní či minutové sazby.

### Jídlo, nocleh, byt

| Výdaj | Ve hře | Srovnání a rozhodnutí |
|---|---|---|
| Jídlo a pití | [Interiéry](../src/interiors/Interiors.ts): rohlík se sýrem 45, voda 22, espresso 59, smažený sýr 210, svíčková 245. | [Pražská průměrná obědová útrata](https://www.edenred.cz/tiskove-zpravy/na-obed-uz-dve-stovky-nestaci) v září 2026 byla 229,70. Obě hlavní jídla jsou kolem ní; jednotlivé položky nejsou regulované ceny. Ponechat. |
| Nocleh | Hotel umožňuje odpočinek, na této revizi neúčtuje noc ani nerezervuje pokoj. | [Příklad pražského ceníku na 2026](https://files.previo.app/731024/img/KDS-cenik-hostel-2026_1.pdf): dospělý při dvou osobách na pokoji 750/os./noc + 50 místní poplatek. Nesrovnávat cenu za lůžko s celým pokojem. Převzít z #256 jeden výpočet ceny a jediný klíč k domovu, nikoli druhý hotelový ceník. |
| Byt | Pronájem ani koupě zatím nejsou v peněžence. | [Rent Index, Q3 2026](https://www.deloitte.com/cz-sk/cs/Industries/real-estate/collections/rent-index.html): příklad Praha 2, 512 Kč/m² za měsíc; 30 m² → **15 360/měsíc** bez připočtení služeb. Pro koupi: [prodejní průměr nových pražských bytů, Q3 2026](https://gatsbys.cz/zdroje/ceny-bytu-v-praze/) 186 408 Kč/m² → asi **5,59 mil.** za 30 m²; nikoli nabídka konkrétního bytu ani odhad ceny staršího bytu. |

### Vstupy a zážitky

[Kalendář atrakcí](../src/attractions/calendar.ts) eviduje plné vstupné; pro srovnání je důležité stejné místo nákupu i rozsah vstupenky.

- **Na pokladně sedí:** [zoo](https://www.zoopraha.cz/en/before-visit/admission-prices) 330 dospělý / 250 dítě / 150 důchodce / 1 000 rodina (70+ má zvláštní cenu 1 Kč); [botanická zahrada](https://www.botanicka.cz/pro-navstevniky/zakladni-informace/vstupne.html) 240 za venkovní část **i** skleník, online 210; [kasematy](https://praha-vysehrad.cz/cs/prohlidky/vysehradske-podzemi/kasematy-ke-gorlici/) 330 s průvodcem, online 295.
- [Hrad](https://www.hrad.cz/file/edee/cs/prazsky-hrad-pro-navstevniky/vstupenky/prazsky-hrad_cenik-vstupu_a3_cz.pdf) 450 je celý dvoudenní okruh, ne samotná Zlatá ulička. [Technické muzeum](https://www.ntm.cz/pro-navstevniky/prehled-vstupneho) 330, [Strahovská knihovna](https://www.strahovskyklaster.cz/en/for-visitors) 220, [zámek Troja v sezoně](https://www.ghmp.cz/vystavy/labyrint-krajina-vnitrniho-bloudeni/) 200, [hvězdárna](https://prague.eu/cs/objevujte/stefanikova-hvezdarna/) 120, [planetárium](https://prague.eu/cs/objevujte/planetarium-praha/) základní 299. [Kluziště](https://prague.eu/cs/akce/kluziste-vaclavske-namesti/) 200 za dvě hodiny + 150 brusle.
- **Mimo kalendář:** [Places](../src/activities/Places.ts) účtuje na Petřínské rozhledně 250 (ostatní věže paušálně 120), shodně se [základním vstupným na rozhlednu](https://prague.eu/cs/objevujte/petrinska-rozhledna/) 250 Kč (Prague City Tourism, ověřeno 22. 12. 2026); příplatek za výtah 150 Kč je jiná položka. Nepřenášet plošně na bludiště (ve hře 150, v první hodině obvykle 75).
- Další položky kalendáře: sedačka v zoo 40 mimo PID, Stromovka a Vítkov zdarma, vstup na pouť o víkendu 30. Lapidárium je zavřené (70 není současná prodejní cena); 250 za dosud neotevřené Hydropolis a 5 000 za soukromou fontánu jsou herní odhady, nikoli ověřené ceníky.

## Co má jít koupit a jak růst

Startovní hotovost je **1 500 Kč**. Příklad po opravě jízdného: denní jízdenka 140, oběd 210 a dospělé vstupné do zoo 330 nechají **820 Kč**. První hratelný cíl tedy není další povinná směna: je to volba mezi zážitkem a noclehem. V běžném režimu navrhujeme jako další cíle vlastní oblečení, ojeté auto s parkováním, později byt se šatnou a garáží. Základní práci i bezplatné aktivity musí jít spustit také po pokutě.

**Návrh hodností, ne současné odměny:** počítat samostatně za profesi; stupeň I po přihlášení, II po pěti úspěšných směnách, III po patnácti a průměrném hodnocení posledních pěti aspoň 4/5. Například kurýr: jednotlivá zásilka → dvě navazující zásilky → časovaná trasa s nákladním kolem. V MHD: krátká trasa → delší linka → výluková trasa a další typ vozu. U složek: základní služba → složitější výjezd → vedení směny se speciálním vozem. Cílem je nová činnost, ne násobič příjmu. Telefon ukáže chybějící směny, hodnocení i rekord; uniforma, odznak a denní výzva jsou viditelné odměny bez vlivu na tarif.

**Režim skutečného života (#257):** 1 Kč je 1 Kč, hodina služby trvá 60 skutečných minut. Jízdenka, cesta taxíkem, směna, nocleh i osmihodinový spánek trvají skutečně odpovídající dobu; žádný přeskok času, teleport za jízdné ani zkrácení měsíců spoření. Odpočinek navázat na stávající energii, hlad nepřidávat bez rozhodnutí vlastníka. Veřejné služby platit za odsloužený čas včetně čekání na dispečink; u zakázek vést tržbu a náklady zvlášť. Nepřipisovat offline mzdu. Oddělit majetek a rekordy od božského režimu, aby si hráč nepřenesl odměnu ze zrychlené trasy. Reálný byt je dlouhodobý cíl; dostupný domov zajistí nejdřív placený pokoj nebo nájem, ne snížení ceny bytu na pár směn.

## Navržené dílčí úkoly (v pořadí)

1. **Tarify a kontrola tabulek:** přecenit telefon PID a rozhlednu podle odkazů výše. Unit test pro všechny tři dvojice cena/platnost, 1 200 na místě a odměny z modelových příkladů; nákup má ukázat a odečíst stejnou částku také při cestě na letiště. Aktualizovat očekávání v prohlížečových scénářích. Ke konstantám uložit zdroj a datum účinnosti.
2. **Dokončení směny a výplata:** podle politiky relace #328 ověřit oprávnění před přiznáním. Každá směna má trvalé ID; dokončení tohoto ID, změnu zůstatku a účtenku uložit v jediném zápisu. Účtenku zobrazit až potom. Reload mezi zápisem a zobrazením jen obnoví účtenku: žádná další výplata ani mzda za dobu offline.
3. **Směny a kariéra po #187:** jediná výplata za dokončení, evidence minut včetně čekání, účtenka s bonusem a náklady. Na stejné trase zaznamenat tři hodinové směny na profesi a porovnat s modely; neladit podle nejlepšího průjezdu. V telefonu rozlišit náborovou nabídku, modelovou tržbu, náklady a skutečnou herní výplatu; nabídka ani tržba nejsou čistá mzda. Přidat tři hratelně odlišné stupně, aplikaci Práce a odznaky.
4. **Vlastnictví a domov po #256:** koupě jen při dostatku peněz, uložené vozidlo a parkovací místo, pokoj/nájem/vlastní byt přes jedno rozhraní domova. Test po načtení obnoví vlastnictví, polohu i šatnu bez nové platby.
5. **Nákupy s účinkem:** vstupenka otevře výstavu či představení, odemčená uniforma je v editoru, směnárna bez podporované měny nenabízí prázdný obchod. Při zrušení dialogu nic nestrhávat.
6. **Uložení a skutečný čas:** migrovat statistiky do `jobs`, majetek a domov do verzovaných polí; starý save začíná bez majetku, ne bez dosavadních peněz. Otestovat obnovení uprostřed směny bez opakované výplaty, skutečné vypršení pronájmu a oddělení režimů.

Případný účet pro #341 až po ověření atomické výplaty. Převod účet ↔ hotovost nemění jejich součet a není příjmem směny.
