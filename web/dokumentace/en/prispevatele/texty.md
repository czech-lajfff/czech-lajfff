---
titulek: Changing text
popis: How to add or correct text in the simulation, in both Czech and English.
druh: postup
adresa: text
overeno: 2026-12-23
---

# Changing text

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

Most of the text a visitor sees is in the `src/i18n/strings/` folder. Names in catalogues, such as animals and landmarks, have both languages next to the item itself. Each file covers one area and has two parts: Czech first, then English.

## Correct existing text

1. Search for the text in `src/i18n/strings/`.
2. Correct it, and check the other language under the same key.
3. Keep the placeholders in curly brackets, such as `{name}`. The simulation replaces them with a value.
4. Run `npm test`.

## Add new text

1. Choose a file by area and make up a key in the form `area.name`.
2. Add the same key to both the Czech and the English part.
3. In the code, show the text with the `t` function:

```ts
t('metro.nextStation', { name: 'Můstek' })
```

Ask for the text only when it is being shown. If it were stored in advance, it would stay in the old language after a switch.

## Numbers of things

If the text depends on a number, write its forms instead of a single sentence. Czech needs four, English two:

```ts
{ one: '{count} metre', other: '{count} metres' }
```

In Czech, the `many` form is for decimal numbers.

## Things to watch for

- **Money, numbers and distances** go through `formatKc`, `fmtNum` and `fmtDist`, not by hand.
- **Proper names** of streets, stops and landmarks stay in Czech, even in English text.
- **A word with Czech accents in the English text** must be listed in `tests/fixtures/i18n-proper-names.json`, or a test fails.
- **English** is British and should sound natural, not like a literal translation.

The [checks](testy.md) catch missing keys, mismatched placeholders and forgotten accents.
