# Benchmark nastavení

Tlačítko **Najít nejlepší nastavení** je v panelu Výkon a kvalita (klávesa L nebo klepnutí na číslo FPS), v nastavení
grafiky a ve výzvě při nízkém FPS. Benchmark vyzkouší úrovně grafiky a prvky Ultra na daném zařízení a navrhne nastavení
pro zvolený cíl: 30 FPS, 60 FPS, nebo nejvyšší FPS displeje.

## Jak běží

- Běží na jednorázové stránce `?benchmark=1`. Postup se před odchodem uloží, na stránce benchmarku se nenačítá ani
  neukládá. Datum (10. 12. 2026), čas, počasí i náhoda jsou stálé (`src/benchmark/world.ts`).
- Nastavení se mění jen v paměti (`Game.director`). Přerušení nebo pád proto původní nastavení nezmění, zapíše ho až **Použít**.
  Pojistka startu (`startGuard.ts`) je tu vypnutá, takže ani pád v Ultra nesníží úroveň příštího běžného startu. Pád během
  měření si benchmark pamatuje sám, viz [Málo paměti](#málo-paměti).
- Trasa (`route.ts`): Staroměstské náměstí s davem, Karlův most s vodou, noční Václavské náměstí v dešti, Malá Strana ve
  sněhu a průlet nad centrem. Rychlý test má tři scény (asi 2 minuty), úplný všech pět (asi 8 minut).

Kroky (`Runner.ts`):

1. **Předvolby.** Nejdřív Vysoká, Střední a Nízká, Ultra až po nich. Před Ultra se čeká na stažení jejích dat, nejvýš 2 minuty mimo
   dobu testu; nedokončené stažení výsledek označí jako kolísavý. Před každým měřením se čeká na dlaždice, data Ultra, lampy a překlad shaderů; zahřátí se do výsledku nepočítá.
2. **Prvky Ultra po jednom** v nejnáročnější scéně. Rychlý test je měří, jen když Ultra cíl nedrží. Když je zátěž Ultra
   vyšší než trojnásobek rozpočtu, ceny prvků se neměří a osekaná Ultra se nenabízí: `holds` připouští p95 do 1,6 periody
   (asi 1,88× rozpočtu), vypnutí nejvýš dvanácti prvků snímek zřídka zkrátí na třetinu a ceny z tak dlouhých snímků po
   odečtení klamně spadnou pod rozpočet. Plné nastavení se měří opakovaně; rozdíl nad 20 % ohlásí kolísání (přehřátí,
   úsporný režim, jiná práce).
3. **Složení a ověření** (`advice.ts`). Prvky se vypínají podle úspory a podle toho, jak moc jsou vidět. Když nestačí ani
   dvanáct vypnutých prvků, přijde na řadu Vysoká, Střední a Nízká. Návrh projede celou trasu. Doporučení nesmí být horší
   než už změřená úroveň, která cíl drží: když ověření neuspěje, vezme se nejvyšší taková úroveň a ověří se, zbývá-li pokus;
   bez pokusu se doporučí podle změřených hodnot. Po neúspěchu osekané Ultra se další osekaná nezkouší. Když cíl nedrží
   žádná úroveň, doporučí se nejrychlejší změřená, ne poslední zkoušená. Text o nejlehčím ověřeném návrhu se neukazuje.
   V rychlém testu mají nižší úrovně změřenou jen nejnáročnější scénu; takový souhrn se nevydává za celou trasu.
   Seznam nejnáročnějších prvků je při kolísání nebo když Ultra nestíhala označený jako orientační.

## Režim Auto

K doporučení benchmark nabídne i režim **Auto (30 FPS)** (`suggestAuto` v `advice.ts`), když doporučená sestava nemá nad
30 FPS rezervu (pod 37 FPS, tedy stejná mez, pod kterou Auto detaily nevrací), a při cíli 30 i když cíl nedrží nebo měření
kolísalo. Zaškrtnutí je předvolené, **Použít** pak uloží doporučenou úroveň se zapnutým Autem a smaže, co si Auto pamatovalo
z dřívějška. Jinak Auto vypne.

## Málo paměti

Když zařízení dojde paměť, prohlížeč stránku ukončí bez varování. Proto (`src/benchmark/safety.ts`):

- Stránka benchmarku startuje nejvýš ve Vysoké, i když má hráč nastavenou Ultra. Uložené nastavení se nemění.
- Než se zapne Ultra, uloží se doporučení z lehčích úrovní. Během měření leží v úložišti značka (`prague-life-benchmark-run`).
  Dokončení, přerušení, zavření i skrytí stránky ji smaže. Když ji další návštěva najde, benchmark Ultra vynechá, řekne proč a
  nabídne minulé doporučení. Ztráta grafiky a obrazovka pádu při měření se počítají stejně, výjimka z nedostatku paměti také. Vyšší úrovně jde zkusit i tak; povedené měření Ultra záznam zruší. Funguje ve všech prohlížečích.
- `navigator.deviceMemory` nejvýš 4 GB: zkouší se jen Střední a Nízká. Hodnota 8 Ultra nezakazuje, starší Chrome ji hlásí i pro 16 GB.
- `ULTRA_HEAP_MB` je mez paměti JS po načtení Ultra, platí jen při nejvýš 8 GB. **Zatím je vypnutá**, mez není z čeho určit.
  `performance.memory` drží Chrome 20 minut v mezipaměti a nezahrnuje grafický proces, proto se čte jednou, hned po načtení.

## Co čísla znamenají

- FPS, percentily a nejhorší 1 % jsou z razítek `requestAnimationFrame`, omezuje je tedy obnova displeje.
- Zátěž procesoru je doba snímku v JavaScriptu. Zátěž karty je z `EXT_disjoint_timer_query_webgl2`; kde časovač chybí
  (Safari, Firefox, mnoho telefonů), je to čekání na dokreslení a hodnota je jen odhad (`gpuTimer: false`).
- Skrytou kartu prohlížeč brzdí, měření se po návratu zopakuje.
- Bez grafické karty (Mesa, SwiftShader) jde ověřit jen průběh, ne doporučení.

## Hlášení na GitHub

**Odeslat výsledek** ukáže celý text. Otevření formuláře na GitHubu ho jen předvyplní, odesílá ho člověk pod svým účtem. Aplikace
žádný token nemá a sama nic neposílá. Repozitář pro formulář určuje při sestavení
`VITE_REPORT_REPO_URL` (jinak `VITE_REPO_URL`, jinak veřejný `czech-lajfff/czech-lajfff`; `src/core/links.ts`).
Výsledky z veřejné alfy tedy přicházejí jako issues veřejného repozitáře. Zkopírovat nebo stáhnout text jde vždy.

Obsah (`report.ts`): název karty podle prohlížeče, prohlížeč a systém s hlavní verzí, počet jader, paměť po hrubých stupních,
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

`tests/unit/benchmark.test.ts` (statistika, doporučení, hlášení), `tests/unit/benchmarkReport.test.ts` (ověření cizího vstupu), `tests/unit/benchmarkSafety.test.ts` (málo paměti),
`tests/dev/benchmark.mjs <složka> uvod` (úvod, přerušení, návrat), `… vysledek` (výsledek, hlášení a uložení nad hotovými čísly), `… pamet` (nabídka po pádu) a `… beh` (celý rychlý benchmark až po uložení).
