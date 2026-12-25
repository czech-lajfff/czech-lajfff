# Letenský tunel — průjezd v distribuovaném světě (#205)

Letenský tunel (OSM way 28273612) je součástí výchozí hry v `public/data/roads.bin`. Hráč i dopravní AI projedou společnou troubou v obou povolených směrech. Portály, kolize, kamera, minimapa a navigace využívají stejný profil; tunel se nezapíná vývojovým přepínačem. Změnu ověřuje `tests/dev/tunnels.mjs`.

Srovnávací snímky z předchozího kandidátního řezu ukazují jižní portál, pohled z tunelu ven, vnitřek a povrch nad osou. Nové snímky z hlavní větve a po změně jsou předány mimo repozitář.

## Model, nikoli zaměření

Veřejná dokumentace TSK uvádí délku Letenského tunelu **426 m** ([TSK Praha – tunely](https://www.tsk-praha.cz/nase-cinnosti/tunely/)); OSM way 28273612, revize 17, nese `incline=-8%`, `tunnel=yes`, dva pruhy a limit 50 km/h ([historie way 28273612](https://www.openstreetmap.org/way/28273612/history/17)). Lokální výřez geometrie a tagů je v `tests/fixtures/tunnels/letna.json`.

OSM neobsahuje zaměřenou podélnou niveletu a TSK ji ve veřejném přehledu nepublikuje. Proto hra používá **modelovaný odhad, nikoli zaměření ani projektovou dokumentaci**:

| Staničení | DMR 5G na ose | Podlaha v modelu |
|---:|---:|---:|
| 0 m, severní portál | 41,8 m | 41,8 m |
| 183 m | 43,6 m | přibližně 31,2 m |
| 426 m, jižní portál | 17,2 m | 17,2 m |

Výšky jsou relativní k hladině Vltavy pod Staroměstským jezem, stejně jako `terrain.bin`. Portály kotví bilineární vzorky DMR 5G (ČÚZK, CC BY 4.0); tag `incline=-8%` z OSM určuje tečnu modelu u obou ústí a posledních osm metrů se plynule napojuje na okolní povrch. OSM geometrie má po herní projekci přibližně 429,6 m; profil je přestaničen na stavební délku TSK 426 m. Průběh mezi portály je interpolace, nikoli geodetické měření.

U portálů runtime kontroluje DMR také přes celou šířku klenby. Pokud by modelovaná střecha zůstala nad terénem, přidá se plynulá korekce nivelety při zachování výšky napojovacího uzlu; podlahu pak sdílí vykreslení, kolize i dopravní AI. Jde o herní korekci odhadu, nikoli o údaj z projektu.

Provozní odchylku výšky vozovky od reality odhadujeme přibližně na **±10 m**. Je to pracovní řádový odhad, nikoli statistický interval: rozdíl výšek DMR u ústí je asi 24,6 m, zatímco konstantní sklon −8 % po 426 m by dal převýšení 34,1 m (rozdíl zhruba 9,5 m). Skutečná lokální změna sklonu, poloha kót vůči vozovce a výška nadloží nejsou doložené. Nadloží není v modelu použito jako hloubka vozovky.

## Vizuál a herní chování

| Prvek | Herní provedení |
|---|---|
| Ústí od Štefánikova mostu | Jedna klenba pro protisměr, pravoúhlé průčelí s římsou a opěrnými křídly. Referenční fotografie [jižního portálu](https://commons.wikimedia.org/wiki/File:Letenskytunel-jizniportal.jpg), Radouch, 17. 9. 2005, CC BY 2.5; fotografie není součástí hry ani dat. |
| Tubus | Jeden neprůhledný indexovaný mesh: podlaha, dva jízdní pruhy, nouzové okraje, klenba a světelné pásy. Žádné bodové světlo na každé lampě ani samostatný stínový průchod. |
| Jízda | Jedna obousměrná silniční hrana; profily podlahy, kolize a kamery sdílejí model. AI zůstává na podzemní výšce a nepromítá se jako provoz na povrchu. |
| Navigace | Silniční graf používá rychlost cesty pro časovou cenu; trasa tunel odliší čárkováním na mapě a ETA zahrnuje jízdu podzemní hranou. |
| Povrch | Otvor terénu platí jen u portálových zářezů; mimo ně zůstává clipmap beze změny. Povrchová kolize nad osou nevybere nižší podlaží. |

## Reprodukce vydaného grafu

Z kořene repozitáře lze aktuální povrchový graf a fixture spojit deterministicky:

```sh
node tools/build-letna-roads.mjs public/data/roads.bin tests/fixtures/tunnels/letna.json roads-letna-check.bin
```

Nástroj v dočasném adresáři sestaví fragment se stejnou projekcí, DMR a kodekem jako plná pipeline, poté vloží do grafu jen profilovanou hranu way 28273612. Výstup je v4 (osa a sklony z OSM) a vedle něj `…-levels.json` s výškami z DMR 5G. Ověřuje verzi, identitu portálů, nezměněné původní uzly, hrany, atributy cest a právní rychlostní limity. Do `npm run data:build` je tento krok připojen po standardní stavbě silničního grafu. Fixture i podklad `terrain.bin` jsou nutné vstupy; žádná nová dlaždice světa se nevytváří.

Snímek a průjezd v prohlížeči bez preview parametru:

```sh
GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s '-screen 0 1400x900x24' node tests/dev/tunnels.mjs
```

Geometrie osy a tagy jsou © přispěvatelé OpenStreetMap, ODbL 1.0; výškový rastr je © ČÚZK, CC BY 4.0. Zdrojové odkazy, úpravy a licence vydaného souboru jsou v [`public/data/LICENSE-DATA.md`](../../public/data/LICENSE-DATA.md).
