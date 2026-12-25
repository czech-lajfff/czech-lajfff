# Fyzikální laboratoř (#1347)

Samostatný prototyp, na kterém porovnáváme fyzikální enginy pro hru. Do sestavení hry nevstupuje, má vlastní
`package.json` a zámek závislostí. Výsledky a návrh rozhodnutí jsou v [docs/PHYSICS.md](../../docs/PHYSICS.md).

## Spuštění

```bash
cd tools/physics-lab && npm ci --ignore-scripts
npm run scenare                  # fyzikální scény ve třech variantách (--jen=brzdeni,kruh --varianta=jolt --json=soubor)
npm run mereni                   # CPU na krok (--kol=9 --jen=ulice)
npm run opakovatelnost           # otisky stavu ve dvou bězích a dvou procesech
npm run start                    # velikost stahování, doba spuštění, paměť WASM
npm run mesto                    # kolize skutečného města z public/data přes src/world/Collision.ts
npm run web                      # ukázka vedle sebe na http://127.0.0.1:5190/
node prohlizec.mjs --ukazka=ukazka --mereni=x.json --otisky=y.json   # proti běžícímu npm run web, Playwright z kořene
```

V libovolném prohlížeči změří adresa `http://127.0.0.1:5190/?mereni=nazev` a výsledek uloží do `vysledky/nazev.json`.
Firefox z Playwrightu má WASM asi šestkrát pomalejší než běžný, pro měření ho nepoužívat.

Měření, prohlížeč a delší běhy patří do cloudu. Uložené výsledky jsou ve `vysledky/`, snímky a video v `ukazka/`.

## Varianty

| Varianta | Podvozek |
| --- | --- |
| `rapier-vestaveny` | Rapier 0.21.0, `DynamicRayCastVehicleController` (paprsek na kolo, bez otáček kola a skluzu) |
| `rapier-vlastni` | Rapier 0.21.0 a vlastní vrstva kol `OwnWheels` v `src/common.mjs` (dotaz válcem, pružina, otáčky, kombinovaný skluz) |
| `jolt` | Jolt 1.1.2, `VehicleConstraint` a u kola `MotorcycleController`; stejná křivka pneumatiky zpětným voláním |

Jen pro výkon: vlastní kola s paprskem místo válce, SIMD sestavení Rapieru, Jolt s paprskem a Havok 1.3.14
(jen předměty; rozhraní pro JavaScript nemá vozidla ani postavu a jádro je uzavřené).

Všechny varianty mají stejný krok 1/60 s, hmotnosti, setrvačnosti, polohy kol, tuhosti, tažnou sílu, odpor vzduchu a
tabulku přilnavosti. Tření těles se všude násobí. Osy: y nahoru, vpřed +z, kladné řízení doleva.

Licence podle npm: Rapier (i SIMD) Apache-2.0, Jolt MIT, Havok MIT, esbuild MIT, three MIT.

## Skutečné hodnoty a zdroje

| Veličina | Hodnota | Zdroj |
| --- | --- | --- |
| 100–0 km/h, sucho | 35,1 m | [ADAC Autotest AT6469](https://assets.adac.de/image/upload/Autodatenbank/Autotest/at6469-skoda-octavia-combi-15-tsi-act-mhev-selection-dsg/skoda-octavia-combi-15-tsi-act-mhev-selection-dsg.pdf), Octavia Combi 1.5 TSI mHEV DSG |
| 0–100 km/h; 60–100 km/h | 8,6 s (výrobce); 4,8 s (měření) | tamtéž |
| obrysový průměr otáčení | 11,2 m | tamtéž |
| 80–0 km/h, mokro | 31,7–32,2 m nejlepší, asi 35 m střed, přes 40 m špatné pneumatiky | [ADAC, letní pneumatiky 225/40 R18](https://www.adac.de/rund-ums-fahrzeug/tests/reifen/sommerreifen/225-40-r18/) |
| 50–0 km/h, sníh | zimní 27–30 m, letní 44–51 m | testy Auto Bild 2024–2026 podle [tyrereviews.com](https://www.tyrereviews.com/) (jen z výsledků vyhledávání) |
| dlažba, součinitel | sucho 0,6–0,9, mokro 0,3–0,5 | [Vopava, ČVUT FD 2013](https://k622.fd.cvut.cz/downloads/zaverecne_prace/bp_vopava_2013.pdf), tab. 2 |
| boční přetížení | běžná auta 0,6–0,93 g; VW GTI 2015 0,93 g | [Car and Driver](https://autos.yahoo.com/2015-volkswagen-gti-223500648.html) |
| stabilita SSF | osobní auta 1,41, velké dodávky 1,12 | [NHTSA 809868](https://crashstats.nhtsa.dot.gov/Api/Public/ViewPublication/809868) |
| brzdění kola | 5,3–6,6 m/s² na suchu, překlopení asi od 7 m/s² | DEKRA a engrXiv (jen z výsledků vyhledávání) |
| náklon kola | atan(v²/(R·g)) | rovnováha sil |
| odhození chodce | 30 km/h 5,4–7,7 m, 40 km/h 9,5–13,7 m, 50 km/h 14,9–21,4 m | vlastní výpočet podle Searla (SAE 930659, μ 0,66) |

Suchý, mokrý a zasněžený povrch je **kalibrovaný** na brzdných drahách, shoda brzdění proto není nezávislý důkaz.
Nezávislou kontrolou je zatáčení, zrychlení, náklon kola, odhození a převrácení. Boční přilnavost je 0,8 podélné
(`LAT` v `src/spec.mjs`), aby auto brzdilo s 1,1 g a zatáčelo asi s 0,9 g.
Polohu těžiště, setrvačnosti a podvozek výrobce neuvádí; jsou to typické hodnoty třídy.

## Co vyšlo při psaní najevo

- **Rapier, dotaz tvarem na obří kvádr:** na desce 800 m má `castShape` chybu až 3,5 cm a na 1,8km desce 1,4 % dotazů
  dotyk mine. Do 100 m je chyba nejvýš 1,2 mm. Rovina je proto složená z desek po 100 m a po minutí rozhodne paprsek.
- **Rapier, vestavěný podvozek:** podélně brzdí zhruba dvakrát silněji, než odpovídá zadanému součiniteli, a auto se
  v zatáčce téměř nenaklání. Kolo nemá otáčky, takže nejde ani protočit, ani zablokovat.
- **Jolt:** nemá ABS ani protiprokluz a rozjeté auto začíná na první rychlostní stupeň; obojí řeší `JVehicle`.
  Vnořené tvary berou v rozhraní pro JavaScript nastavení, ne hotový tvar (záměna skončí pádem uvnitř WASM).
  Součinitel tření kombinuje odmocninou součinu.
- **Jolt, vrcholy sítě:** `VertexList` se z JavaScriptu plní po jednom, proto je stavba sítí pomalejší.
