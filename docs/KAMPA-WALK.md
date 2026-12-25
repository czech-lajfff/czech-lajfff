# Vycházka po Kampě

V telefonu otevři **Průvodce → Vycházka po Kampě → Navigovat na další zastavení**. Po příchodu pěšky se zobrazí krátký výklad a nastaví další cíl. V telefonu lze rozbalit všechny výklady včetně odkazů na jejich zdroje, navigaci pozastavit nebo dokončenou trasu projít znovu. Rozpracovaná vycházka platí v průběhu herní relace.

## Zastavení

Body leží na veřejných cestách. Zeměpisné souřadnice jsou WGS 84, v pořadí šířka a délka. Fotoaparát z první zastávky může zaznamenat stávající položku fotopasu **Kampa a Čertovka**.

| Místo a bod | Přístup | Ověřené tvrzení |
| --- | --- | --- |
| Čertovka u Velkopřevorského mlýna, 50.086170, 14.407780 | Veřejný nástup na kampanské straně můstku u styku [pěší cesty](https://www.openstreetmap.org/way/963919709) a [Hroznové](https://www.openstreetmap.org/way/515527722). | Čertovka sloužila jako uměle vytvořený náhon. Jeden z mlýnů u něj je doložen kolem roku 1400. [Pražský průvodce industriálními památkami, hl. m. Praha](https://bezpecnapraha.praha.eu/documents/d/pamatky/pruvodce_industrial_2074938#page=11) · [Prague City Tourism](https://prague.eu/cs/objevujte/kampa/) |
| Park na Kampě, 50.084445, 14.408235 | Parková pěšina západně od ulice U Sovových mlýnů, [OSM 27122512](https://www.openstreetmap.org/way/27122512). | Z někdejších samostatných zahrad vznikl veřejný park. Parková úprava probíhala v letech 1947–48 a scelování pokračovalo kolem začátku 50. let. [Ostrov Kampa, MČ Praha 1](https://www.praha1.cz/app/uploads/2018/07/1KampaHistorie.pdf) · [Prague City Tourism](https://prague.eu/cs/objevujte/kampa/) |
| Sovovy mlýny, 50.083954, 14.408183 | Pěší ulice u areálu, [OSM 4704639](https://www.openstreetmap.org/way/4704639). | Jméno připomíná Václava Sovu, který zde dostal pozemek v roce 1478. Muzeum moderního umění v areálu bylo slavnostně otevřeno v září 2003. [Historie Sovových mlýnů](https://www.museumkampa.cz/sovovy-mlyny/) · [Výroční zpráva muzea 2003](https://www.museumkampa.cz/wp-content/uploads/2017/11/Vyrocni-zprava-2003-CZE.pdf#page=4) |

Přeměnu zahrad jsme kontrolovali na shodném výřezu Kampy v aplikacích Dvě Prahy a Archiv leteckých snímků. Na snímku z roku 1938 se mezi jednotlivými plochami mění členění a charakter porostu. Na snímku z roku 1953 je patrnější spojitá plocha s cestami. Ortofoto 2025 dokládá nynější parkový pás a polohu přístupových cest. Městský historický popis dokládá předchozí oddělení zahrad zídkami a poválečné scelování. Zmíněný návrh z roku 1910 na pokračování Malostranského nábřeží přes Kampu je plán, jeho nerealizování potvrzuje historický přehled Čertovky. [Dvě Prahy](https://dveprahy.cz/) · [Archiv leteckých snímků](https://map.iprpraha.cz/ortofoto-archiv/) · [Čertovka, Muzeum Karlova mostu](https://www.muzeumkarlovamostu.cz/cz/historie/stara-praha/certovka)

## Podklady a atribuce

| Použitá vrstva | Vydavatel a atribuce | Datum a územní pokrytí | Licence a užití |
| --- | --- | --- | --- |
| [Ortofoto Prahy 1938](https://gp-dc.iprpraha.cz/arcgis/rest/services/ort/ort_hist_1938/ImageServer) | IPR Praha, archivní snímky VGHMÚř Dobruška, © IPR Praha a © ČÚZK podle aplikace | Snímkování 1938, centrum Prahy, rastr 0,50 m | Metadata služby odkazují na Geoportál bez výslovné licence k redistribuci. Referenční porovnání. |
| [Ortofoto Prahy 1953](https://gp-dc.iprpraha.cz/arcgis/rest/services/ort/ort_hist_1953/ImageServer) | IPR Praha, archivní snímky VGHMÚř Dobruška, © IPR Praha a © ČÚZK podle aplikace | Snímkování 1953, celé území Prahy dle popisu vrstvy, rastr 0,50 m | Metadata služby odkazují na Geoportál bez výslovné licence k redistribuci. Referenční porovnání. |
| [Ortofoto Prahy 2025](https://gp-dc.iprpraha.cz/arcgis/rest/services/ort/ort_hist_2025/ImageServer) | IPR Praha, © IPR Praha a © ČÚZK podle aplikace | Snímkování 2025, Praha a nejbližší okolí, rastr 0,10 m | Metadata této položky neuvádějí licenci. Referenční porovnání. |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | © přispěvatelé OpenStreetMap | Distribuovaný herní výřez Prahy na main `85dea384`, stav 11. 12. 2026 | ODbL 1.0, pěší síť a odvozené souřadnice veřejných zastavení. |

Pro srovnání rastrů lze na všech třech službách použít stejný výřez `14.4066,50.0831,14.4097,50.08675` (WGS 84). Historické texty sloužily jako referenční fakta ověřená 11. 12. 2026. V balíčku jsou původní herní texty a záběry ze hry.

## Průchod ve hře



`tests/dev/cultural-walk.mjs` spouští vycházku v telefonu, projde podle pěší navigace všechna zastavení, nasnímá cíl fotopasu u Čertovky a ověří dokončení i nový start v angličtině. Z nástupu v Hroznové naměřil 26,9 m k Čertovce, 233,5 m dále do parku a 77 m k Sovovým mlýnům. Postava používá herní pohyb a kolize, sloupek v ulici U Sovových mlýnů obchází po pravé straně. Kontrolní body leží do 0,5 m od dosažené polohy na veřejné cestě.
