---
titulek: Úprava textů
popis: Jak přidat nebo opravit text v simulaci česky i anglicky.
druh: postup
adresa: texty
overeno: 2026-12-23
---

# Úprava textů

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Většina textů, které návštěvník vidí, je ve složce `src/i18n/strings/`. Názvy v katalozích, například zvířat a památek, mají oba jazyky přímo u položky. Každý soubor pokrývá jednu oblast a má dvě části: nejdřív českou, potom anglickou.

## Oprav existující text

1. Vyhledej text ve složce `src/i18n/strings/`.
2. Oprav ho a zkontroluj i druhý jazyk pod stejným klíčem.
3. Zachovej značky ve složených závorkách, například `{name}`. Simulace za ně dosadí hodnotu.
4. Spusť `npm test`.

## Přidej nový text

1. Vyber soubor podle oblasti a vymysli klíč ve tvaru `oblast.nazev`.
2. Stejný klíč přidej do české i anglické části.
3. V kódu text vypiš funkcí `t`:

```ts
t('metro.nextStation', { name: 'Můstek' })
```

Text vyžádej až ve chvíli, kdy se zobrazuje. Kdyby se uložil předem, při přepnutí jazyka by zůstal starý.

## Počty

Když se text mění podle počtu, zapiš tvary místo jedné věty. Čeština potřebuje čtyři, angličtina dva:

```ts
{ one: '{count} metr', few: '{count} metry', many: '{count} metru', other: '{count} metrů' }
```

Tvar `many` je v češtině pro desetinná čísla.

## Na co dát pozor

- **Peníze, čísla a vzdálenosti** piš přes `formatKc`, `fmtNum` a `fmtDist`, ne ručně.
- **Vlastní jména** ulic, zastávek a památek zůstávají česky i v anglickém textu.
- **Slovo s českou diakritikou v angličtině** musí být v seznamu `tests/fixtures/i18n-proper-names.json`, jinak test selže.
- **Angličtina** je britská a má znít přirozeně, ne jako doslovný překlad.

Chybějící klíč, rozdílné značky i zapomenutou diakritiku odhalí [kontroly](testy.md).
