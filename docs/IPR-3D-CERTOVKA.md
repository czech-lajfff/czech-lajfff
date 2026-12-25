# Můstek mezi Velkopřevorským náměstím a Hroznovou

Část #550 · Inventura Prahy 1 · Dávka 3

Můstek u Velkopřevorského mlýna má evidenční označení V-018. Herní pěší osa je OSM `27629454`. Obrys je v prosincovém snímku OSM vedený jako `1433887000`. Na západě navazuje cesta `24437162` z Velkopřevorského náměstí, na východě pěšina `963919709` do Hroznové. Muzeum Karlova mostu popisuje dlážděný můstek, dva oblouky, zděný parapet a kovové zábradlí ve výhledech k mlýnu. [Osa OSM](https://www.openstreetmap.org/way/27629454) · [Obrys OSM](https://www.openstreetmap.org/way/1433887000) · [Muzeum Karlova mostu](https://www.muzeumkarlovamostu.cz/cz/historie/stara-praha/certovka)

## Podklady a příčné řezy

| Zdroj | Výdej a použití |
|---|---|
| IPR Praha, Mosty 3D | PolygonZ v EPSG:5514, výšky Bpv. Revize sady 10. 3. 2020, změna ZIP 17. 10. 2023. Objekt `1000468`, atribut aktualizace `200908`, list `Prah71`, 37 ploch. Jde o shodný archiv se SHA‑256 uvedeným v [importu](IPR-3D-IMPORT.md). CC BY 4.0, datový podklad © IPR Praha. [Metadata](https://www.arcgis.com/sharing/rest/content/items/ae7594eb61f347a39b97315a02445e21/info/metadata/metadata.xml?format=default&output=html) · [Balíček](https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c) |
| ZPS a DI DTM Prahy 1 | Stav k 30. 11. 2026, JVF DTM 1.5.0.2, výdej MČ 500054. DI `100037228607` ověřuje obvod mostu v půdorysu. Jeho souřadnice mají Z = 0. Výšky jsou z hran pochozí plochy ZPS, zejména `1000406522238`, `100022226974` a `100022584932`. Jde o veřejná data vydávaná přes ČÚZK a IPR Praha. Archivy ani jejich vrstvy se s hrou nedistribuují. Podmínky otevřených dat Geoportálu uvádějí CC BY 4.0 a atribuci „datový podklad © IPR Praha“. [Výdej IS DMVS](https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady) · [Pražská DTM](https://portal.dtm-praha-sck.cz/poskytovani-dat/zpusoby-poskytovani-prazskych-dat-dtm) · [Podmínky Geoportálu](https://geoportalpraha.cz/data-a-sluzby/otevrena-data) |
| ČÚZK, DMR 5G | Výřez `dmr5g_5514_-749700_-1046600_-739700_-1036600_5m.tif`, 5m vzorky. Herní `terrain.bin` má 10m mřížku a upravené koryto. Bilineární odečet terénních bodů je v tabulce. © ČÚZK, CC BY 4.0. [Licence a převod](../public/data/LICENSE-DATA.md) · [DMR 5G](https://geoportal.cuzk.cz/(S(0))/Default.aspx?mode=TextMeta&side=vyskopis&metadataID=CZ-CUZK-DMR5G-V) |
| Správa služeb hl. m. Prahy a Povodí Vltavy | Manipulační řád vodního díla z podkladů ke smlouvě SZ SSHMP 05392/2024 uvádí normální hladinu přibližně 184,60 m Bpv v profilu uzávěru. Jde o jiný profil než u můstku. Hra ponechává lokální hladinu 185,10 m Bpv z rozdělení řeky do úseků. [Manipulační řád, oddíl 3.2](https://smlouvy.gov.cz/smlouva/soubor/36317772/Povod%C3%AD%20Vltavy%2C%20st%C3%A1tn%C3%AD%20podnik%20SZ%20SSHMP%2005392_2024%20-%20smlouva%2030.7.2024_Redigov%C3%A1no.pdf#page=16) · [Herní hladiny](RIVER.md) |
| Fotografie | Paddy, 26. 12. 2010, CC BY-SA 3.0. Snímek dokládá výhled k mlýnu přes kovové zábradlí na soklu. Fotografie slouží jako předloha. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2010-12-26_Kampa_030.JPG) |

IPR souřadnice jsme převedli stejnou inverzí S‑JTSK jako při importu střech. Kóty jsou v metrech Bpv. ZPS u hran zaznamenává různou třídu přesnosti, v příčném řezu u čel se oba konce liší nejvýše o 0,01 m. Rozdíl mezi zdroji proto uvádíme jako odchylku, bez odhadu geodetické přesnosti hry. Západní napojení končí u hrany ZPS `100021746944` západně od můstku. Východní návaznost čte kraj dlažby v `100021526752` u vyústění do Hroznové.

| Bod, místní `x,z` [m] | ZPS, pochozí povrch | IPR 3D, horní plocha | DMR 5G | Herní terén | Main, pochozí | Větev, pochozí |
|---|---:|---:|---:|---:|---:|---:|
| Západní vázání na hráčovu cestu `−998,80; 148,12` | 188,10 | — | 187,99 | 187,95 | 187,95 | 187,98 |
| Západní čelo `−983,79; 148,52` | 188,60 | 188,62 | 186,81 | 184,12 | 191,75 | 188,60 |
| Střed `−978,90; 148,59` | 188,50, podélná interpolace | 188,62 | 186,65 | 182,69 | 191,75 | 188,50 |
| Východní čelo `−973,99; 148,66` | 188,40 | 188,62 | 187,85 | 185,34 | 191,75 | 188,40 |
| Hrana u Hroznové `−970,45; 148,30` | 188,20–188,27 | — | 188,16 | 187,24 | 187,24 | 188,23 |
| Východní vázání na hráčovu cestu `−967,30; 147,40` | — | — | 187,89 | 187,54 | 187,54 | 187,57 |

Obecná větev v `Bridges` požadovala 6,5 m nad vodou a přidávala 0,15 m. Oba konce leží na hraně desetimetrové mřížky nad zahloubeným korytem. Největší rozdíl sousedních vzorků `groundAt` po 0,1 m na main je **6,422 m**. Kóta 184,70 m Bpv v definičním bodě ZPS `1000406518018` a 184,75–184,96 m na spodní hraně `1000424550482` popisují konstrukci pod pochozí plochou.

## Rozhodnutí pro geometrii

Horní plocha IPR je téměř vodorovná a je o 0,02–0,22 m nad ZPS. Má plochý uzávěr u západní opěry a jeden zřetelný podhled s vrcholem 187,47 m Bpv. Výhledové zábradlí v modelu chybí. Přímý převod celého objektu by změnil průřez pod můstkem a zopakoval nepřesné napojení. Inventura proto vede objekt jako výjimku z převzetí geometrie. Šířka desky je 4,3 m podle popisu můstku. Muzeum uvádí 20,5 m pro zděný most. Vzdálenost mezi vybranými řezy pochozí plochy ZPS je 9,80 m. Pod zaměřeným vrcholem by při herní hladině zbývalo 2,37 m. Herní člun s anténou má 2,98 m a v bezvětří počítáme s rezervou 0,05 m na houpání. Herní náhrada má plochý podhled 0,20 m pod nižším čelem (188,20 m Bpv), tedy 3,10 m nad herní hladinou. Tato tloušťka je herní volba pro zachování průjezdu a neslouží jako kóta skutečné klenby. Pod deskou zůstává stejná trasa člunu jako na main. Způsob měření modelu člunu v #586 Dlažba a oba typy zábradlí používají stávající dávku mostů.

Stejný profil napájí vykreslení a `Bridges.deckAt`. Kolizní deska končí přesně v čele, kde se zužuje na navazující pěšinu. Dva boční body ve vodě za čely jsou bez podpory. Lokální pásy vedou po stávajících pěších osách, mezi čely a sousedními kótami ZPS. K terénu hry se na koncích připojují s přesahem 0,03 m pro dlažbu. Jde o přechod k hernímu povrchu. Data terénu, voda a její maska, vrata, objekty u mlýna i ostatní mosty zůstávají na dosavadních podkladech. Profil je součástí programu, takže se použije i při nedostupném doplňku IPR. [Výškový profil v kódu](../src/world/certovkaBridge.ts)

Zkušební spojení s #480, #497 a #529 má stejné konfliktní soubory jako samostatný základ `098d095e`. #480 a #497 upravují jiné větve v `Bridges.ts`, případ můstku se připojuje podle jednoho OSM ID. U #529 je konflikt v `Environment.ts` už na základu. Zkušební spojení zůstala mimo větev.

## Ověření

Skript vzorkuje podélnou pěší osu po 0,1 m a v příčných řezech srovnává `deckAt`, `Collision.groundAt` a paprsek přes skutečné trojúhelníky. V normálním pohybu drží klávesu W od západního břehu přes obě čela na východ a zpět. Každý směr jen řídí pohled a mezi čely hráče nepřemisťuje. V obou prohlížečích je největší rozdíl sousedních vzorků 0,028 m a devět příčných vzorků má odchylku paprsku od kolizní výšky pod 1 mm. Paprsky od hladiny měří skutečný podhled, který porovnáváme s obalem člunu včetně antény. Minimální světlost větve v devíti bodech je 3,10 m. Stejný člun projede mezi `z=144` a `z=154` v obou směrech při `x=−977`. Při chybějících dlaždicích `/ipr-3d/*.bin` srovnává shodný profil s běžným během větve. [Skript](../tests/dev/certovka-bridge.mjs) · [Průchod, prolnutí střech a vstup do sousedního interiéru z dávky 3](../tests/dev/ipr-praha1-d3.mjs)

S běžícími vývojovými servery na portech 5196 (větev) a 5197 (main) porovná oba stavy například tento běh. Nastavení `PW_BROWSER=chromium` zvolí Chromium a `--no-multidraw` vynutí náhradní vykreslení.

```sh
export PW_GL=mesa PW_BROWSER=firefox
GAME_URL=http://127.0.0.1:5197/ xvfb-run -a -s '-screen 0 1400x900x24' \
  node tests/dev/certovka-bridge.mjs --mode=main --out=/tmp/certovka-main
GAME_URL=http://127.0.0.1:5196/ xvfb-run -a -s '-screen 0 1400x900x24' \
  node tests/dev/certovka-bridge.mjs --out=/tmp/certovka-branch --against=/tmp/certovka-main/result.json
GAME_URL=http://127.0.0.1:5196/ xvfb-run -a -s '-screen 0 1400x900x24' \
  node tests/dev/certovka-bridge.mjs --mode=missing --out=/tmp/certovka-missing --against=/tmp/certovka-branch/result.json
```

`npm run verify` prošlo v sandboxu, 261 souborů a 1 679 testů včetně sestavení. Otisk #509 zůstal `dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612`. V datech se aktualizuje evidenční záznam licence a datové bajty světa jsou shodné s main. Čas snímku na zamčeném UHD 630 zůstává k ověření v #538.

Na Mese prošly v Chromiu i Firefoxu `bridge-decks`, `ipr-hlavkuv`, `ipr-praha1-d3` včetně 404 a `skyline`. `ipr-kampa` potvrdil stejné výsledky obou sousedních můstků na main i ve větvi (shodný JSON se SHA‑256 `de19c2577daf85504f90690a79e85d170ca737324c6e26fc9ec5a52b335c667db`).

## Pevné záběry A/B

Vlevo main `098d095e`, vpravo větev. Shora z Velkopřevorského náměstí, z Hroznové a od hladiny. Chromium na Mese, kvalita medium, původní záběry 1280 × 720, herní datum 15. 6. 2026 ve 13:00.



## Rozpočet vykreslení

Tabulka uvádí hlavní průchod ve třech pevných pohledech v pořadí main → větev. Skript při odečtu skryje pohyblivé skupiny a odděleně odečte vrstvu mostů. Počet volání samotné dávky mostů je všude stejný, přírůstek je 282 trojúhelníků. Počet volání celé scény se shoduje v každém z těchto pevných pohledů.

| Prohlížeč | Režim | Záběr | Volání celé scény | Trojúhelníky celé scény | Volání mostů | Trojúhelníky mostů |
|---|---|---|---:|---:|---:|---:|
| Chromium | běžný | Velkopřevorské náměstí | 55 → 55 | 362 221 → 361 927 | 1 → 1 | 22 508 → 22 790 |
| Chromium | běžný | Hroznová | 58 → 58 | 264 940 → 264 766 | 1 → 1 | 10 238 → 10 520 |
| Chromium | běžný | Od vody | 53 → 53 | 257 072 → 256 898 | 1 → 1 | 12 660 → 12 942 |
| Chromium | `?multidraw=0` | Velkopřevorské náměstí | 53 → 53 | 362 125 → 362 359 | 1 → 1 | 22 508 → 22 790 |
| Chromium | `?multidraw=0` | Hroznová | 56 → 56 | 264 916 → 265 102 | 1 → 1 | 10 238 → 10 520 |
| Chromium | `?multidraw=0` | Od vody | 51 → 51 | 257 120 → 257 234 | 1 → 1 | 12 660 → 12 942 |
| Firefox | běžný | Velkopřevorské náměstí | 53 → 53 | 362 075 → 362 165 | 1 → 1 | 22 508 → 22 790 |
| Firefox | běžný | Hroznová | 56 → 56 | 264 842 → 265 028 | 1 → 1 | 10 238 → 10 520 |
| Firefox | běžný | Od vody | 51 → 51 | 256 974 → 257 160 | 1 → 1 | 12 660 → 12 942 |
| Firefox | `?multidraw=0` | Velkopřevorské náměstí | 53 → 53 | 362 027 → 362 189 | 1 → 1 | 22 508 → 22 790 |
| Firefox | `?multidraw=0` | Hroznová | 56 → 56 | 264 770 → 265 028 | 1 → 1 | 10 238 → 10 520 |
| Firefox | `?multidraw=0` | Od vody | 51 → 51 | 256 902 → 257 256 | 1 → 1 | 12 660 → 12 942 |

Celoměstský `budget.mjs` prošel na main i ve větvi ve všech 11 bodech. Maxima v tabulce počítáme zvlášť pro každou metriku. A/B předchází závěrečnému oříznutí kolizního přesahu u čel. Geometrie, materiál a dávka se tím nezměnily.

| Prohlížeč | Režim | Řádné body | Max. volání scény | Max. trojúhelníků scény | Max. volání stínů | Max. trojúhelníků stínů |
|---|---|---:|---:|---:|---:|---:|
| Chromium | běžný | 11/11 → 11/11 | 79 → 78 | 374 992 → 374 950 | 25 → 25 | 94 781 → 94 199 |
| Chromium | `?multidraw=0` | 11/11 → 11/11 | 119 → 119 | 375 276 → 375 342 | 38 → 38 | 94 711 → 93 739 |
| Firefox | běžný | 11/11 → 11/11 | 119 → 119 | 375 510 → 375 660 | 38 → 40 | 95 111 → 95 669 |
| Firefox | `?multidraw=0` | 11/11 → 11/11 | 119 → 119 | 375 772 → 375 764 | 39 → 39 | 95 669 → 95 619 |

Zkušební spojení s main `5ce05836` je bez konfliktu. Po spojení prošly tři středové body `budget.mjs --only=center` s kontrolou úplných dlaždic z #591 v obou prohlížečích a obou režimech. Úplná tabulka A/B vychází ze základu `098d095e`.
