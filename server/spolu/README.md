# Místní server společné procházky

Prototyp k #1226, návrh je v docs/VICE-HRACU.md. Jen pro vývoj na vlastním počítači: poslouchá na `127.0.0.1`, přijme pouze stránky z `localhost`, nic neukládá a nezapisuje jména ani adresy. Není určený k nasazení.

```bash
npm ci --prefix server/spolu
node server/spolu/server.mjs --delay=100 --jitter=30 --loss=1   # umělé zpoždění a kolísání v ms, ztráta v %
npx vite --port 5174 --strictPort
```

První okno: `http://localhost:5174/?spolu=nova&jmeno=Eva` založí skupinu a Eva je její správce. Odkaz pro druhé okno zkopíruje telefon (P), aplikace „Společná procházka“; tam se také odebírá a mění odkaz. Klíč správce drží jen karta prohlížeče.

Rychlejší zkouška bez správce: v obou oknech `?spolu=karluv-most`. Krátký kód má 4 až 32 znaků (malá písmena bez diakritiky, číslice, spojovník). Jiný port serveru: `&server=ws://localhost:9000`.

## Dva počítače doma

Bez veřejného serveru a bez otevírání portů: druhý počítač se k prvnímu připojí šifrovaným tunelem SSH a obě adresy má pak jako `localhost`. Stránku ani server z domácí sítě přímo otevřít nejde, prototyp to schválně odmítá. Postup zatím nikdo na dvou počítačích nevyzkoušel.

**Počítač 1** (má repozitář a Node 22, musí na něm běžet server SSH; na Macu Nastavení systému → Obecné → Sdílení → Vzdálené přihlášení):

```bash
npm ci && npm ci --prefix server/spolu
node server/spolu/server.mjs                 # první terminál
npx vite --port 5174 --strictPort            # druhý terminál
```

**Počítač 2** (repozitář nepotřebuje, příkaz nechte běžet; `uzivatel` a `pocitac1` nahraďte přihlašovacím jménem a adresou prvního počítače):

```bash
ssh -N -L 5174:localhost:5174 -L 8787:127.0.0.1:8787 uzivatel@pocitac1
```

1. Na počítači 1 otevřete `http://localhost:5174/?spolu=nova&jmeno=Eva` a klikněte na Spustit.
2. Stiskněte P, otevřete aplikaci „Společná procházka“ a zkopírujte odkaz. Pošlete si ho na počítač 2.
3. Na počítači 2 odkaz otevřete. Začíná `http://localhost:5174/`, tunel ho dovede na počítač 1. Přezdívku přidá `&jmeno=Jan` před znakem `#`.
4. Oba začínají na Staroměstském náměstí. Panel vpravo nahoře ukazuje vzdálenost toho druhého a odezvu.

Na konci ukončete příkazy klávesami Ctrl+C. Postup se ve skupině neukládá. Když se druhý počítač nepřipojí, zkontrolujte, že běží oba terminály i tunel.

## Soubory

- `room.mjs`: skupiny, ověření zpráv a rozesílka bez sítě (test `tests/unit/spoluRoom.test.mjs`).
- `limits.mjs`: limity na adresu.
- `server.mjs`: WebSocket, umělé zpoždění, kontrola původu stránky a živosti spojení.
- `server.check.mjs`: kontrola přes skutečný WebSocket bez prohlížeče.
