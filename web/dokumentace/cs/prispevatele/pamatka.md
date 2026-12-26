---
titulek: Jak přidat památku
popis: Kdy stačí záznam v katalogu, kdy smí mít památka vlastní model a jak ho zapojit.
druh: postup
adresa: pridat-pamatku
overeno: 2026-12-23
---

# Jak přidat památku

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Většině míst stačí záznam v katalogu: budova už ve městě stojí, jen dostane jméno a popis. Vlastní model přidej, až když ji mapa vystihuje špatně.

## Ověř, co smíš

- **Vlastní model** může mít jen historické dílo, na které se už nevztahuje autorské právo. V Česku obvykle trvá 70 let po smrti autora.
- **Moderní chráněná stavba nebo socha** zůstane obecnou budovou z mapy. V katalogu být může, vlastní model ne.
- Rozměry a podobu si ověř ve veřejných zdrojích a zapiš, odkud jsou. Cizí model, sken ani fotografii nepřebírej.

## 1. Přidej záznam do katalogu

Otevři `src/data/landmarks.ts` a do seznamu `LANDMARKS` přidej položku:

```ts
{
  id: 'nova-pamatka', lat: 50.08700, lon: 14.42078, kind: 'church', photo: 150,
  get name() { return loc('Český název', 'English name'); },
  get info() { return loc('Krátký popis.', 'A short description.'); },
},
```

| Pole | Význam |
|---|---|
| `id` | jedinečné jméno: malá písmena bez diakritiky, slova oddělená pomlčkou; po vydání ho neměň, je v uložených fotopasech |
| `lat`, `lon` | poloha uvnitř podrobné oblasti |
| `kind` | druh: `landmark`, `viewpoint`, `museum`, `church`, `park`, `activity`, `transport` nebo `shop` |
| `photo` | odměna za první fotografii v korunách |
| `photoHeight` | výška, na kterou se míří při focení; bez ní 12 metrů |
| `viewHeight` | výška vyhlídky, pokud se dá vystoupat nahoru |

U pietních míst přidej `noGameplayTarget: true`. Zůstanou na mapě, ale nebude za ně odměna.

Tím může práce skončit. Spusť `npm test` a podívej se na místo na mapě i ve fotopasu.

## 2. Přidej vlastní model

1. V `src/world/landmarkRules.ts` přidej záznam do `TOWERS`: střed, natočení, rozměry a čísla částí budovy v OpenStreetMap, které má model nahradit. Bez nich by památka stála dvakrát.
2. Model napiš jako samostatný soubor v `src/world/`. Dobrým vzorem je `stoneBell.ts`.
3. Zapoj ho do `TOWER_MODELS` v `src/world/towerModels.ts` pod stejným klíčem.
4. Připrav jednodušší tvar pro dálku. Obrys musí zůstat stejný, aby změna nebyla vidět.

Barvy a materiály ber ze stavebnice, kterou model dostane. Památky se potom kreslí společně a nezdržují.

## 3. Podrobný model pro Ultra

Tento krok je nepovinný. Podrobný model se ukáže jen v úrovni Ultra a jen zblízka, jinak zůstává běžný model.

1. Do `src/world/ultra/landmarks/` přidej funkci, která památku postaví ze stavebnice `Mason`.
2. Zapiš ji do `models.ts` pod stejným klíčem jako v `TOWERS`.
3. Do testu `tests/unit/ultraLandmarks.test.ts` doplň očekávanou výšku.

Celý model se vejde do 420 000 trojúhelníků. Drobnou výzdobu označ jako jemnou, kreslí se jen do 260 metrů.

## 4. Zkontroluj výsledek

- Projdi se kolem památky ve dne i v noci a prohlédni si ji z ulice, z dálky i z letadla.
- Ověř, že se do ní nedá projít a že průchody zůstaly volné.
- Porovnej ji se skutečností a zapiš, co je zjednodušené.
- Spusť [kontroly](testy.md) a [změř kreslení](rozpocty-vykonu.md#jak-merit).

Ke změně přilož snímky před úpravou a po ní ze stejného místa.
