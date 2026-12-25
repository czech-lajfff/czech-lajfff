# Povrchy z volných knihoven (#211)

## Výběr proti pražským fotografiím

Hlavní referencí pro měřítko a charakter povrchů je [Karlova ulice, září 2009](https://commons.wikimedia.org/wiki/File:Karlova_Street_(summer_09).JPG), Juan de Vojníkov, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Fotografie ukazuje světlou, místy teple tónovanou omítku a tmavší kamennou dlažbu, jejíž nepravidelné bloky jsou přibližně řádově desetiny metru. Na široké ploše jsou vedle sebe různá napojení a u pravého okraje také drobnější oblouková mozaika. Měřítko z fotografie je orientační, nikoli geodetické zaměření.

| Povrch | Zvažované vzorky | Výběr a důvod |
|---|---|---|
| Omítka | [ambientCG Plaster001](https://ambientcg.com/a/Plaster001), [Plaster007](https://ambientcg.com/a/Plaster007), [Poly Haven White Stucco](https://polyhaven.com/a/white_stucco) | **Plaster 001**: jemné, nízkokontrastní skvrnění neruší okna ani barvu fasády. Plaster 007 má výraznější zvětrání, White Stucco je na záběru téměř hladké. Opakování po 2 m je v záběru Karlovy jemnější než fasádní členění. |
| Kamenné kostky | [ambientCG PavingStones006](https://ambientcg.com/a/PavingStones006), [PavingStones151](https://ambientcg.com/a/PavingStones151), [Poly Haven cobblestone_05](https://polyhaven.com/a/cobblestone_05) | **Cobblestone 05**: nepravidelně velké kameny bez pravidelných vodorovných řad nejlépe odpovídají šedohnědým blokům na fotografii. Paving Stones 006 má příliš pravidelné obdélníkové řady, Paving Stones 151 výrazné vějířové oblouky, které by se opakovaly po celé vozovce. Zvolený atlasový motiv se opakuje po 2 m; velikost jednotlivých kamenů v odpovídajícím pohledu je řádově 0,2–0,3 m. |
| Asfalt | [ambientCG Asphalt031](https://ambientcg.com/a/Asphalt031), [Asphalt033](https://ambientcg.com/a/Asphalt033), [Poly Haven Asphalt 01](https://polyhaven.com/a/asphalt_01) | **Asphalt 031**: neutrální šedé kamenivo zachová stávající tón vozovky a na blízkém povrchu přidá zrno. Asphalt 033 je příliš tmavý a olivový, Asphalt 01 má nepravidelné skvrny většího měřítka. Asfalt se na fotografii Karlovy nevyskytuje, proto je kontrolován samostatně na [Vinohradské s tramvajovými kolejemi](https://commons.wikimedia.org/wiki/File:Praha,_Vinohradsk%C3%A1,_tramvajov%C3%A9_koleje.jpg) (Aktron, 7. 5. 2017, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). Měřítko zrna je jemnější než šířka kolejnice a bez rozpoznatelného makrovzoru; v atlasu se opakuje po 4 m. |
| Kamenná mozaika | konkrétní mozaikové chodníky ve hře | **Externí vzorek nepoužít.** Mozaika na Haštalském náměstí, U Obecního dvora a na Příkopě má vlastní doložené rámy a barevný rastr v `mosaicGlsl`. Obecná fotografie dlažby by rastr nahradila a zhoršila věrnost. |

## Použité soubory a licence

| ID a originál | Licence | Vstup | Použití a úpravy |
|---|---|---|---|
| [ambientCG Plaster001](https://ambientcg.com/a/Plaster001) | CC0 1.0 Universal | `Color`, JPG, 1K = 1 024 × 1 024 px | Lanczos na 256 × 256 px; pouze barevná odchylka omítky, průměrný odstín zůstává z herního materiálu. V shaderu LOD0 a LOD1, opakování 2 m. |
| [Poly Haven cobblestone_05](https://polyhaven.com/a/cobblestone_05) | CC0 1.0 | `Diffuse`, JPG, 1K = 1 024 × 1 024 px | Lanczos na 256 × 256 px; atlasová dlažba nahradila pravidelnou procedurální mřížku na povrchu `sett` a kreslí se na žulové dlažbě v materiálu země. Opakování 2 m. |
| [ambientCG Asphalt031](https://ambientcg.com/a/Asphalt031) | CC0 1.0 Universal | `Color`, JPG, 1K = 1 024 × 1 024 px | Lanczos na 256 × 256 px; barevná odchylka kameniva násobí stávající odstín asfaltu. Opakování 4 m. |

Z každého materiálu se používá pouze barevná mapa. Mapy byly převzorkovány filtrem Lanczos, zachovány jako sRGB a zabaleny do jediného pole 780 × 260 px: tři buňky 260 × 260 px, z toho v každé 256 × 256 px obraz a dva pixely opakovaného okraje. Výsledný atlas je komprimován jako WebP v kvalitě 91. `public/textures/surface-atlas.webp` má **19 966 B**. Ve shaderu se textura používá jako relativní barevná variace kolem lineárního průměru vstupní mapy, nikoli jako náhrada stávající barvy fasády či vozovky. Mapy normál, výšky a drsnosti nebyly převzaty.

Všechny tři zdroje jsou CC0; tato licence nevyžaduje uvedení autora ani zdroje v produktu. Zdroje a identifikátory jsou přesto uvedeny také v `public/data/LICENSE-DATA.md`. Texturu používají již existující materiály země, silnic a budov. Je sdílená jako jedna WebP textura, má lineární mipmapy a anizotropii 4. Nevzniká nový mesh, materiálová varianta ani draw call. Žádné logo, nápis ani komerční značka se nepřebírá.

## Snímky a rozpočty

`tests/dev/surface-texture-shots.mjs` snímá shodné kamery na Karlově, v Celetné a na Vinohradské. Snímky před změnou a po ní byly pořízeny v Chromiu s Mesou; záznamy jsou předány mimo repozitář. Při kontrole se porovnávají měřítko, odstín a čitelnost opakování, nikoli kopie konkrétního domu.

| Kamera | Draw cally main → větev | Trojúhelníky main → větev |
|---|---:|---:|
| Karlova | 64 → 64 | 334 944 → 335 168 |
| Celetná | 65 → 66 | 265 524 → 265 548 |
| Vinohradská, asfalt | 54 → 54 | 176 155 → 175 819 |

Jedna proměnlivá kreslicí dávka na záběru Celetné odpovídá dynamickému obsahu scény; atlas nepřidává mesh ani materiálovou variantu. V obou prohlížečích prošlo všech 11 bodů `budget.mjs`. Souhrn nejvyšších hodnot main → větev: Chromium/Mesa 78 → 78 draw callů a 369 749 → 371 698 trojúhelníků; Firefox/Mesa s `?multidraw=0` 116 → 116 draw callů a 379 327 → 377 688 trojúhelníků. Všechny body zůstaly pod limity 150 draw callů a 400 000 trojúhelníků.

Atlas přidává jednu dekódovanou texturu: `renderer.info.memory.textures` v Chromium přešlo z 54 na 55 a ve Firefoxu z 50 na 51. Samotný soubor se přenáší jako **19 966 B**. Při formátu RGBA8 má rozměr 780 × 260 px a plnou řadu mipmap; alokace GPU je odhadem **1 081 600 B (1,03 MiB)**, oproti 811 200 B bez mipmap. Hodnota je odvozena z rozměrů a počtu kanálů, nejde o dotaz na ovladač.

Jedno A/B měření `tests/dev/perf.mjs` (Chromium, Mesa/llvmpipe, medium, čtyři centrální pohledy, 6 s, load average na začátku 2,11 main a 2,95 větev) zaznamenalo medián GPU času 130,3 → 148,8 ms na render, p95 intervalu snímků v rozmezí 166,7–299,9 → 200–333,3 ms. Obě sestavy na softwarovém rendereru neprošly časovým rozpočtem; rozdílné zatížení hostitele neumožňuje přičíst celý rozdíl atlasu. Měření proto dokládá chování na llvmpipe, nikoli dopad na referenční UHD 630. Bez měření na tomto HW není možné potvrdit 60 FPS; atlas přidává jednu vzorkovanou mapu v již existujících materiálech.
