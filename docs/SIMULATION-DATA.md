# Povodně 2002 a 2013 – archiv a prostorová kontrola

Katalog spojuje hodinový archiv Chuchle, referenční řezy a bodovou kontrolu rozlivu z roku 2002. Archiv průtoku lze prohlížet i v telefonu ve hře; prostorové údaje zde slouží jen k offline kontrole. Plán simulace.

## Prohlížení hodinových měření ve hře

Aplikace „Vltava · archiv“ zpřístupňuje záznamy QH za srpen 2002 a červen 2013. Posuvník vybírá jednotlivý hodinový záznam v časové zóně `Europe/Prague`; tlačítko skočí na nejvyšší hodinový průměr archivu. Graf má společnou svislou stupnici 0–6 000 m³/s, aby bylo možné porovnat oba roky. Data se při vykreslení nevyhlazují ani nedopočítávají.

Zobrazení je průvodcem naměřeným průtokem, nikoli přehráním záplavy: průtok v Chuchli není hladina ani hloubka vody v ulici a aplikace zatím nemění svět hry. Uživatel může otevřít přímý záznam ČHMÚ; licence a podrobnosti o výřezech jsou uvedené níže.

## Hodinový archiv Praha-Chuchle

ČHMÚ, Vltava, profil `0-203-1-200100`. [Popis formátu](https://opendata.chmi.cz/hydrology/historical/metadata/H_SCHEMA_HQ.json), [licence otevřených dat ČHMÚ](https://www.chmi.cz/-/kde-najdu-otev%C5%99en%C3%A1-data-%C4%8Dhm%C3%BA-), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Staženo 10. 12. 2026; výběr podle místních kalendářních dnů, bez změny jednotek a bez vyhlazení. Katalog má časové pásmo `Europe/Prague`, archivní značky zůstávají v UTC, hranice výřezu jsou `[od, do)`. Během obou výřezů platí SELČ = UTC + 2 h.

| Soubor ČHMÚ | Rozsah (SELČ, oba krajní dny včetně) | Hodinové řady (měření / archiv ČHMÚ) | Maximum QH (UTC) | Maximum HH (UTC) |
|---|---|---|---|---|
| [2002](https://opendata.chmi.cz/hydrology/historical/data/hourly/H_0-203-1-200100_HQ_2002.json) | 7.–20. 8. | QH: 336 hodin | 5 160 m³/s, 14. 8. 10:00, 11:00 a 12:00 | Řada chybí |
| [2013](https://opendata.chmi.cz/hydrology/historical/data/hourly/H_0-203-1-200100_HQ_2013.json) | 1.–10. 6. | QH a HH: po 240 hodinách | 3 040 m³/s, 4. 6. 03:00 a 04:00 | 544 cm, 4. 6. 02:00, 03:00 a 04:00 |

QH = průměrný hodinový průtok (m³/s), HH = průměrný hodinový stav (cm nad nulou téhož vodočtu). Maxima hodinových řad neurčují přesnou minutu kulminace. První vlna dosáhla v QH 1 540 m³/s 9. 8. 2002 v 08:00, 09:00 a 10:00 UTC. Údaj 782 cm ze [stanice ČHMÚ](https://hydro.chmi.cz/hppsevlist/download?lng=eng&seq=307225) je samostatný historický údaj, nikoli řada HH. Tentýž evidenční list uvádí nulu 186,51 m n. m., ale nedatuje její platnost pro jednotlivé roky. Proto ani prověřený HH 2013 nepřevádíme na absolutní kótu; už vůbec ne na výšku vody v centru. V katalogu není extrapolace ani náhradní měrná křivka.

**Srovnání s publikovanou kulminací:** [Hydrologická ročenka ČHMÚ 2013, tab. V.2](https://opendata.chmi.cz/hydrology/product/data/hydrological_yearbook/hydroyearbook2013.pdf#page=109) pro profil 200100 uvádí 5 160 m³/s a 782 cm v roce 2002 a 3 040 m³/s a 546 cm v roce 2013. Průtoková maxima se shodují s hodinovým archivem obou let; stav 546 cm při kulminaci 2013 není totéž co hodinový průměr HH s maximem 544 cm. Hodnota 3 210 m³/s pochází z [dřívější zprávy z 27. 6. 2013](https://mzp.gov.cz/sites/default/files/tiskove-zpravy/OTM_MZE_20130627.pdf) a nenahrazuje později vyhodnocenou kulminaci ČHMÚ.

Reprodukce výřezu (lokální soubory, při odlišném SHA-256 import skončí chybou):

```bash
curl -fSL -A docs-reference-check/1.0 'https://opendata.chmi.cz/hydrology/historical/data/hourly/H_0-203-1-200100_HQ_2002.json' -o /tmp/chuchle-2002-source.json
npx vite-node tests/dev/import-flood-data.ts -- 2002 /tmp/chuchle-2002-source.json > /tmp/chuchle-2002-cut.json
diff -u src/data/scenarios/chuchle-2002.json /tmp/chuchle-2002-cut.json
```

Pro rok 2013 nahradit všechny výskyty roku. Datum exportu, SHA-256 zdrojových bajtů a původ řad jsou v `src/data/scenarios/`. Import klíčuje podle `tsConID`; chybějící hodiny nedoplňuje.

## Referenční řezy

Pevné pracovní osy v `floodSections.ts` jsou WGS84 (stupně, šířka/délka). Body v korytě jsou kontrola **herního modelu**: identita úseku z `river.ts`/`riverPools.mjs`, klidová hladina v metrech nad herním y = 0 z `terrain.waterLevelAt`. [Původ výšek](RIVER.md) je DMR 5G © ČÚZK a dnešní plochy vody © přispěvatelé OpenStreetMap. Osy a kilometráž jsou pracovní reference, nikoli zaměřený povodňový profil. Kilometráž je orientační, z [mostní kilometráže toku](https://www.padlo.cz/reka/10/vltava/kilometraz.html) a [evidence Karlova mostu](https://www.lvvc.cz/databaze_mosty.php?UDALOST=79); není souřadnicovým systémem odečtu.

| Řez | Orientační ř. km (most / lokalita) | Klidový úsek a hladina | Intervaly polygonu rozlivu 2013 (m od prvního konce osy) |
|---|---|---|---|
| Kampa – Staré Město | 53 (Karlův most) | `staromestsky`, 0 m | 306–663 |
| Karlín – Štvanice | mezi 48,7 a 49,6 (Libeňský – Hlávkův most) | `stvanice`, −4,40 m | 131–503 |
| Libeň – Holešovice | 48,7 (Libeňský most, okolí) | `stvanice`, −4,40 m | 627–741, 765–970, 1054–1090, 1469–1626 |
| Holešovice – Trojský most | přibližně 46 (okolí Trojského mostu) | `stvanice`, −4,40 m | 819–1140 |
| Smíchov – Výtoň | mezi 54,5 a 55,2 (Palackého – železniční most) | `modrany`, +2,45 m | 557–791 |
| Troja – dolní zoo | pod Trojským jezem (méně než 45,58) | `troja`, −9,45 m | 0–554 (na začátku osy už uvnitř polygonu) |

**Dokumentovaný rozliv 2013:** datový podklad © IPR Praha, [Hranice rozlivu – povodeň 2013](https://geoportalpraha.cz/data-a-sluzby/09bf264e20ad4a6f8f85740024dce306), [licence položky CC BY](https://iprpraha.maps.arcgis.com/sharing/rest/content/items/09bf264e20ad4a6f8f85740024dce306?f=json) a [podmínky IPR](https://geoportalpraha.cz/data-a-sluzby/otevrena-data). Odečet z [vektorové vrstvy, WGS84](https://mp.iprpraha.cz/arcgis/rest/services/Hosted/TIV_CUR_TIV_VDS_ZAPLAVA_2013_P/FeatureServer/0/query?where=1%3D1&f=geojson&outSR=4326&outFields=*) stažené 10. 12. 2026 (SHA-256 `46eaa6b068af170f75ea60f4aef7eb0737f90ada029c36468fe3035134e638c0`). Průsečíky os s obvody a dírami polygonů; sloučení překrývajících se intervalů, přepočet podílu na délku osy v místních metrech podle `toLocal` a zaokrouhlení na celé metry. Metadata vrstvy neurčují metodu získání hranice, proto ji neoznačujeme za nezávislé terénní zaměření. Mimo polygon není automaticky sucho: vrstva například nepokrývá celé běžné koryto. Nejde o výškové měření ani o podklad pro tvrzení o přesnosti na 1 m.

V závěru řezu Kampa – Staré Město (`50.0872, 14.4171`) je kontrolní bod na vnitřní straně ochrany, mimo polygon 2013; pro rok 2002 je to kandidát na suchý bod podle územní evidence, ne zaměřený bod sucha. Pro rok 2002 je k dispozici bodová kontrola níže. Varianta [ZC_5160](https://iprpraha.maps.arcgis.com/sharing/rest/content/items/cd1aa9703e264a97b0e180ad61976d4a?f=json) je **model s kompletní ochranou**, nikoli zaměřená povodeň 2002, a položka neuvádí licenci. Ke srovnání obou let slouží [mapová zpráva IPR z 4. 6. 2013](https://iprpraha.cz/stranka/2203/mapa-protipovodnove-ochrany-v-praze-04-6-2013), nikoli jako zdroj pro export zaměřené čáry.

## Výluky, linie a seznam mezer

- **2002, územní evidence:** [ÚAP IPR 2014, kap. 714](https://iprpraha.cz/uploads/assets/soubory/data/uap2014/700_technicka_infrastruktura.pdf) dokládá, že etapa 0001 ochránila Staré Město a Josefov. [Technologická subkomise Prahy](https://praha.eu/documents/d/praha/x4_technologicka_subkomise_doc_447586), oddíl 3, rozebírá skutečné proniknutí vody do metra, ne úplnou časovou osu provozních uzavírek. [Změny MHD k 26. 8.](https://praha.eu/documents/d/praha/zmeny_mhd260802_doc_539512) jsou až po konci výřezu; nedokládají hodiny uzavření.
- **2013, provozní dokumentace:** [DPP, červenec 2013, str. 14–17](https://www.dpp.cz/data/leaflets/documents/2020-04-17-11-47-12_07-Cervenec.pdf#page=15) uvádí uzavření vybraných stanic 2. 6. nejprve s průjezdem a výluku úseků Dejvická – Náměstí Míru, Smíchovské nádraží – Českomoravská a Pražského povstání – Ládví ve 23:00 SELČ (21:00 UTC). Poslední preventivně uzavřené stanice znovu otevřely 9. 6. v 15:00 SELČ (13:00 UTC). Naopak průsak na Nádraží Holešovice 6. 6. je samostatně doložený incident. Jde o záznamy, nikoli úplný registr intervalů.
- **Linie 2013:** [mapa IPR](https://iprpraha.cz/stranka/2203/mapa-protipovodnove-ochrany-v-praze-04-6-2013) dokládá mapování bariér i pytlů k danému dni. [Otevřená linie „Protipovodňová ochrana“](https://iprpraha.maps.arcgis.com/sharing/rest/content/items/1a09887626a243aeab7910d3ab2477d2?f=json) má typ a druh ochrany, ale nemá rok účinnosti, čas montáže/demontáže ani korunu v absolutní kótě. Nekopírovat tuto vrstvu jako stav roku 2002 nebo 2013.
- **Zbývá získat:** historickou platnost nuly vodočtu a dobovou měrnou křivku; zaměřené podélné profily a kóty značek obou let s licencí; zaměřený maximální rozliv 2002; datované geometrie, absolutní koruny a intervaly účinnosti linií po úsecích pro oba roky; úplné hodinové záznamy výluk mostů, stanic a traťových úseků. Ze stávajících podkladů nelze odvodit přesnou hloubku v ulicích, překročení konkrétní zdi ani ověřit toleranci ±0,5 m.

Bez těchto podkladů jsou připravené údaje použitelné pro průvodce průtokem a kontrolní odečty, ne jako plnohodnotné přehrání povodně.

## Prostorová kontrola roku 2002 na Kampě a v Karlíně



### Podklady a využití

Vrstvy dohledané 11. 12. 2026 v městských aplikacích a jejich službách. Pro dotazy na data je použitý User-Agent `docs-reference-check/1.0`. [Záplavová území](https://atlas.geoportalpraha.cz/?composition=zaplavova-uzemi), [Atlas životního prostředí](https://map.iprpraha.cz/atlas-zp/).

| Podklad | Datum a území | Vydavatel, práva a použití |
|---|---|---|
| Kulminace 2002 | Srpen 2002, Kampa a Karlín | Dvě výšky hladiny citované ze zprávy Povodí Vltavy a DHI (2011), odkaz níže. |
| Dokumentovaný rozliv 2013 | Červnová povodeň 2013, Vltava a Berounka v Praze, výdej 10. 12. 2026 | Datový podklad © IPR Praha, CC BY 4.0. Otevřený vektor ke kontrole průniku bodů a mapovému výřezu. Metoda získání hranice není uvedena. [Položka NKOD](https://data.gov.cz/dataset?iri=https://data.gov.cz/zdroj/datov%C3%A9-sady/70883858/9352b87581e1979fa15a949ba3523599), [historická vrstva Atlasu](https://gs-pub.praha.eu/arcgis/rest/services/ti/historicke_povodne/MapServer/0). |
| Model Q100 s ochranou | Operační mapy 2009, Vltava a Berounka v Praze, 4 020 m³/s pod soutokem, výdej 11. 12. 2026 | Datový podklad © IPR Praha, CC BY 4.0. Otevřený vektor ke kontrole průniku bodů a mapovému výřezu. [Položka NKOD](https://data.gov.cz/dataset?iri=https://data.gov.cz/zdroj/datov%C3%A9-sady/70883858/f3e6c4e83ac374189ac0343c498529f9), [vrstva Atlasu](https://gs-pub.praha.eu/arcgis/rest/services/ti/zaplavy/MapServer/9), [export GeoJSON](https://mp.iprpraha.cz/arcgis/rest/services/Hosted/TIV_CUR_TIV_VDS_ZAPL_VLT_Q100_P/FeatureServer/0/query?where=1%3D1&f=geojson&outSR=4326&outFields=*). |
| Model Q2002 s kompletní ochranou, ZC_5160 | Položka z 4. 8. 2026, 5 160 m³/s pod soutokem Vltavy a Berounky, pražské záplavové území | IPR Praha, položka neuvádí licenci. Použita metadata k identifikaci modelu. Jeho geometrie ani historický rastr 2002 v mapě nejsou. [Položka ZC_5160](https://iprpraha.maps.arcgis.com/sharing/rest/content/items/cd1aa9703e264a97b0e180ad61976d4a?f=json). |
| Linie protipovodňových opatření | Pražský úsek Vltavy a Berounky, stav ve výdeji z 11. 12. 2026 | Datový podklad © IPR Praha, CC BY 4.0. Otevřený vektor odlišuje typy staveb, data zprovoznění dodávají doklady níže. [Položka NKOD](https://data.gov.cz/dataset?iri=https://data.gov.cz/zdroj/datov%C3%A9-sady/70883858/38f2b368c59616d5f018df49a6daacb7). |

Mapa používá výřezy otevřených vektorů IPR a současné koryto z herního `world/base.bin` (© přispěvatelé OpenStreetMap, ODbL 1.0). Vše je přepočtené do lokálních metrů hry, oříznuté a pro SVG zaokrouhlené na desetiny obrazového bodu. Průnik kontrolních bodů je odečtený před ořezem. SHA‑256 exportu Q100 je `9a112c9a9c18242d8adb60b8b0109eed6c5c0b4675fe545c764c23f72e50f7f6`. [Podmínky otevřených dat IPR](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [licence dat hry](../public/data/LICENSE-DATA.md).

### Hladina a terén ve čtyřech bodech

K místním řezům je přiřazená orientační hladina z bodů v Bpv v kalibračním podélném profilu DHI z července 2011. Pro Kampu přibližně **191,4 m Bpv ± 0,5 m** (červené značky u historických vodoznaků, odečet přibližně 191,2–191,5 m). Pro Karlín přibližně **189,0 m Bpv ± 0,6 m** (body metra u Vltavské přibližně 189,0–189,25 m, kontrola směrem k Libeňskému mostu). Nezávislou orientační kontrolou Karlína je 188,770 m Bpv na pravém břehu u budoucího mostu Komunardů–Thámova podle modelu IPR z roku 2016, s odchylkou 0,23 m od zvolené hladiny. Výšky jsou ruční odečty a přenos v rámci úseku. Modrá křivka v grafu patří modelu Q5300. Průtok Chuchle pomáhá určit dobu kulminace, místní kóty se z něj nepřevádějí. [Povodí Vltavy / DHI, PDF str. 19](https://www.pvl.cz/files/download/planovani-v-oblasti-vod/mezinarodni-spoluprace/label/B_HM_MPN_Praha.pdf#page=19), [studie Komunardů–Thámova, PDF str. 38](https://m.praha8.cz/files/usneseni/B6BKfguUTqDMhbakCMBHRQ%3D%3D/1_41%20-%20P85_Overovaci_studie_most__POUZE_ELEKTRONICKY.pdf#page=38).

DMR 5G © ČÚZK, CC BY 4.0, dlaždice `dmr5g_5514_-749700_-1046600_-739700_-1036600_5m.tif` z výdeje 1. 12. 2026 (SHA‑256 `7c9da7e762fd5ae7844062055e053690957a86206a8f364823cb6f31e22eb493`). WGS84 → S‑JTSK přes `wgsToKrovak` v `tools/fetch-dem.mjs`, bilineární odečet ze středů čtyř sousedních buněk 5m rastru. Pro `terrain.bin` (SHA‑256 `28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02`) stejný bod převedený přes `toLocal`, bilineární odečet herní mřížky a přičtení 185,10 m Bpv (herní nula). Hladina 2002 tak odpovídá y = +6,30 m na Kampě a +3,90 m v Karlíně. Herní rastr vzniká ze stejného zdroje, rozdíl měří zpracování mřížky. [Metadata DMR 5G](https://geoportal.gov.cz/php/micka/record/full/CZ-CUZK-DMR5G-V), [licence dat hry](../public/data/LICENSE-DATA.md).

| Bod | WGS84 (šířka, délka) | DMR / hra / hladina (m Bpv) | Hra − DMR (m) | Hladina − hra (m) a rezerva | Výšková kontrola 2002 | Rozliv 2013 / model Q100 |
|---|---|---:|---:|---:|---|---|
| 1 · nádvoří Sovových mlýnů | 50.0837590, 14.4083727 | 188,07 / 188,07 / 191,4 | 0,00 | +3,33 ± 0,80 | pod kulminací | uvnitř / uvnitř |
| 2 · Mostecká západně od mostecké věže | 50.0874119, 14.4056830 | 192,81 / 192,86 / 191,4 | +0,05 | −1,46 ± 0,85 | nad kulminací | mimo / mimo |
| 3 · dvůr východně od Karlínského náměstí | 50.0914091, 14.4502074 | 186,24 / 186,30 / 189,0 | +0,06 | +2,70 ± 0,96 | pod kulminací | mimo / mimo |
| 4 · svah Vítkova nad Pernerovou | 50.0896000, 14.4516549 | 231,49 / 231,84 / 189,0 | +0,35 | −42,84 ± 1,25 | nad kulminací | mimo / mimo |

Rezerva zahrnuje nejistotu přenosu hladiny, 0,30 m pro výšku DMR 5G a u hry navíc absolutní rozdíl proti DMR. V pásmu rezervy vrací katalog stav `uncertain`. Výškový rozdíl sám neurčuje přístup vody k bodu. Kontrola proto dokládá jen výšku terénu proti zveřejněné kulminaci, ne pozorovanou vodu v daném místě. Dnešní terén mohl být od roku 2002 upraven. Výsledek platí pro čtyři body, mimo polygon 2013 nelze potvrdit sucho. Karlínský dvůr leží pod kulminací 2002, přesto je mimo obě srovnávací vrstvy.

### Dostupnost ochrany podle data

| Katalogové opatření | Doložené uvedení do provozu | V katalogu od (místní datum) | Doklad |
|---|---|---|---|
| 0001 Staré Město–Josefov, mobilní hrazení | předání v červnu 2000 | 1. 7. 2000 | [Zhotovitel EKO‑SYSTEM, etapa 1](https://www.eko-system.cz/mobilni-protipovod-ova-ochrana-hlavniho-m-sta-prahy/), [HZS, 112/2003](https://hzscr.gov.cz/soubory/casopis_112_rok_2003.pdf#page=135). |
| 0002/11 Říční–Karlův most včetně Sovových mlýnů, systém mobilního hrazení | kolaudace 1. 8. 2005 | 2. 8. 2005 | [MHMP, OOP 225854/2026, str. 1–2](https://bezpecnapraha.praha.eu/documents/d/portalzp/mhmp_225854_2026_oop_opvd_mala_strana_kampa#page=2). |
| 0002/21 Karlův most–Čertovka, hrazení a uzavření Čertovky | kolaudace 5. 9. 2005, část dodatečně povolena 11. 7. 2007 | 12. 7. 2007 pro celý evidovaný úsek | [MHMP, OOP 225854/2026, str. 2](https://bezpecnapraha.praha.eu/documents/d/portalzp/mhmp_225854_2026_oop_opvd_mala_strana_kampa#page=2). |
| 0003/21 Rohanský ostrov, ochranná zemní hráz č. 401 | kolaudace 29. 6. 2006, právní moc 8. 8. 2006 | 9. 8. 2006 | [Darovací smlouva hl. m. Prahy, čl. I odst. 3](https://smlouvy.gov.cz/smlouva/soubor/2453510/SmlouvaDAN_20_02_000267_2016-Text%20smlouvy%20%28ve%C5%99ejn%C3%A1%20kopie%29%20%5BCES%5D.pdf#page=2). |

Katalog vyhodnotí dostupnost na místní den kulminace v Chuchli. Z této čtveřice pro 14. 8. 2002 zahrne jen etapu 0001, pro 4. 6. 2013 všechna čtyři opatření. Dostupnost vypovídá o dokončení stavby. Nasazení mobilních prvků nebo jejich účinek v konkrétní hodině vyžaduje samostatný dobový doklad. Absolutní hladiny a výšková kontrola 2013 zůstávají otevřené. [Dobová mapa ochrany IPR 4. 6. 2013](https://iprpraha.cz/stranka/2203/mapa-protipovodnove-ochrany-v-praze-04-6-2013).
