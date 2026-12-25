# Pěší vstupy k cílům misí

Pilot pokrývá veřejný vstup do pavilonu CH2 v Ústřední vojenské nemocnici a hlavní vstup Týnského chrámu. Souřadnice v katalogu `src/missions/entranceAccess.ts` leží na venkovní straně prahu, kde může hráč stát. Stejné body používají `Places`, navigace z velké mapy a poslední zastavení mise průvodce u Týna. Stav popisuje doložený vstup. Zbytek trasy kreslí běžný pěší graf hry.

## Podklady a práva

- **Mapa přístupnosti** pokrývá vybrané objekty a veřejná prostranství Prahy. Aplikaci vydává IPR Praha ve spolupráci s Magistrátem hl. m. Prahy a Pražskou organizací vozíčkářů. Mapový podklad uvádí © IPR Praha a © ČÚZK, kulturní záznamy uvádějí původ z Přes Bariéry. Mapa je průběžně aktualizovaná a společné datum vrstvy neuvádí. Dne 11. 12. 2026 aplikace hlásila částečný výpadek zdroje objektů. Pro tuto konkrétní vrstvu jsme nenašli zveřejněný export s licencí. Referenční postup je vyhledat název objektu v kategoriích Zdravotnictví nebo Kultura, otevřít detail a spojit popis vchodu se stranou budovy a zdrojovou kartou. Z dostupných podkladů rozhoduje popis jednotlivého průchodu. Do katalogu vstupují ručně ověřené skutečnosti a OSM souřadnice. [Mapa přístupnosti](https://www.mapapristupnosti.cz) · [Katalog map IPR](https://geoportalpraha.cz/mapove-aplikace)
- **OpenStreetMap**, © přispěvatelé OpenStreetMap, ODbL 1.0. Souřadnice a tagy ověřeny ve veřejném API 11. 12. 2026. Herní obrysy a pěší graf používají snapshot z 1. 12. 2026. Katalog přidává výběr uzlů ručně bez obnovy herních dat. [Licence OSM](https://www.openstreetmap.org/copyright) · [Licence herních dat](../../public/data/LICENSE-DATA.md)
- **ÚVN** uveřejňuje vlastní pokyny pro pohyb v areálu a plán pavilonů z února 2026. **Pražská organizace vozíčkářů** uveřejňuje popis přízemního vstupu k pohotovosti a kartu Týnského chrámu. Datum revize konkrétních karet není uvedeno, odečet 11. 12. 2026. Plán, fotografie a texty zůstávají u vydavatelů, přebírají se jednotlivé skutečnosti o prahu. [Plán areálu ÚVN](https://www.uvn.cz/cs/kde-nas-najdete/mapa-arealu) · [Informace ÚVN pro handicapované](https://www.uvn.cz/cs/informace-pro-pacienty-uvn/informace-pro-handicapovane) · [Karta LSPP ÚVN](https://presbariery.cz/cz/zdravotnictvi/lekarska-pohotovost-pro-dospele/item/9575-lspp-uvn) · [Karta Týnského chrámu](https://presbariery.cz/cz/kultura/kostely/item/9370-kostel-matky-bozi-pred-tynem)

## Doložené průchody

| Místo a stav | Doklad a datum | Herní bod před prahem (x, z) |
|---|---|---:|
| ÚVN, CH2, hlavní veřejný vstup · bezbariérový | [Uzel 11244416469](https://www.openstreetmap.org/node/11244416469), OSM revize 18. 12. 2023, nese `entrance=main`, `door=sliding`, `wheelchair=yes`. Ověřeno proti plánu ÚVN 6. 2. 2026 a popisu automaticky otevíraných dveří pro LSPP. [Pěší přechod 1232144099](https://www.openstreetmap.org/way/1232144099) má `footway=crossing` a hmatovou dlažbu. Konkrétní uzly přechodu nemají `kerb=*`. | −4202,75 / −172,30 |
| ÚVN, CH2, západní dveře severní fasády · neověřený | [Uzel 11428632187](https://www.openstreetmap.org/node/11428632187), OSM revize 18. 12. 2023, `entrance=yes`. Chybí určení veřejného použití a typu prahu těchto dveří. | −4244,90 / −170,10 |
| Týnský chrám, hlavní · schody | [Uzel 315528563](https://www.openstreetmap.org/node/315528563), OSM revize 10. 10. 2023, `entrance=main`. [Obrys chrámu](https://www.openstreetmap.org/way/379512802) má `wheelchair=no`. Přes Bariéry uvádí tři schody před prahem po průchodu z podloubí domu 604/14. [Průchod 28703289](https://www.openstreetmap.org/way/28703289) má `highway=footway`, `tunnel=building_passage`. Na uzlu dveří v OSM nejsou `door`, `step_count`, `ramp` ani `kerb`. | 74,40 / −16,00 |

Přístup do Týna z Celetné 601/5 vyžaduje předchozí domluvu. Výchozí pěší cíl vede k veřejnému vstupu se schody. Priorita katalogu je bezbariérový, schody, neověřený. Uzavřený vstup se při výběru vyřadí.

ÚVN je jeden ze dvou cílů popsaných pro první výjezd sanitkou. Otevřený PR #392 používá silniční předávací bod `x −4143, z −464`. Ve stávající hře je pěší cíl k CH2 dostupný z velké mapy. Při pozdějším doplnění pěšího kroku v #193 může mise převzít `entranceWaypoint('uvn')`. Plán výjezdu · PR #392

## Ověření ve hře



Snímky vznikly na venkovní straně prahu ve vyznačeném cíli trasy. Stav v navigaci a místní informační nabídce popisuje reálný průchod. Fasády v obou záběrech zůstávají schematické.

Skript `tests/dev/mission-entrances.mjs` otevře mapu klávesou M, vybere oba cíle a dojde k nim přes hráčův pohyb a kolize. U Týna ověří anglický stav schodů a u druhých dveří CH2 anglický text pro neověřenou přístupnost. `tests/dev/guide.mjs` ověřuje třetí zastavení skutečné mise průvodce u téhož prahu.

Srovnání proti `main` (`0d60214a`) používá stejný skript s přepínačem `--reference` a stejnými cíli zadanými jako běžné body mapy. Kamera, čas a kvalita medium jsou pevné. JSON s počty hlavního průchodu vzniká v adresáři `test-results/mission-entrances/`.

| Záběr | Draw cally hlavního průchodu | Trojúhelníky hlavního průchodu | Draw cally / trojúhelníky bez pohyblivého provozu |
|---|---:|---:|---:|
| ÚVN, CH2 | 46 → 46 | 205 968 → 205 771 | 36 / 200 406 → 36 / 200 125 |
| Týnský chrám | 64 → 64 | 267 510 → 266 939 | 55 / 255 262 → 55 / 255 167 |

Obě větve kreslí navigační čáru jedním draw callem se čtyřmi trojúhelníky v každém záběru. Pilot nepřidává geometrii. Uvedené celkové počty jsou odečty jednotlivých snímků z Chromia na Mese. Doba snímku se neměřila.
