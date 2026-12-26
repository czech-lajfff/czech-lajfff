---
titulek: Jak psát dokumentaci
popis: Druhy stránek, hlavička souboru, značky a slovník, aby texty držely pohromadě.
druh: postup
adresa: psani-dokumentace
overeno: 2026-12-23
---

# Jak psát dokumentaci

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Texty dokumentace jsou ve složce `web/dokumentace/` v Markdownu. Každá stránka má českou verzi v `cs/` a anglickou ve stejně pojmenovaném souboru v `en/`.

## 1. Vyber druh stránky

Jedna stránka má jeden účel. Když postup začne dlouze vysvětlovat, rozděl ho na dvě stránky a odkaž mezi nimi.

| Druh | K čemu je | Příklad |
|---|---|---|
| návod | provede nováčka krok za krokem | [První spuštění](../zaciname/prvni-spusteni.md) |
| postup | pomůže vyřešit konkrétní úkol | [Jak jet MHD](../postupy/mhd.md) |
| přehled | slouží k rychlému dohledání údaje | [Ovládání](../prehledy/ovladani.md) |
| vysvětlení | ukáže, jak a proč něco funguje | [Jak funguje svět](../data/svet.md) |

Rozdělení vychází z metody [Diátaxis](https://diataxis.fr).

## 2. Založ oba soubory

Každý soubor začíná hlavičkou:

```yaml
---
titulek: Jak jet MHD
popis: Jedna věta o tom, co na stránce najdeš.
druh: postup
adresa: mhd
overeno: 2026-12-23
---
```

- Názvy polí i `druh` zůstávají česky i v anglickém souboru.
- `titulek` se musí shodovat s hlavním nadpisem.
- `adresa` je část webové adresy a v každém jazyce je jiná.
- `overeno` je den posledního porovnání textu se simulací nebo kódem. Neměň ho jen kvůli překlepu.

Obě verze mají stejné pořadí a úroveň nadpisů. Novou stránku přidej i do obou rozcestníků `index.md`.

## 3. Ověř každé tvrzení

Než něco napíšeš, najdi to v kódu, v datech nebo to vyzkoušej. Co je jen odhad nebo teprve plán, tak i označ. Čísla, která se často mění, do textu raději nepiš.

## 4. Používej značky

Místo opisování názvů tlačítek vlož značku. Při sestavení se doplní aktuální text ve správném jazyce.

| Značka | Co se doplní |
|---|---|
| `ui:` a klíč textu | popisek ze simulace, například z klíče `ui.settings` |
| `nazev` | název projektu |
| `verze` | číslo verze |

Značku uzavři do dvojitých složených závorek. V textu pak Nastavení vypadá jako běžné slovo.

Některé tabulky, například ceny jízdenek, se zapisují z kódu. Ručně je neupravuj.

## 5. Piš stručně

- Piš, jako když něco vysvětluješ známému. Česky tykej, anglicky piš britsky.
- Nejdřív řekni, co má čtenář udělat, potom proč.
- Klávesy a názvy z obrazovky dávej tučně, soubory a příkazy jako `kód`.
- Projektu říkáme „simulace“ a lidem „návštěvník“ nebo „uživatel“.
- HTML do textu nepatří.
- Obrázek ulož jako WebP do 200 kB do `web/verejne/obrazky/dokumentace/` a vlož ho s popisem, který poslouží i člověku, který ho nevidí. Rozměry pro web pak zapíše kontrola s `--zapsat`.

Anglická verze nemusí být doslovný překlad. Důležité je, aby říkala totéž.

## 6. Spusť kontrolu

```bash
node web/dokumentace/kontrola.mjs
```

Najde chybějící překlad, rozdílné nadpisy, nefunkční odkazy, neznámé značky, zastaralé tabulky i slova, která nepoužíváme. Tabulky z kódu obnovíš volbou `--zapsat`.

Význam textu ale nezkontroluje. Přečti si ho proto nakonec celý nahlas.
