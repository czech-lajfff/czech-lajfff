# Zvuk

Všechny zvuky jdou do jednoho výstupu (`src/audio/mixer.ts`). Syntéza hraje vždy, nahrávky ji postupně zastupují.

## Cesta signálu

`zdroj → skupina → (dozvuk) → omezovač → tvarovač špiček → reproduktory`

- Skupiny: `city` (město), `vehicles` (vozidla), `people` (postavy), `ui` (rozhraní), `music` (hudba). Nový zvuk se připojí na `soundOut(ctx, skupina)`, nikdy přímo na `ctx.destination`.
- Dozvuk mají jen vozidla a postavy. Nahrávky města ozvěnu už obsahují, rozhraní a hudba ji mít nemají.
- Omezovač začíná na −6 dBFS a tvarovač drží strop 0,95. Tiché zvuky procházejí beze změny.

## Prostor

`src/audio/space.ts` rozlišuje volno, ulici, náměstí, podloubí, místnost a halu (metro). Ambient posílá každých 60 ms jeden z osmi paprsků proti stěnám; dozvuk se změní, až se dvě kola sondy shodnou. Zdroj za zdí je tišší a ztratí výšky (`occlusion`), v budově prochází ruch města dolní propustí.

## Nahrávky

- Seznam je v `src/audio/sampleList.ts`, soubory v `public/data/audio/`, původ v `public/data/LICENSE-DATA.md`. Povolená je licence CC0 nebo CC BY ověřená na stránce zdroje; autoři z CC BY patří i do titulků ve hře.
- `SampleBank` stahuje až po spuštění hry a jen to, co má být slyšet, nejvýš dva soubory naráz. Po chybě zkusí stažení znovu s prodlevou `retryDelay`. Dekódované zvuky mají strop 40 MB; po 45 s bez použití se uvolní.
- Hlasitosti podle místa, hodiny, období a počasí počítá `src/city/soundscape.ts` (čistá logika, `tests/unit/soundscape.test.ts`).
- Přegenerování: `python3 -I tools/audio/build-audio.py SLOŽKA public/data/audio` (potřebuje ffmpeg, numpy a scipy). Smyčky mají na obou koncích přesah, takže nevadí zpoždění kodeku MP3.
- Příroda, dron a sport mají vlastní seznam `src/audio/natureSamples.ts` a skript `tools/audio/build-nature.py`.

## Zvuky na místě

`audio.world` (`src/audio/WorldSounds.ts`) hraje zvuky na daném místě ve světě. Útlum, stranu, úbytek výšek a zakrytí zdmi dopočítá sám. Seznam zvuků je v `src/audio/worldSoundList.ts`.

- `audio.world.play('dogLarge', x, y, z)` zahraje náhodnou variantu. Nejvýš osm hlasů naráz, důležitější zvuk nahradí méně důležitý.
- `audio.world.loop('id', 'chatGroup', x, y, z, hlasitost, rychlost)` se volá každý snímek, dokud má smyčka hrát; po posledním volání sama dozní. Nejvýš čtyři naráz.
- Připravené zvuky: pes (`dogSmall`, `dogMedium`, `dogLarge`), `cat`, `kids`, `bee`, `chatGroup`, `drone`, `kick`, `bounce`, `post`, `net`, `metal` (kovová příčka), `plank` (podlážka), `whistleShort`, `whistleLong`.

## Ptáci a příroda

`src/city/birdChoir.ts` počítá sloky za sekundu podle měsíce, výšky Slunce, zeleně, vody, provozu a počasí:

| Druh | Kdy | Kde |
|---|---|---|
| kos | březen až červenec, nejvíc za svítání a navečer | zeleň i ulice |
| pěnkava | březen až červen, ve dne | zeleň |
| rehek domácí | duben až červenec a září, od svítání | domy |
| slavík | konec dubna až začátek června, v noci | větší zeleň |
| sýkora koňadra | hlavně leden až červen | zeleň, méně ulice |
| vrabec | celý rok ve dne | ulice |
| červenka | celý rok kromě léta | zeleň |
| racek chechtavý | hlavně v zimě | Vltava |
| puštík | v noci, nejvíc na podzim a koncem zimy | větší zeleň |

Období jsou herní odhad podle běžně uváděných dob zpěvu, ne sčítání. Kachna, holub a rorýs nahrávku nemají: vhodná licence se nenašla. Cvrčci hrají za teplých nocí od července do září, listí šumí jen olistěné, déšť v kabině bubnuje do střechy a mezi stánky do prken.

## Měření

`node tests/dev/soundscape.mjs [výstup]` nahraje výstup hry z devíti míst do WAV a změří počet smyček, paměť a dobu výpočtu.
