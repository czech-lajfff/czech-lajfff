---
titulek: Rozpočty výkonu
popis: Kolik toho smí jeden snímek nakreslit, na čem to platí a jak si to změříš.
druh: přehled
adresa: rozpocty-vykonu
overeno: 2026-12-23
---

# Rozpočty výkonu

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Simulace má běžet plynule i na notebooku bez samostatné grafické karty. Každý snímek má proto strop, který nová úprava nesmí překročit.

Rozpočty platí pro integrovanou grafiku Intel UHD 630, rozlišení 1280 × 720 a střední úroveň grafiky.

## Plynulost

Cíl je 60 snímků za sekundu.

| Co se měří | Strop na 60Hz obrazovce |
|---|---|
| doba snímku, do které se vejde 95 % snímků | 17,2 ms |
| podíl snímků delších než 25 ms | 1 % |

Na rychlejší obrazovce se strop počítá z cílové doby jednoho snímku. Doba závisí na počítači, a proto ji má smysl měřit jen na skutečné grafické kartě a bez další zátěže.

## Množství kreslení

| Místo měření | Kreslicí volání | Trojúhelníky |
|---|---|---|
| centrum ve dne | 105 | 380 000 |
| centrum v noci | 108 | 380 000 |
| centrum za deště | 108 | 385 000 |
| Silvestr v centru | 115 | 380 000 |
| let ve 150 a 250 metrech | 120 | 390 000 |
| let v 600 metrech a nad okolím | 150 | 400 000 |

Čísla platí pro hlavní průchod bez stínů. Ty mají u všech míst kromě vysokého letu vlastní strop 50 volání, ve dne a při nízkém letu také 100 000 trojúhelníků. Silvestr na Staroměstském náměstí má dočasnou výjimku 400 000 trojúhelníků.

Stropy jsou v souboru `tests/e2e/sceneBudget.mjs`. Na rozdíl od doby snímku nezávisí na grafické kartě, takže je lze ověřit na jakémkoli počítači.

## Jak měřit

Nejdřív spusť `npm run dev`. Příkazy pak pouštěj v druhém terminálu, vždy jen jeden najednou.

| Chci zjistit | Příkaz |
|---|---|
| jestli úprava dodržela stropy | `node tests/e2e/budget.mjs` |
| totéž jen pro část míst | `node tests/e2e/budget.mjs --only=center,night` |
| která vrstva kreslí nejvíc | `node tests/dev/draw-breakdown.mjs` |
| dobu snímku na trase městem | `node tests/dev/perf.mjs --runs=2` |

Skripty používají nainstalovaný Chrome a grafickou kartu. Bez karty je na Linuxu pusť takto, stačí to ale jen pro počty, ne pro dobu snímku:

```bash
PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/e2e/budget.mjs
```

Přípravu popisují [Kontroly a testy](testy.md#kdyz-se-zmena-projevi-na-obrazovce).

Porovnej vždy stav před úpravou a po ní na stejném místě, ve stejnou hodinu a za stejného počasí.

## Když se nevejdeš

- **Mnoho volání:** spoj věci se stejným materiálem do jedné dávky, nebo je kresli jako opakované instance.
- **Mnoho trojúhelníků:** přidej jednodušší tvar pro větší vzdálenost.
- **Obojí v dálce:** přestaň kreslit to, co už není vidět.

Strop se kvůli jedné úpravě nezvyšuje. Pokud ho nejde dodržet, je potřeba o tom nejdřív mluvit.
