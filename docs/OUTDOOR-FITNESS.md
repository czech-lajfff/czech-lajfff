# Venkovní posilovny v Praze (#241)

## Doložená místa a vybavení

- **Stromovka – louka:** volně přístupný Workout Park se třemi výškami hrazd podle [přehledu sportovišť MČ Praha 7](https://www.praha7.cz/volny-cas-prehled/sport/sportoviste/).
- **Stromovka – U Podjezdu:** tentýž přehled potvrzuje volný přístup, železná bradla a lavičky na břicho a záda.
- **Riegrovy sady:** [MČ Praha 2 uvádí veřejný fitpark s bradly a protahovací/posilovací lavicí](https://www.praha2.cz/riegrovy-sady/ms-101627); místo a vybavení dokládá také [přehled běžeckých tras OREA](https://www.orea.cz/zazitky/kde-behat-v-centru-prahy-trasy-pobliz-orea-place-seno?page=1d67a19f-64c8-4de4-95c2-74b94bbccbe9). V herním výběru jsou proto jen bradla: popis lavice neurčuje konkrétní model na cvik břicha a zad. [OSM relace parku 7455148](https://www.openstreetmap.org/relation/7455148) a blízké místo dětského hřiště U Draka (souřadnice [50.080519, 14.442876](https://encyklopedie.praha2.cz/park/4003-hriste-u-draka-riegrovy-sady)) slouží jako přibližná kotva; nejsou to zaměřené souřadnice každé tyče.
- **Pražačka, okraj Vrchu Vítkov:** [Sportengo uvádí volný přístup, několik výšek hrazd a bradla](https://sportengo.cz/sportoviste/workout-u-prazacky). Odkaz na navigaci míří na 50.089229, 14.45223; [OSM way 926207414](https://www.openstreetmap.org/way/926207414) leží zhruba 7 m od bodu a je použita jako kotva.

Samostatné hřiště přímo u památníku na Vítkově nezařazuji: [dostupný podklad](https://prahama.cz/cviceni-venku-workoutova-hriste-na-zizkove/) výslovně uvádí, že přesný bod není ověřený. Pražačka na okraji Vrchu Vítkov naproti tomu má dohledatelný mapový bod. Letnou nezařazuji, protože se mi nepodařilo doložit konkrétní volně přístupné stanoviště se stejnými druhy nářadí. MČ Praha 7 sice uvádí hrazdu v botanické zahradě a vybavení poblíž Trojské loděnice, ale bez bezpečně určené polohy samotného nářadí; tyto body proto zatím nevykreslujeme.

Souřadnice původních míst jsou odvozeny z [OSM way 817125755](https://www.openstreetmap.org/way/817125755), [OSM node 14484380505](https://www.openstreetmap.org/node/14484380505) a mapových kotev dalších míst v `tools/data/outdoor-fitness-sites.json`. Uzel ve Stromovce má v OSM `access=yes`; přístup k místu U Podjezdu potvrzuje městský přehled. OSM určuje kotvy, nikoli přesné polohy jednotlivých hrazd, madel a lavic.

## Model a ovládání

`tools/data/outdoor-fitness-sites.json` uchovává samostatný výběr OSM ID, kotev, natočení, dokladů a druhů vybavení; `npm run data:fitness` z něj deterministicky vytvoří `public/data/outdoor-fitness.json` v lokálních metrech. Nová vrstva se načítá nezávisle na dlaždicích `world/`, a proto se ostatní vydaná data nepřestavují. Jednoduché procedurální modely v `src/city/outdoorFitnessModels.ts` jsou obecné a bezznačkové. Tři hrazdy ve Stromovce jsou vedle sebe, každá ve své doložené výšce; přesné rozmístění modelů v rámci kotvy zůstává přiznaným herním zjednodušením.

Po stisku E hráč plynule dojde k nářadí, natočí se a nastaví úchop. Shyby a kliky drží dlaň na tyči přes IK; při uvolnění nebo vyčerpání hráč dojde na volné místo a pustí se. Délka série vychází z bodů Síly a aktuální energie; poslední opakování je pomalejší. Počet dokončených opakování zůstává viditelný na HUD. Aktivní čas se předává přes `Interiors.onExercise` do `trainSet`: stejný přírůstek kondice a síly jako ve vnitřním tréninku, spotřeba energie v režimu skutečného života a zákaz tréninku v božském režimu.

## Zdroje a licence

- Poloha a ID kotev: © přispěvatelé OpenStreetMap, [ODbL 1.0](https://www.openstreetmap.org/copyright); výběr je v `tools/data/outdoor-fitness-sites.json`.
- Druh a veřejný přístup ve Stromovce a u Trojské loděnice: [MČ Praha 7 – Sportoviště](https://www.praha7.cz/volny-cas-prehled/sport/sportoviste/), ověřeno 18. 12. 2026.
- Riegrovy sady a jejich vybavení: [MČ Praha 2](https://www.praha2.cz/riegrovy-sady/ms-101627), souřadnice blízké kotvy: [Encyklopedie Prahy 2 – U Draka](https://encyklopedie.praha2.cz/park/4003-hriste-u-draka-riegrovy-sady), ověřeno 18. 12. 2026.
- Pražačka: [Sportengo – Workout u Pražačky](https://sportengo.cz/sportoviste/workout-u-prazacky), mapový bod a popis vybavení ověřeny 18. 12. 2026.
- Geometrie modelů je vlastní procedurální práce pod licencí repozitáře; cizí obrázky, textury ani chráněné návrhy nejsou použity.
