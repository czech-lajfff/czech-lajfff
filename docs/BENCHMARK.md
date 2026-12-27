# Benchmark nastavení

Dlouhý benchmark (stránka `?benchmark=1`, úrovně i prvky, 2–8 minut) je od 27. 12. 2026 na přání vlastníka zrušený.
Nahradí ho krátký, asi 30sekundový průlet Prahou s doporučením. Do té doby v aplikaci benchmark není; starý odkaz
`?benchmark=1` otevře simulaci běžným způsobem.

Pro nový benchmark zůstává statistika snímků (`src/benchmark/stats.ts`) a hlášení výsledku (`src/benchmark/report.ts`).
Zrušená podoba je v historii gitu.

## Hlášení na GitHub

Hlášení ukáže celý text. Otevření formuláře na GitHubu ho jen předvyplní, odesílá ho člověk pod svým účtem. Aplikace
žádný token nemá a sama nic neposílá. Repozitář pro formulář určuje při sestavení
`VITE_REPORT_REPO_URL` (jinak `VITE_REPO_URL`, jinak veřejný `czech-lajfff/czech-lajfff`; `src/core/links.ts`).
Výsledky z veřejné alfy tedy přicházejí jako issues veřejného repozitáře. Zkopírovat nebo stáhnout text jde vždy.

Obsah (`src/benchmark/report.ts`): název karty podle prohlížeče, prohlížeč a systém s hlavní verzí, počet jader, paměť po hrubých stupních,
rozlišení a obnova displeje, verze aplikace, doporučené nastavení a naměřené hodnoty. Pole `routeFull` říká, zda `route`
pochází z celé ověřené trasy, nebo jen z nejnáročnější scény. Starší hlášení bez tohoto pole znamenají celou trasu. Není v něm
model telefonu, celý userAgent, poloha ani žádný identifikátor.

### Automatické zpracování (návrh, vypnuté)

navrhy/benchmark-report.yml ověří hlášení, doplní řádky do sběrného issue a hlášení zavře. Zapíná
se přesunem do `.github/workflows` a proměnnou repozitáře `BENCHMARK_ISSUE`, **obojí jen se souhlasem vlastníka**.

- Text hlášení je cizí vstup: čte ho jen `tools/benchmark-report.mjs` ze souboru, do shellu se nedostane.
- Přesné schéma: žádné pole navíc, rozsahy čísel, výčty, u karty povolené znaky bez značek, zmínek a odkazů. Odpověď na chybné
  hlášení neobsahuje nic z jeho textu. Starší hlášení `v: 1` bez `routeFull` se bere jako celá trasa; `routeFull: false` se
  v tabulce označí jako jedna scéna. Neplatný typ pole se dál odmítne.
- Oprávnění jen `contents: read` a `issues: write`. Zapisuje vždy jediný běh a projde všechna otevřená hlášení; když GitHub
  čekající běh zruší, hlášení zpracuje ten další.
- Od jednoho účtu zůstává v tabulce nejvýš pět nejnovějších řádků. Plná tabulka vyřadí nejstarší, hlášení samo zůstane
  dohledatelné podle štítku `benchmark`.
- Běží na hostovaném runneru GitHubu, ve veřejném repozitáři zdarma. Zapnout až po zveřejnění.
- Zůstává: přihlášený člověk může poslat vymyšlená, ale platná čísla. Podezřelý řádek se maže ručně.

Formulář `.github/ISSUE_TEMPLATE/benchmark.yml` platí hned po sloučení a potřebuje existující štítek `benchmark`.
Text sběrného issue je v navrhy/benchmark-issue.md.

## Testy

`tests/unit/benchmark.test.ts` (statistika a hlášení), `tests/unit/benchmarkReport.test.ts` (ověření cizího vstupu).
