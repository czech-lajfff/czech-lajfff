---
titulek: Jak přestavět data
popis: Stažení podkladů, sestavení mapy do vlastní složky a kontrola, že se změnilo jen to, co mělo.
druh: postup
adresa: prestavba-dat
overeno: 2026-12-23
---

# Jak přestavět data

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Data přestavuj jen tehdy, když měníš skripty v `tools/` nebo potřebuješ novější mapu. Pro ostatní práci stačí hotové soubory v repozitáři. Jak na sebe kroky navazují, vysvětluje [Jak vzniká mapa z dat](mapa-z-dat.md).

## 1. Stáhni podklady

Uloží se do složky `data-raw/`, která do Gitu nepatří.

| Příkaz | Co stáhne |
|---|---|
| `npm run data:osm` | hlavní výřez OpenStreetMap |
| `npm run data:nodes` | semafory, přechody a dopravní značky |
| `npm run data:water` | jezy a plavební komory |
| `npm run data:green` | stromořadí, živé ploty a záhony |
| `npm run data:street` | náměstí a mobiliář |
| `npm run data:dem` | výškopis ČÚZK |

Jízdní řády stáhni z [otevřených dat PID](https://pid.cz/o-systemu/opendata/) a rozbal do `data-raw/gtfs/`.

Servery OpenStreetMap jsou společné a zdarma. Stahuj jen jednou a nepouštěj víc příkazů najednou. Přerušené stahování hlavního výřezu naváže tam, kde skončilo.

## 2. Sestav mapu bokem

Hotová data v `public/data/` si zatím nech. Výsledek ulož do dočasné složky:

```bash
node tools/build-world.mjs --terrain=public/data/terrain.bin --out=/tmp/mapa
```

Stejně funguje sestavení MHD. Datum určuje den, podle kterého se vezmou jízdní řády:

```bash
node tools/build-transit.mjs --date=20261202 --world=public/data/world --out=/tmp/mapa
```

Sestavení už internet nepotřebuje.

## 3. Porovnej výsledek

Stažením dostaneš novější mapu, než je v repozitáři. Změní se proto i místa, na která jsi nesáhl. Vliv vlastní úpravy zjistíš takto:

1. Sestav mapu ze svých podkladů **před úpravou** skriptu.
2. Uprav skript a sestav ji znovu do jiné složky.
3. Obě složky porovnej:

```bash
diff -rq /tmp/mapa-pred /tmp/mapa-po
```

Stejný vstup a stejný kód dají vždy stejné soubory. Lišit se tedy mají jen dlaždice, kterých se úprava týká, a otisk v `pipeline.json`.

## 4. Vyměň hotová data

Celou řadu ve správném pořadí spustíš příkazem, který přepíše `public/data/`:

```bash
npm run data:build
```

Potom:

1. Spusť `npm run verify`.
2. Projdi změněná místa v simulaci a hledej díry, zdvojené domy a věci ve vzduchu.
3. Odešli celou složku `public/data/world/` včetně `pipeline.json` a smazaných dlaždic.
4. Když přibyl zdroj nebo se změnilo datum dat, doplň `public/data/LICENSE-DATA.md`.

## Když něco selže

- **Chybí soubor v `data-raw/`:** vrať se ke stažení podkladů, název souboru je v chybové zprávě.
- **Test hlásí zastaralou mapu:** skript se změnil po sestavení. Přestav mapu znovu, otisk ručně neupravuj.
- **Nesouhlasí datum snímku:** nemíchej podklady stažené v různé dny.
