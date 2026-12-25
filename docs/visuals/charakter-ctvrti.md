# Charakter zástavby na Letné, Invalidovně a v Holešovické tržnici



Záběry pořizuje `tests/dev/district-character.mjs` ve střední kvalitě a za jasného počasí 19. března 2026 ve 13.00. Stanoviště a azimuty jsou v `tests/lib/district-views.mjs`. Jde o výtvarný vzorek na osmi existujících obrysech z prosincového snímku OSM. Podoby střech a fasád vycházejí z pozorovaných rysů zástavby. Hra zobrazuje OSM půdorysy, výšky a kolize a stejný uliční parter s doloženými provozovnami.

## Tři lokality

| Místo a stav v srpnu 2026 | Zásah do herního obrazu | Referenční pohled |
| --- | --- | --- |
| **Letná**, východní strana U Letenského sadu mezi Letohradskou a Dobrovského. Těsná uliční fronta, členitý vnitroblok, šikmé střechy. Praha 7 datuje soubor Adolfa Foehra do roku 1923. | Pět obrysů od společného nároží Letohradská 36 / U Letenského sadu 12 po Dobrovského 13 (`49323235`, `49323240`, `49323234`, `49323233`, `49323226`). Sjednocené rovné štukové nadokenní římsy a bosované okraje průčelí. Rozdílné odstíny stěn, stávající okna, šikmé střechy a stavební spáry domů dál člení frontu. | [Praha 7, Martin Tománek, 2023](https://www.praha7.cz/bubenske-a-letenske-stopy-adolfa-foehra/) dokládá vznik souboru a jeho jednotné členění. [Ladak1, Filmová místa](https://storage.filmovamista.cz/filmovamista-images/img/3696-Milenky-stareho-kriminalnika/1686413885-5245@thumb.webp), zveřejněno 2023, ukazuje přízemí a římsu nárožního domu. Snímek a článek slouží jako reference, licence k jejich převzetí není ověřena. |
| **Sídliště Invalidovna**, dva dlouhé obytné domy podél Nekvasilovy. Volně stojící deskové domy zůstávají oddělené, s volným prostorem a nižší zástavbou mezi nimi. | Na dvou osmipodlažních domech (`49341159`, `49341163`) se lodžiové pásy a světlé parapety opakují po patrech. Plochá střecha a půdorys vycházejí z OSM. Lodžie jsou kresba v plášti. | ŠJů, sídliště Invalidovna z prostoru mezi Molákovou a Nekvasilovou, 19. 3. 2012, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). [Fotografie na Commons](https://commons.wikimedia.org/wiki/File:S%C3%ADdli%C5%A1t%C4%9B_Invalidovna,_panel%C3%A1ky_v_Nekvasilov%C4%9B.jpg) |
| **Holešovická tržnice**, bývalá Ústřední jatka, hala č. 17. V ortofotu jsou čitelné podélné části střechy, průčelí rámuje korzo areálu. | Hala `24399965` dostala zděný plášť se svislými cihlovými pásy a vyššími okny. Střecha používá nízké sedlo jako zjednodušení podélné hmoty, se stejnou kótou hřebene v blízkém a středním LOD. Ortofoto ukazuje členitější střechu s vyvýšeným středem. Zjednodušení zůstává v původním obrysu a pod maximální výškou z herních dat. | VitVit, zděné haly téhož areálu, 15. 12. 2019, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [Fotografie na Commons](https://commons.wikimedia.org/wiki/File:Hole%C5%A1ovick%C3%A1_tr%C5%BEnice_haly_2.jpg). Konkrétní půdorys a zastřešení haly 17 dokládá ortofoto 2026 a řez v situačních podkladech provozovatele. [Plán haly 17, Výstaviště Praha, 2024, s. 9](https://smlouvy.gov.cz/smlouva/soubor/38133148/OBCH_SPOL24-012_TISK.pdf#page=9) |

Hala 17 je v koncepci rozvoje tržnice vedená ke stavebním úpravám. Správce v roce 2025 doložil využití pro kulturní program a halu nabízí i v roce 2026. Volba pro hru vychází z hmoty stojící na snímku z 12.–13. srpna 2026. Materiál ze soutěží a zamýšlené proměny sousedních hal slouží k datování a výběru místa. [Koncepce do roku 2035, Výstaviště Praha, pracovní verze 11/2023](https://navystavisti.cz/documents/622/Hrubopis_Strategicke_koncepce_rozvoje_HT_do_roku_2035.pdf#page=16) · [Doložené využití v roce 2025](https://www.holesovickatrznice.cz/tiskove-zpravy/oslavy-130-let) · [Hala 17 v nabídce areálu](https://www.holesovickatrznice.cz/prostory-k-pronajmu/hala-17)

## Územní podklady a práva

Mapy sloužily k referenčnímu porovnání půdorysů, typů a dat. V repozitáři jsou původní herní snímky a ručně zapsaná výtvarná pravidla nad existujícími identifikátory. U licenci ke stažení rozhoduje záznam konkrétního datasetu. Otevřený výdej IPR uvádí CC BY a doložku „datový podklad © IPR Praha“. [Podmínky otevřených dat Geoportálu](https://geoportalpraha.cz/data-a-sluzby/otevrena-data)

| Zdroj a vydavatel | Datace a pokrytí | Použití, licence, atribuce |
| --- | --- | --- |
| [Katalog lokalit, IPR Praha](https://uap.iprpraha.cz/mapy/katalog-lokalit) a [Atlas ÚAP, IPR Praha](https://uap.iprpraha.cz/mapy/atlas) | ÚAP 2024, morfologie IPR 2023, stavové lokality v Praze. Dotaz bodu v Katalogu vrací data revize `UAP_2024`. | Tři body ve středech vybraných lokalit. Letná `028_2` a Holešovice `027` mají v Katalogu převahu bloků, Invalidovna `500_1` modernistickou strukturu. Typ celé lokality Holešovice nepopisuje jednotlivé haly. Mapové služby jsou podle [pravidel hl. m. Prahy](https://geoportalpraha.cz/backend/getdokument/1) (část I, bod 8) pod CC BY 4.0, datový podklad © IPR Praha. [Typy struktury, ÚAP](https://uap.iprpraha.cz/texty/100/2.2.2) · [Stavová služba Katalogu](https://gp-dc.iprpraha.cz/arcgis/rest/services/app_klok/klok/MapServer/0) |
| [Praha rozmanitá, IPR Praha](https://uap.iprpraha.cz/storymap/praha-rozmanita) | Studie 2022, struktury Prahy a příklady včetně prvního pásu sídlišť. | Zařazení Invalidovny a rozdíl mezi volnou modernistickou skladbou a uličním blokem. Licence k exportu použité prezentace neověřena, referenční atribuce IPR Praha. [Rok vydání](https://iprpraha.cz/struktura) · [Stavební charakter Invalidovny, Praha 8, 2023](https://www.praha8.cz/file/4RO/Koordinacni-koncepcni-studie-s-regulacnimi-prvky-pro-sidliste-Invalidovna-a-sirsi-okoli.pdf#page=43) |
| [Praha průmyslová, IPR Praha](https://uap.iprpraha.cz/storymap/praha-prumyslova) | Storymapa 2024 z analýzy produkčních ploch Prahy v letech 2012–2022. | Kontext původních průmyslových areálů a změn jejich dnešního využití. Konkrétní halu určuje plán správce a snímek. Licence k exportu použité prezentace neověřena, referenční atribuce IPR Praha. [Datace analýzy](https://iprpraha.cz/domains/iprpraha.cz/ekonomika) · [Ústřední jatka, Ústav dějin umění AV ČR](https://umeleckepamatky.udu.cas.cz/objekt/171-ustredni-jatky-a-dobytci-trh-v-praze) |
| [Atlas Prahy, IPR Praha](https://atlas.geoportalpraha.cz/) a [Archiv ortofota, IPR Praha](https://map.iprpraha.cz/ortofoto-archiv/) | Atlas je průběžný prohlížeč pro Prahu. Barevné ortofoto 12.–13. 8. 2026 s rozlišením 10 cm/pixel pokrývá všechny tři výřezy. | Kontrola spojité uliční fronty, rozestupů deskových domů a stávající střechy haly ve vrstvě 292, porovnáním výřezů se shodnými body na herní mapě. Metadata veřejné služby neuvádějí licenci této vrstvy. Rastry použity jako reference, datový podklad © IPR Praha. [Metadata ortofota 2026](https://gs-pub.praha.eu/arcgis/rest/services/ort/ortofotomapa_archiv/MapServer/292) |
| [Metropolitní plán, hl. m. Praha a IPR Praha](https://plan.praha.eu/) | Celá Praha. Krycí list 028 Letná popisuje převažující blokovou strukturu. | Referenční srovnání hranic a typu. Dnešní stav určilo ortofoto. Licence exportu konkrétní vrstvy neověřena, atribuce hl. m. Praha / IPR Praha. [Krycí list Letná](https://www.portalzp.praha.eu/documents/42376/12845735/028_KLO.pdf/0a6080f8-2baf-f938-bbbd-a3a86d0f4775?download=true&t=1716374038245&version=1.0#page=1) |
| [Územní plán 1999–2026](https://map.iprpraha.cz/vykresyUP/), [Evidence územních rozhodnutí](https://eur.praha.eu/) a [Developerské projekty](https://gp-dc.iprpraha.cz/portal/apps/experiencebuilder/experience/?id=6375dfd71e3e454aa32a3c3441e02ce5), hl. m. Praha / IPR Praha | Plán z roku 1999 s aktualizacemi, dvě průběžné evidence záměrů na území Prahy. | Rozcestníky pro sporné stavby a plánované podoby. Vrstva záměrů není zdrojem realizace ani vstupem do hry. Licence k exportu neověřena, referenční atribuce hl. m. Praha / IPR Praha a ČÚZK u podkladové mapy ÚP. |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Snímek herního výřezu z 1. 12. 2026. | ID z existujících herních dlaždic, licence ODbL 1.0 a © přispěvatelé OpenStreetMap. [Atribuce herních dat](../../public/data/LICENSE-DATA.md) |

Přednosti již zaměřených staveb zůstávají v existujícím pořadí vykreslení. Pilot se vyhýbá objektům z PR #538, #522, #518, #516, #535 a #527 i blokům s měřenými střechami #550. Úprava používá stávající dávky budov, streamování, shadery fasád i osvětlení. Hra používá stávající zapečené dlaždice a otisk #509 odpovídá main.

## Rozpočet vykreslení

Srovnávací základ je main `6e2e2c3a`, ze kterého byla větev založena. Chromium 141 na Mese (llvmpipe), střední kvalita. Čísla jsou pro hlavní průchod.

| Pohled | Pevný záběr draw cally | Pevný záběr trojúhelníky | Rozpad při obhlídce draw cally | Rozpad při obhlídce trojúhelníky |
| --- | ---: | ---: | ---: | ---: |
| Letná | 59 → 58 | 233 344 → 233 314 | 70 → 70 | 312k → 310k |
| Invalidovna | 55 → 56 | 209 064 → 209 466 | 62 → 63 | 242k → 244k |
| Tržnice | 50 → 51 | 206 324 → 206 278 | 65 → 65 | 253k → 252k |

`draw-breakdown.mjs --at=letna,invalidovna,trznice --date=2026-03-19 --hour=13` volí snímek s nejvíce draw cally z 36 směrů. Počty dlaždicových dávek budov v těchto obhlídkách jsou shodné (LOD0 18 / 17 / 16, vzdálené bloky po dvou). Počty trojúhelníků LOD0 jsou po zaokrouhlení 26,7k → 26,8k, 11,6k → 11,6k a 11,7k → 11,7k. Počty za celou scénu zahrnují průběžně se měnící chodce, dopravu i tramvaje. Samotné sedlo haly nahrazuje dva trojúhelníky ploché desky dvěma střešními rovinami a dvěma štíty o šesti trojúhelnících celkem. Spolu s ním mizí generované prvky původní ploché střechy haly.

`npm run verify` dokončil kontrolu typů, 1 574 testů a sestavení. Pevné záběry a rozpad vykreslení proběhly na obou verzích. `tests/e2e/budget.mjs --date=2026-03-19` prošel na Mese 11/11 v Chromiu i Firefoxu na obou verzích. Maxima draw callů a trojúhelníků vyšla v různých bodech.

| Prohlížeč | Max. draw callů main → větev | Max. trojúhelníků main → větev |
| --- | ---: | ---: |
| Chromium | 74 → 74 | 370 350 → 370 398 |
| Firefox | 114 → 114 | 370 644 → 369 148 |
