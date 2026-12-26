---
titulek: Jak přidat zvuk
popis: Kdy zvuk vypočítat a kdy použít nahrávku, jaké má mít licence a jak ho zapojit.
druh: postup
adresa: pridat-zvuk
overeno: 2026-12-23
---

# Jak přidat zvuk

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Většina zvuků vzniká výpočtem přímo v prohlížeči. Nahrávky slouží hlavně pro ruch města, dav a déšť, kde by výpočet zněl uměle.

## 1. Vyber způsob

| Zvuk | Způsob |
|---|---|
| krátké pípnutí, náraz, motor | výpočet v `src/audio/AudioFx.ts` |
| dlouhý ruch, který se opakuje | nahrávka jako smyčka |
| cinknutí skla a podobné drobnosti | několik krátkých zvuků v jednom souboru |

## 2. Ověř licenci nahrávky

Povolená je jen licence **CC0** nebo **CC BY**. U CC BY patří autor i do titulků v simulaci. Podmínky si přečti přímo na stránce zdroje a zapiš do `public/data/LICENSE-DATA.md` autora, odkaz, datum stažení a co jsi upravil.

Vlastní nahrávka nesmí obsahovat srozumitelný hovor cizích lidí ani hudbu z reproduktorů. Skutečná hlášení z MHD nepřidávej, simulace je čte hlasem prohlížeče.

## 3. Připrav soubor

- MP3 se vzorkováním 32 kHz a velikostí nejvýš 0,4 MB; větší soubor neprojde testem.
- Smyčka musí na sebe navazovat bez lupnutí. Na obou koncích nech krátký přesah.
- Hlasitost srovnej s ostatními nahrávkami, mají zhruba −24 LUFS.

Ruch města připravuje skript `tools/audio/build-audio.py`, zvířata, počasí a sport `tools/audio/build-nature.py`. Oba potřebují Python s knihovnami numpy a scipy a program ffmpeg. Hotový soubor patří do `public/data/audio/`.

## 4. Zapoj ho

1. Přidej jméno a soubor do `src/audio/sampleList.ts`, přírodu a sport do `src/audio/natureSamples.ts`.
2. Zvuk veď do společného výstupu funkcí `soundOut` a vyber skupinu, nikdy ne přímo do reproduktorů:

| Skupina | Co do ní patří |
|---|---|
| `city` | ruch města a počasí |
| `vehicles` | auta, tramvaje, sirény |
| `people` | kroky a hlasy |
| `ui` | zvuky rozhraní |
| `music` | hudba |

3. Hlasitost ruchu podle místa, hodiny a počasí doplň v `src/city/soundscape.ts`.
4. Připrav náhradu výpočtem. Nahrávka se stahuje, až když je potřeba, a do té doby nemá být ticho.

Společný výstup se postará o ozvěnu ulic a hlídá, aby zvuk nebyl příliš hlasitý.

## 5. Přidej titulek

Když zvuk nese informaci, například siréna nebo hrom, musí ho poznat i člověk, který neslyší. Přidej text titulku do obou [jazyků](texty.md).

## 6. Zkontroluj výsledek

- Poslechni si ho na ulici, na náměstí i uvnitř, ve dne a v noci.
- Zkus posuvníky hlasitosti v nastavení a úplné ztlumení.
- Spusť `npx vitest run tests/unit/soundscape.test.ts` a potom ostatní [kontroly](testy.md).
