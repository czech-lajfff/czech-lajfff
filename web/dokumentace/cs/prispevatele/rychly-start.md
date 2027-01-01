---
titulek: Rychlý start pro vývojáře
popis: Od stažení projektu k první viditelné změně v běžící simulaci.
druh: návod
adresa: rychly-start
overeno: 2026-12-28
---

# Rychlý start pro vývojáře

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Na konci budeš mít simulaci spuštěnou u sebe a uvidíš v ní vlastní změnu.

## Co budeš potřebovat

- [Node.js](https://nodejs.org/) 24 (stejnou verzi používají naše kontroly; funguje i 22.13 a novější 22.x nebo 26 a novější)
- [Git](https://git-scm.com/)
- prohlížeč s WebGL 2: Chrome, Edge, Firefox nebo Safari

Mapová data jsou součástí projektu, nic dalšího stahovat nemusíš.

## 1. Spusť simulaci

Ve složce staženého projektu nainstaluj závislosti a spusť vývojový server:

```bash
npm ci
npm run dev
```

Otevři adresu **Local**, kterou vypíše Vite. Obvykle je to `http://localhost:5173`. Pokud je port obsazený, Vite může vybrat jiný. Uvidíš stejnou úvodní obrazovku jako běžný návštěvník.

## 2. Změň něco viditelného

1. Otevři soubor `src/i18n/strings/ui.ts`.
2. Najdi řádek s klíčem `'phone.app.map'`. Je tam dvakrát: nejdřív česky, potom anglicky.
3. Český text `Mapa` změň na `Moje mapa` a soubor ulož.
4. Prohlížeč stránku obnoví sám. Pokud ne, obnov ji ručně.
5. Vstup do města a stiskni **P**.

Aplikace v telefonu má nové jméno. Právě proběhla tvoje první změna.

## 3. Vrať ji zpátky

```bash
git checkout -- src/i18n/strings/ui.ts
```

## Kam dál

- [Struktura kódu](struktura-kodu.md): kde co najdeš
- [Kontroly a testy](testy.md): co spustit před odesláním změny
- [Jak přispět](jak-prispet.md): licence a pravidla
