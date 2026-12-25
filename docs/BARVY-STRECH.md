# Barvy střech z ortofota (#1419, #1404)

Většina domů nemá v OSM materiál ani barvu střechy a hra jim dávala červené tašky nebo šedý plech podle typu. Barvu proto 54 115 domů celého města bere z ortofota ČÚZK (CC BY 4.0). Je to jedna ze 16 barev palety `ROOF_TONES` v `src/data/roofColoursFile.mjs`: 22 934 domů má odstín červené a hnědé, 16 154 šedé, 14 998 světlé a 29 má měděnku.

## Postup

1. Domy s `roof:material` nebo `roof:colour` v OSM se vynechávají, údaj z OSM má přednost i ve hře.
2. Berou se body snímku (0,8 m) uvnitř obrysu, bez okraje a dvorů. Body s průměrným jasem pod 60 jsou stín a nepočítají se. Střecha musí mít aspoň 12 bodů a z nich 40 % osvětlených.
3. Rozhoduje medián barvy. Aspoň 60 % osvětlených bodů musí mít podobný odstín (CIELAB a, b; jas se na dvou svazích liší vždy). Směs barev, zastíněné domy a domy pod korunami stromů zůstávají podle dosavadních pravidel; ze 67 367 domů bez údaje v OSM je jich 13 252.
4. Medián se zařadí k nejbližší barvě palety. Paletu tvoří středy 16 shluků naměřených barev (k-means), průměrná odchylka je 4 ΔE.
5. Snímek je světlý a zašedlý, ve hře by podle něj střechy svítily. Paleta proto má pro každý znak i barvu ve hře: šedé a světlé jsou tmavší asi o 16 % (nejsvětlejší víc), červené mají sytost dosavadních tašek, na ploché střeše jsou zašlé. Světlé krytiny jsou na ploché střeše tmavší než na šikmé (25. 12. 2026): Slunce na ni svítí shora a v Ultra byla z letadla i vrtulníku skoro bílá.
6. Krytina: červené a hnědé šikmé střechy mají tašky, světlé plech, šedé plech, u rodinných domů eternit nebo betonové tašky (`slate`). Plochá střecha nemá tašky ani v červené.

Kontrola okem 24. 12. 2026: z 56 náhodných domů mimo první odečet je sporný jeden (tmavý přístřešek ve stínu). Popisky dělal jeden hodnotitel. Volnější mez odstínu u sytých barev by přidala 3 966 domů, z 25 náhodných ale byly 2 špatně a 3 sporné (střecha napůl červená a napůl šedá). Mez proto zůstala přísná a tyto domy barvu z ortofota nemají.

## První odečet a ověřené krytiny

U 5 463 domů v centru (−2300 až 1700 m na východ a −1700 až 1900 m na jih od Staroměstského náměstí) je druh krytiny z prvního odečtu: všech 154 zelených a 235 sporných střech bylo zkontrolovaných okem, většina „zelených“ byly koruny stromů a zůstalo 29 skutečných. Dvě další náhodné padesátky vyšly bez chyby. Dalších 165 domů mimo centrum rastr výšek měří jako ploché a snímek jako červené. Těmto 5 628 domům nástroj druh krytiny nechává (`tools/data/roof-kinds-checked.json` a `roof-kinds-checked-links.json`) a měří jen odstín.

## Soubory

- `public/data/roof-colours.json`: barvy, © ČÚZK, CC BY 4.0.
- `public/data/roof-colours-links.json`: ID cest OSM ve stejném pořadí, ODbL.
- Zápis `node tools/build-roof-colours.mjs --orto=<dlaždice ortofota>` (asi 40 s, stejný vstup dá stejné bajty; dlaždice `{x}_{y}.png` po 500 m v S-JTSK jako v `docs/ZAHRADY.md`), čtení `src/data/roofColoursFile.mjs`, použití `src/world/roofHeights.ts` a `buildingStyle` v `src/world/buildingGeometry.ts`. Barva je společná pro střechu IPR, běžný model i dálku. Plochá střecha nedostane tašky ani v červené.

Dům, jehož střecha je podle modelu IPR aspoň ze 70 % plochá (sklon pod 8°), nemá tašky, i když ho hra bez modelu bere jako šikmý. V celém městě je takových 4 550, v centru 106. Její vodorovné části mají hladký pás bez drážek, šikmé si krytinu nechávají. Totéž platí pro ploché střechy bez modelu; drážkovaný plech tam zůstává, jen když ho uvádí OSM.

Snímky ani mezivýsledky se do repozitáře neukládají. Střechy s více barvami čekají na dělení po křídlech.
