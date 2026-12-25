# Pilot IPR 3D · import a párování

Část #550 · Plán pilotu

Část A vytváří samostatný offline doplněk pro severní frontu Nerudovy a obě části Hlávkova mostu. Hra soubory začne číst až v částech B a C. Webové připojení potřebuje jen stažení archivů. Převodník vyžaduje Node ≥ 18.19, závislosti z `package-lock.json` a systémový `unzip`.

```bash
ipr_raw=/cesta/k/data-raw
npm run data:ipr3d -- --raw="$ipr_raw"
npm run data:ipr3d:build -- --raw="$ipr_raw"
```

Stažení zapisuje do `data-raw/ipr-3d/` hlavního checkoutu. Čte pouze [list 57‑1 / Praha 7‑1](https://www.arcgis.com/home/item.html?id=bd7430489e404729b49b1f549fc3a323) (120 245 371 B, revize 17. 7. 2020, vydání ZIP 20. 11. 2023) a [balíček Mosty](https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c) (1 739 867 B, revize 10. 3. 2020, změna ZIP 17. 10. 2023). `sources.json` ukládá URL, ID položek, data, velikosti a SHA‑256. Převodník ověřuje oba archivy proti připnutým hodnotám, včetně velikosti a SHA‑256. Vstupní formát je Shapefile PolygonZ s tabulkou DBF v UTF‑8. Plný report vzniká v `test-results/ipr-3d/report.json`. Pro izolovaný běh lze vybrat `--out=/…` a `--report=/…`.

## Shody

Hodnocení pracovalo s 59 objekty v okně kolem Nerudovy a se třemi mostními objekty. IoU je plocha průniku dělená plochou sjednocení. U domů se měří překryv průmětu střechy s OSM včetně děr a vzdálenost těžišť. Kontrolní odstup hran a stěn je průměrná vzdálenost k nejbližší hraně OSM vážená délkou. K jeho výpočtu se používají též nádvoří a štítové stěny, proto může růst i při správně přiřazeném domě. Meze pro přijetí jsou IoU ≥ 0,65, odstup těžišť ≤ 3 m a náskok v IoU ≥ 0,15. Pokud si jednu střechu nárokují dva obrysy s IoU alespoň 0,50, dvojí nárok je nejednoznačný.

| OSM dům | IPR | IoU / druhý kandidát | Těžiště / hrana střechy / stěny (m) | Rozhodnutí |
|---|---:|---|---|---|
| `6336726`, Jánský sklep | 74279 | 0,893 / 0,004 | 0,57 / 0,66 / 0,81 | Přijat |
| `182671154`, U Černé Matky Boží | 74632 | 0,865 / 0,006 | 0,63 / 0,29 / 0,29 | Přijat |
| `182671142`, U Zlaté podkovy, č. 34 | 74424 | 0,856 / 0,012 | 0,18 / 0,38 / 0,53 | Přijat |
| `182671150` | 74483 | 0,791 / 0,010 | 1,68 / 1,53 / 1,55 | Přijat. Při zapojení ověřit lícování okapu. |
| `182671133`, U Zlatého kola | 74379 | 0,843 / 0,007 | 0,82 / 0,41 / 0,44 | Přijat |
| `2432482`, U Zlatého orla | 74562 | 0,873 / 0,018 | 0,68 / 0,41 / 0,79 | Přijat |
| `182671143`, Thun-Hohenštejnský palác | 74464 | 0,187 / 0,027 | 13,05 / 10,98 / 12,07 | Zamítnut. Kontrolní soused mimo pilot, navíc pod mezí překryvu. |

U mostu se porovnává sjednocený půdorys větví s rozšířením odpovídajícím herní desce. V průběhu společného úseku se po 10 m měří příčná vzdálenost těžišť řezů. Ta zohledňuje rozdílnou délku nájezdu lépe než vzdálenost těžišť celých půdorysů. Meze jsou IoU ≥ 0,55, příčný odstup ≤ 4 m a náskok v IoU ≥ 0,15. Přijetí potvrzuje identitu větve a je podmíněné doloženým ID IPR. V žádné ze dvou skupin neměl druhý kandidát kladný překryv. Nejednoznačná shoda se v reálném výřezu nevyskytla a je pokrytá syntetickou fixture.

| Část mostu | IPR | OSM větve | IoU / příčný odstup | Rozhodnutí |
|---|---:|---|---|---|
| Jižní | 1000515 | `4819574`, `170577485` | 0,814 / 0,12 m | Přijata. Jižní nájezd čeká na samostatné výškové ověření. |
| Severní | 1000547 | 11 větví, úplný seznam v [osm-links.json](../public/data/ipr-3d/osm-links.json) | 0,677 / 0,98 m | Přijata v okně pilotu. Rozsah nájezdu se liší. |

Okno obsahuje všech 52 desek jižní části a 184 z 227 desek severního objektu. Zbylých 43 leží na sever od pilotního okna v souřadnicích z −1349 až −1270 m. Osy přiřazených severních větví končí u z −1168 m. Pro část C platí schválené větve a jejich napojení, rozsah sítě se podle IPR nerozšiřuje.

## Kontrolní kóty

Vodorovný převod iterativně invertuje stávající českou transformaci `wgsToKrovak` z přípravy DMR 5G a volá `toLocal`. PROJ mřížky nejsou potřeba. Zpětný převod má u kontrolních bodů reziduum pod 1 mm. Absolutní výška Bpv vstupuje beze změny do výpočtu `y = Bpv − terrain.waterLevelAsl`, kde současný terén používá 185,1 m. Porovnání s vrstvou vyhlídek používá nezávislé vstupní souřadnice mimo importované budovy a mosty. Některé další záznamy (405, 6009, 6011) mají vzájemný rozdíl vložených zeměpisných atributů proti geometrii téměř 10 m. Příčina rozdílu nebyla ověřena. Při výběru kamery z této vrstvy použijte geometrii EPSG:5514. [ČÚZK, souřadnicové systémy](https://geoportal.cuzk.cz/Default.aspx?head_tab=sekce-03-gp&menu=333&mode=TextMeta&side=wfs&text=souradsystemy) · [IPR, vrstva Vyhlídkové body](https://gs-pub.praha.eu/arcgis/rest/services/urk/vyhl_body/MapServer/0)

| Bod | Poloha a zdroj | Kóta / odchylka | Způsob určení |
|---|---|---|---|
| Vyhlídka 404 | IPR E −744 394,764 / N −1 042 613,441. Atribut WGS84 50,08907787 / 14,39854823. | ΔXY 0,005 m. Atribut 252,8 m Bpv, herní y 67,7 m. | Rozdíl mezi `toLocal` pro atribut WGS84 a převodem z geometrie. Výškový atribut slouží ke kontrole odečtení data. |
| Vyhlídka 506 | IPR E −743 372,942 / N −1 043 063,612. Atribut WGS84 50,08632253 / 14,41355292. | ΔXY 0,005 m. Atribut 193,4 m Bpv, herní y 8,3 m. | Shodná metoda, druhá poloha mimo list pilotní fronty. |
| Nerudova 34, hřeben | IPR 74424, herní x −1646,20 / z −117,29. Katalog `surveyed-building-roofs.json` 242,70 m Bpv. | IPR 242,662 m Bpv, ΔZ −0,038 m. | Nejvyšší vrchol desek střechy. Katalog pochází z jiného zobrazení téhož zdroje, shoda ověřuje převod. |
| Nerudova 34, pata | IPR 74424, herní x −1639,87 / z −124,09. DMR 5G 226,19 m, herní terén 226,77 m Bpv. | IPR 224,42 m Bpv, ΔZ proti DMR −1,77 m. | Nejnižší vrchol stěny, porovnán bilineárně na témže XY. Kontrola pro výběr prahů a pochozích ploch. |
| Nerudova, ulice naproti 34 | 50,088537 / 14,398340. DMR 5G a herní terén. | DMR 225,98 m, herní terén 226,02 m Bpv, ΔZ +0,04 m. | Bilineární odečet z 5m GeoTIFF a ze zpracovaného `terrain.bin`. |
| Hlávkův, jižní nájezd | x 1134 / z −725, IPR 1000515 a `Bridges.deckAt`. | IPR horní průnik 192,59 m, hra 187,15 m Bpv, ΔZ +5,44 m. | Svislý řez přes zdrojové trojúhelníky a herní desku na témže XY. |
| Hlávkův, jižní těleso | x 1128 / z −780, IPR 1000515 a `Bridges.deckAt`. | IPR horní průnik 193,13 m, hra 192,10 m Bpv, ΔZ +1,03 m. | Svislý řez společným úsekem. Další průnik IPR má kótu 184,59 m Bpv. |
| Hlávkův, severní deska | x 1128 / z −1010, IPR 1000547 a `Bridges.deckAt`. | IPR 192,90 m, hra 191,15 m Bpv, ΔZ +1,75 m. Spodní průnik IPR 191,70 m. | Svislý řez deskou v místě nad vodou. |
| Hlávkův, severní nájezd | x 1131 / z −1109, IPR 1000547 a `Bridges.deckAt`. | IPR horní průnik 192,87 m, hra 191,15 m Bpv, ΔZ +1,71 m. | Svislý řez u nájezdu v místě společného pokrytí. |

Mostní plochy jsou v datech vedené společně jako `Most`. Horní průnik je kóta modelu v řezu. Pro část C je třeba ověřit výšky nájezdů, podhledů a pilířů proti ZPS/DI DTM a určit plochy vhodné pro vizuální převzetí. Kóty hráče, tramvaje a aut zůstávají v části A podle `deckAt`. [IPR, metadata mostů](https://www.arcgis.com/sharing/rest/content/items/ae7594eb61f347a39b97315a02445e21/info/metadata/metadata.xml?format=default&output=html) · [ZPS/DI DTM Praha](https://portal.dtm-praha-sck.cz/poskytovani-dat/zpusoby-poskytovani-prazskych-dat-dtm)

## Část C — Hlávkův most

Výdej ZPS (kresba a plochy) a veřejné DI pro Prahu 1, 7 a 8, stav **30. 11. 2026**, JVF DTM 1.5.0.2, odečet 11. 12. 2026. Poskytovatel IPR Praha / DTM hl. m. Prahy přes IS DMVS ČÚZK. Pražský portál řadí měsíční stavová data mezi otevřená data, obecné podmínky otevřených dat Geoportálu uvádějí CC BY 4.0 s atribucí „datový podklad © IPR Praha“. Hlavičky konkrétních archivů DMVS označují vydavatele, datum a typ sady. Samostatnou licenční doložku pro tento výdej jsme v nich nenašli. ZPS/DI slouží ke kontrole jednotlivých kót a obrysů. Archivy ani jejich vektorové vrstvy se s hrou nedistribuují. [Výdej IS DMVS](https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady) · [Způsoby poskytování DTM Praha](https://portal.dtm-praha-sck.cz/poskytovani-dat/zpusoby-poskytovani-prazskych-dat-dtm) · [Podmínky Geoportálu](https://geoportalpraha.cz/data-a-sluzby/otevrena-data)

Výšky jsou v metrech Bpv. XY původního řezu se převádí do EPSG:5514. U DTM je v tabulce nejbližší bod na příslušné 3D linii po lineární interpolaci. Odstup je vzdálenost této linie od řezu. DMR 5G se odečítá bilineárně z 5m GeoTIFF. U podrobného terénu IPR je odečet z trojúhelníkové sítě TIN (list `TER_Prah_6-1_shp`, vydání 9. 5. 2024, CC BY, „datový podklad © IPR Praha“). Oba terénní podklady mohou na styku nájezdu zachytit horní cestu a uprostřed pole popisují povrch pod konstrukcí. [DMR 5G](https://ags.cuzk.cz/opendata/) · [Metadata terénu IPR](https://www.arcgis.com/home/item.html?id=4e61cff9fad14031868f60e12d2a06ac) · [List terénu IPR](https://www.arcgis.com/home/item.html?id=9031555cbd6c40b9bbfbfbfc61f7fc82)

| Bod (herní x, z) | DTM Bpv, vodorovný odstup a ID | DMR 5G / terén IPR | Horní plocha IPR | Původní deska | Odchylka DTM od původní desky |
|---|---|---:|---:|---:|---:|
| Na jižním předpolí (1134, −700) | 191,84, 0,26 m, kolej `1000416371623`. Vozovka 191,72 a dolní cesta 185,59. | 191,75 / 191,80 | mimo model | terén 190,32 | +1,52 proti hernímu terénu |
| Jižní napojení (1134, −725) | 192,18, 1,29 m, kolej `1000416371523`. Okraj horní plochy 192,05, 1,58 m, `1000176432522`. | 191,91 / 192,23 | 192,59 | 187,15 | +5,03 |
| Jižní pole (1128, −780) | 192,80, 0,52 m, kolej `1000416371725`. Vozovka 192,61, 5,99 m, `1000414311665`. | 185,42 / 184,60 | 193,13 | 192,10 | +0,70 |
| Na ostrově (1128, −880) | 192,20, 5,30 m, osa vozovky `1000414311692`. Kolej 192,44. | 192,34 / 192,59 | mimo model | terén 192,32 | −0,12 proti terénu |
| Severní pole (1128, −1010) | 192,79, 0,36 m, vnitřní členění vozovky `1000218695699`. Kolej 192,82. | 181,99 / 180,60 | 192,90 | 191,15 | +1,64 |
| Severní napojení (1131, −1109) | 192,49, 0,10 m, vnitřní členění vozovky `100042169232`. Kolej 192,51. | 192,31 / 192,45 | 192,87 | 191,15 | +1,34 |
| Vltavská (1137, −1135) | 192,35, 0,22 m, okraj horní vozovky `1000224100789`. Dolní chodník 185,34. | 192,32 / 192,48 | 192,66 | 189,05 | +3,30 |

Jižní odchylku způsobovala výška původní desky odvozená od nižší vrstvy terénu. ZPS i DI potvrzují pojezdovou výšku přibližně 192,1 m Bpv. Horní průnik IPR je o 0,4 až 0,5 m nad touto výškou. Jedna průběžná deska používá zaokrouhlené kontrolní kóty vozovky a kolejí. Na Vltavské se větví a na souši se krátkými přechody napojuje na herní DMR. `Bridges.deckAt`, horní plocha, asfalt a koleje mají společnou interpolaci. Profil ZPS/DI je součástí hry a uplatní se i při chybějícím či poškozeném souboru IPR3. Ověřené dlaždice dodávají zaměřený podhled a obrysy podpěr. Při jejich výpadku dostane stejná deska náhradní podhled a podpěry. Ověření obou variant

V jižní části jsou v dávce vybrané rovné podhledy z IPR a tři podpěry. Poloha středního pilíře souhlasí s patkou ZPS `1000218314432` (délkové vymezení z −783 až −774 m). IPR obsahuje také spodní uzavírací plochu přibližně 177,58 m Bpv a další nízké plochy, jejichž tvar záměrně není použit jako pochozí ani kolizní. Na severu kontrola kót potvrdila ploché uzavření pláště IPR 191,70 m Bpv přes rozpětí, kde má skutečný most klenby. Severní klenby proto zůstávají modelované z oblouků opřených o osm půdorysů podpěr. Shodu průběžných podpěr s dokumentací ZPS ukazují mimo jiné obrysy `1000244933966`, `1000244933972`, `1000244933968` a `1000244933969`. Kolize má výškové vymezení každé podpěry. [IPR, metadata mostů](https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c) · Předlohy skutečných kleneb

## Formát a rozpočet

Dlaždice `IPR3` mají pořadí bajtů little endian, verzi u16, `tx` a `tz` i16 a počet objektů u16. Každý objekt má klíč, počet vrcholů a počet trojúhelníků u16. Vrchol tvoří trojice i16 v decimetrech v pořadí x/y/z. x/z se přičtou k počátku dlaždice (500 m), y je relativní k výškovému datu. Trojúhelník má tři indexy u16 a třídu plochy u8 (1 střecha, 2 detail, 3 most). Po ořezu se geometrie kvantuje a odstraňují se degenerované a duplicitní trojúhelníky. `manifest.json` propojuje klíče s ID IPR a otisky dlaždic. `osm-links.json` obsahuje původní ID OSM včetně otisků jejich vstupních souborů. [Licence herních dat](../public/data/LICENSE-DATA.md)

| Dlaždice | `world/` B / gzip B | Doplněk B / gzip B | Vrcholy / trojúhelníky doplňku |
|---|---:|---:|---:|
| `t_-4_-1` | 43 902 / 24 840 | 2 947 / 1 801 | 223 / 223 |
| `t_2_-2` | 23 319 / 13 957 | 10 979 / 6 450 | 798 / 881 |
| `t_2_-3` | 30 183 / 17 548 | 6 214 / 3 932 | 419 / 526 |

Tabulka uvádí gzip úrovně 9 ze systémového Node 18.19.1 se zlib 1.3. Největší doplňková dlaždice má 6 450 B při stropu 16 KiB, všechny soubory včetně manifestu a OSM vazeb mají 13 570 B při stropu 48 KiB. S binárkami Node 18.19.1 a 22.15.0 z npm vychází 6 808 B a 14 362 B. Velikosti komprese závisí na sestavení zlib. Distribuované bajty a jejich SHA‑256 se mezi těmito běhy shodují. Rozpočty zobrazení, LOD a průchodnost se měří při zapojení.

## Pokrytí a další etapy

Překryv polygonu `bbox` ze snapshotu hry z 1. 12. 2026 s oficiálním kladem 1 : 5 000 vychází na **41** mapových listů. Balíčky objektových budov jsou v metadatech pro **40** z nich (30 Praha, 10 Kralupy nad Vltavou). Jejich průnik s herní oblastí je **137,66 z 138,30 km² (99,54 %)**. Průnik mají **573 z 575** aktivních dlaždic hry, z nich 570 mimo tři pilotní dlaždice. Jde o dostupnost balíčku pro území. Úplnost budov a jednoznačnost shod se ověří v každé etapě. Mosty IPR mají samostatný celoměstský balíček. [Klad mapových listů IPR](https://mp.iprpraha.cz/arcgis/rest/services/Hosted/MAP_CUR_MAP_ML_5000_P/FeatureServer/0) · [Metadata budov IPR](https://www.arcgis.com/home/item.html?id=7e6316e95cfe4f36ae06bbfb687bf34b) · [Mosty](https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c)

Pilot má **osm přijatých vazeb**, **nula nejednoznačných vazeb** a **jednu zamítnutou budovu**. U dvou mostních těles bylo nutné samostatně rozhodnout o výšce desky a významu spodních ploch. Výsledky širšího vzorku, součet objektů, odhady podle listů a menší dávky pro rozšíření shrnuje navazující plán. Vyhodnocení pilotu a plán rozšíření

## Srovnání části C

Snímky před a po jsou ze stejných čtyř kamer, za jasného počasí 15. 6. 2026 ve 12:30. Vlevo je `main` (`0d60214a`), vpravo pilot. Příkaz `GAME_URL=… node tests/dev/ipr-hlavkuv.mjs` uloží záběry a počty vykreslení. Pro referenci slouží `--mode=main`, pro ověření chybějící dlaždice `--mode=chybi` a pro vynucení náhrady vícečetného kreslení `--no-multidraw`.

| Záběr | Hlavní průchod main → pilot | S `?multidraw=0` main → pilot | Dávka mostů main → pilot |
|---|---:|---:|---:|
| Mostovka | 58 / 186 955 → 58 / 186 460 | 66 / 187 053 → 65 / 186 896 | 1 / 14 666 → 1 / 14 356 |
| Štvanice | 58 / 184 279 → 58 / 183 764 | 62 / 183 863 → 64 / 184 334 | 1 / 15 916 → 1 / 15 606 |
| Hladina u severních kleneb | 59 / 179 521 → 59 / 178 946 | 63 / 179 335 → 62 / 178 920 | 1 / 15 884 → 1 / 15 574 |
| Jižní plavební rameno | 54 / 189 557 → 54 / 188 828 | 56 / 189 059 → 57 / 188 924 | 1 / 15 222 → 1 / 14 912 |

Dávka mostů v každém záběru používá jedno vykreslovací volání a má o 310 trojúhelníků méně. Počty celé živé scény v jednotlivých bězích zahrnují proměnlivý provoz. Při rozpisu jižního záběru bez multi_draw přibyla dvě volání chodců a ubylo jedno volání aut. Největší pozorovaný přírůstek v celé scéně byl 471 trojúhelníků. `budget.mjs` prošel 11/11 v Chromiu i Firefoxu na Mese.

`bridge-decks.mjs … hlavkuv` ověřil spojitou desku a největší odchylku 0,070 m od `deckAt` při stropu 0,12 m. Prohlížečový test projel oba směry autem, vzorkoval výšku obou směrů tramvaje linky 5 v polohovací funkci řidiče, přešel na Štvanici a projel člunem pod oběma částmi. V původní části C výpadek mostní dlaždice obnovoval tehdejší kóty. Následná oprava oddělila profil ZPS/DI od dlaždic IPR. Snímek od vody je před #529. Zkušební spojení se současnou větví #529 má konflikt v `Environment.ts`.
