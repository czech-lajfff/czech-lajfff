---
titulek: Kontroly a testy
popis: Které kontroly spustit před odesláním změny a co každá z nich ověří.
druh: postup
adresa: testy
overeno: 2026-12-23
---

# Kontroly a testy

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

## Před každou změnou v kódu

```bash
npm run verify
```

Příkaz postupně zkontroluje typy, spustí jednotkové testy a projekt sestaví. Když jedna část selže, další se nespustí.

Části můžeš pustit i zvlášť:

| Příkaz | Co ověří |
|---|---|
| `npx tsc --noEmit` | typy v TypeScriptu |
| `npm test` | jednotkové testy |
| `npm run build` | typy a sestavení |

Jeden soubor testů spustíš například takto:

```bash
npx vitest run tests/unit/i18n.test.ts
```

## Když se změna projeví na obrazovce

```bash
npm run verify:browser
```

Příkaz porovná tvou větev s hlavní, vybere kontroly podle změněných souborů a projde je ve skutečném prohlížeči. Výsledek vypíše do tabulky, podrobné záznamy uloží do `test-results/verify/`.

Konkrétní kontrolu zvolíš jménem, základní start ověří `smoke`:

```bash
npm run verify:browser -- smoke
```

Před prvním spuštěním na Linuxu stáhni prohlížeč příkazem `npx playwright install chromium`, bez připojené obrazovky je potřeba i `xvfb`. Na Macu a ve Windows přidej za `--` volbu `--gl=gpu`, použije se nainstalovaný Chrome. Kontroly jsou náročné, nespouštěj jich víc najednou.

## Kdy přidat test

- **Výpočet nebo pravidlo:** jednotkový test v `tests/unit/`.
- **Oprava chyby:** test, který bez opravy selže.
- **Nová funkce na obrazovce:** ověř ji v prohlížeči a sleduj, jestli se v konzoli neobjeví chyba.

Úprava, která kreslí něco nového, nesmí simulaci znatelně zpomalit. Změř ji před úpravou a po ní na stejném místě.
