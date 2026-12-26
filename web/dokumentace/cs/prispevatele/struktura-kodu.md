---
titulek: Struktura kódu
popis: Co je ve které složce a jak do sebe jednotlivé části zapadají.
druh: vysvětlení
adresa: struktura-kodu
overeno: 2026-12-23
---

# Struktura kódu

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Simulace běží celá v prohlížeči. Je napsaná v TypeScriptu, obraz kreslí knihovna three.js a fyziku drobných předmětů počítá Rapier. Rozhraní nepoužívá žádný framework.

## Hlavní složky

| Složka | Co v ní je |
|---|---|
| `src/` | program simulace |
| `public/data/` | hotová mapa, terén a jízdní řády, které si prohlížeč stahuje |
| `tools/` | skripty, které tato data vytvářejí |
| `tests/` | jednotkové testy a kontroly v prohlížeči |

## Uvnitř programu

| Složky v `src/` | Co mají na starosti |
|---|---|
| `core/` | smyčka snímku, čas, vstup, režimy a propojení ostatních částí |
| `world/`, `render/` | budovy, terén, voda, obloha, památky a úroveň Ultra |
| `city/`, `people/` | počasí, zvuky a mobiliář města, chodci |
| `roads/`, `vehicles/`, `transit/` | silniční síť a provoz, vozidla, veřejná doprava |
| `physics/` | fyzika; postava a kamera mají vlastní složku vedle |
| `activities/`, `attractions/`, `interiors/`, `missions/`, `sports/`, `airport/` | co se dá ve městě dělat a kam vstoupit |
| `ui/`, `i18n/`, `audio/` | mapa, telefon a nabídky, texty ve dvou jazycích, zvuk |
| `save/`, `settings/` | uložení a nastavení |
| `data/`, `geo/` | formáty dat, katalogy a převod zeměpisných souřadnic |

## Jak vznikne jeden snímek

Střed programu ve složce `core/` drží všechny části pohromadě. V každém snímku přečte vstup, posune čas, aktualizuje dopravu, lidi a počasí a nakonec nechá three.js obraz vykreslit.

Město se nenačítá celé. Je rozdělené na čtverce o straně 500 metrů, které se stahují podle toho, kde jsi. Rozbalují se mimo hlavní vlákno, aby obraz neskákal. Vzdálené domy mají jednodušší tvar.

## Souřadnice

Vnitřní jednotkou je metr a počátek leží na Staroměstském náměstí. Osa x míří na východ, z na jih a y nahoru. Nulová výška odpovídá hladině Vltavy pod Staroměstským jezem.

## Zásady, které v kódu potkáš

- **Výpočty zvlášť od kreslení.** Pravidla bývají v souborech s příponou `Logic.ts`, takže se dají testovat bez prohlížeče.
- **Málo kreslicích volání.** Podobné věci se kreslí najednou, jinak by simulace na slabších počítačích nestíhala.
- **Každý text ve dvou jazycích.** Jak na to, popisuje [Úprava textů](texty.md).
