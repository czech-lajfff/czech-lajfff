---
titulek: Jak vzniká mapa z dat
popis: Cesta od OpenStreetMap a výškopisu k dlaždicím, které stahuje prohlížeč.
druh: vysvětlení
adresa: jak-vznika-mapa
overeno: 2026-12-23
---

# Jak vzniká mapa z dat

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Město nikdo nekreslí ručně. Skripty ve složce `tools/` ho sestaví z otevřených dat předem a prohlížeč už jen stahuje hotové soubory. Díky tomu simulace nepotřebuje mapový server.

## Tři kroky

1. **Stažení.** Skripty `fetch-*` uloží surová data do složky `data-raw/`. Jen tento krok potřebuje internet.
2. **Sestavení.** Skripty `build-*` je převedou na malé soubory v `public/data/`. Pracují bez připojení a ze stejného vstupu udělají pokaždé stejný výsledek.
3. **Načtení.** Prohlížeč stáhne dlaždice kolem návštěvníka a na pozadí z nich postaví domy, ulice a zeleň.

Surová data jsou velká, a proto v repozitáři nejsou. Hotové soubory v něm jsou, takže k běžnému vývoji nic sestavovat nemusíš.

## Z čeho se skládá

| Vstup | Co z něj vznikne |
|---|---|
| OpenStreetMap | domy, ulice, zeleň, voda, koleje, mobiliář a silniční síť |
| Výškopis ČÚZK (DMR 5G) | terén a hladiny Vltavy |
| Jízdní řády PID | trasy, zastávky, provozní doby a intervaly linek |
| 3D data IPR Praha | tvary střech ve vybraných částech města |
| Copernicus a ESA WorldCover | terén a barvy krajiny kolem Prahy |

Autory a licence uvádí [Zdroje dat](../data/zdroje-dat.md).

## Proč záleží na pořadí

Příkaz `npm run data:build` spouští skripty takto:

1. **svět:** z mapy zjistí mimo jiné, kde je voda
2. **terén:** podle vody vyhloubí koryto řeky
3. **svět podruhé:** teď už může použít hotový terén, například pro změřené výšky střech
4. **MHD:** jízdní řády napojí na koleje a stanice
5. **silnice:** nakonec vznikne síť pro auta, kola a chodce a připojí se Letenský tunel

## Co se doplňuje odhadem

Mapa mnoho věcí nezná. Skript proto postupuje od nejlepšího údaje k nejslabšímu. U výšky domu to vypadá takto:

1. Pokud mapa uvádí výšku, použije se.
2. Pokud uvádí jen počet pater, počítá se 3,3 metru na patro a něco navíc na střechu.
3. Pokud chybí obojí, rozhodne druh domu, případně jeho plocha. Přesné číslo v daném rozmezí určí označení (ID) domu v mapě, takže je při každém sestavení stejné.

Doplněním počtu pater v OpenStreetMap tedy simulaci zpřesníš víc než ruční úpravou jednoho domu.

## Co najdeš ve výsledku

| Soubor | Obsah |
|---|---|
| `world/t_*.bin` | podrobné dlaždice 500 × 500 metrů |
| `world/base.bin`, `lod.bin`, `overview.bin` | společný základ, vzdálené domy a přehled města |
| `world/index.json` | seznam dlaždic a verze formátu |
| `terrain.bin`, `region/terrain.bin` | výšky z ČÚZK a Copernicus s geometrií OSM. Soubor `terrain.bin` je dostupný celý také pod [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ([© přispěvatelé OpenStreetMap, ODbL](https://www.openstreetmap.org/copyright)). |
| `river-levels.json` | výšky hladin řeky z dat ČÚZK |
| `river.json` | úseky řeky a jezy z OpenStreetMap |
| `roads.bin` | silniční síť z OpenStreetMap |
| `roads-levels.json` | výšky vozovky v Letenském tunelu z dat ČÚZK |
| `transit.json` | linky MHD |
| `region/` | okolí Prahy a letiště |

Celá složka dat má asi 24 MB. Prohlížeč z ní ale stahuje jen to, co zrovna potřebuje.

Soubor `world/pipeline.json` nese otisk kódu, kterým mapa vznikla. Když někdo změní skript a zapomene mapu přestavět, test to ohlásí.

## Kam dál

- [Jak funguje svět](../data/svet.md): co s dlaždicemi dělá prohlížeč
- [Struktura kódu](struktura-kodu.md)
