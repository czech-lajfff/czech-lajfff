---
titulek: Zdroje dat a licence
popis: Odkud pochází mapa, terén, jízdní řády a počasí, za jakých podmínek je používáme a co jsme změnili.
druh: přehled
adresa: zdroje-dat
overeno: 2026-12-23
---

# Zdroje dat a licence

Czech LajFFF stojí na otevřených datech. Kód projektu je pod licencí MIT, **data a převzatý obsah ale mají vlastní licence**. Licence MIT se na ně nevztahuje.

Tato stránka je přehled hlavních zdrojů. Úplný seznam po jednotlivých souborech otevřeš v simulaci: na mapě (**M**) odkazem **Úplné zdroje a licence**. Souhrn najdeš i v telefonu v aplikaci **Data**.

## Mapa a terén

| Co | Autor | Licence | Co jsme změnili |
|---|---|---|---|
| Ulice, budovy, zeleň, voda, koleje | © [přispěvatelé OpenStreetMap](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | výběr oblasti, převod do vlastního formátu, zjednodušení a doplnění odhadů |
| Terén Prahy (`terrain.bin`) | DMR 5G © [ČÚZK](https://cuzk.gov.cz), [© přispěvatelé OpenStreetMap, ODbL](https://www.openstreetmap.org/copyright) | výškový podklad [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs), celý soubor také pod [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | převod na síť po 10 metrech, vyhlazení, úprava koryta podle vodních ploch OSM |
| Zahrady (RÚIAN, 2026) | © [ČÚZK](https://cuzk.gov.cz) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | jen druh a obrys pozemku, bez čísel parcel; oříznutí na dlaždice a zaokrouhlení, uspořádání zahrady je odhad |
| 3D střechy, vybrané mosty, výšky, parkovací úseky a stromy v zahradách | datový podklad © [IPR Praha](https://geoportalpraha.cz) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | výběr, zjednodušení a napojení na ostatní mapu |
| Krajina v okolí Prahy | © [ESA WorldCover](https://doi.org/10.5281/zenodo.7254221) project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | zmenšení a vlastní barvy |
| Terén v okolí Prahy (`region/terrain.bin`) | Copernicus GLO-30 © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018, poskytnuto v rámci programu Copernicus Evropskou unií a ESA, DMR 5G © ČÚZK, [© přispěvatelé OpenStreetMap, ODbL](https://www.openstreetmap.org/copyright) | podmínky Copernicus DEM, DMR 5G [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | zjednodušení, napojení na podrobný terén, zarovnání letiště podle obrysu OSM |

[Licence Copernicus DEM](https://docs.sentinel-hub.com/api/latest/static/files/data/dem/resources/license/License-COPDEM-30.pdf). Organizace, které podle zákona nebo z pověření odpovídají za program Copernicus, nenesou žádnou odpovědnost za jakékoli použití Copernicus WorldDEM-30. Při dalším šíření souboru region/terrain.bin nebo jeho zpřístupňování veřejnosti musí následní uživatelé dodržet podmínky licence Copernicus DEM a zachovat předepsanou atribuci a upozornění.

## Doprava, počasí a řeka

| Co | Autor | Licence | Co jsme změnili |
|---|---|---|---|
| Linky, zastávky a jízdní řády | © ROPID / [Pražská integrovaná doprava](https://pid.cz/o-systemu/opendata/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | výběr linek, zjednodušení tras a intervalů |
| Aktuální počasí | © [Open-Meteo.com](https://open-meteo.com/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs), bezplatná služba jen pro nekomerční užití | převod na oblačnost, déšť, sníh, vítr a mlhu |
| Historické průtoky Vltavy | © ČHMÚ | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs) | výběr dnů z let 2002 a 2013 |

## Vzhled a zvuk

| Co | Autor | Licence |
|---|---|---|
| Textury povrchů | [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/) | CC0 1.0 |
| Postavy v úrovni Ultra | [MakeHuman](https://github.com/makehumancommunity/makehuman) | CC0 1.0 |
| Nahrávky ruchu města, zvířat, počasí a sportu | Nicholas A. Judy a autoři z Wikimedia Commons | CC0 1.0 |
| Hlasy některých ptáků | Diana Tudor, Shyamal, De Auditieve Dienst, Amada44, luc de bruijn, Simon Elliott, W.carter | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/deed.cs) nebo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs), upraveno |
| Písmo rozhraní | Signika, The Signika Project Authors | SIL Open Font License 1.1 |
| Písmo uličních tabulí | odvozeno z písma Lato, Łukasz Dziedzic | SIL Open Font License 1.1 |

Nahrávky nepocházejí z Prahy. Které soubory jsou od koho, uvádí úplný seznam v simulaci.

## Upravená databáze OpenStreetMap

Soubory, které vznikly z OpenStreetMap, zůstávají pod licencí ODbL. Smíš je používat a upravovat, když uvedeš přispěvatele OpenStreetMap a případnou vlastní upravenou databázi zpřístupníš pod stejnou licencí.

Výšky hladin Vltavy a vozovky v Letenském tunelu vycházejí z terénu ČÚZK, a jsou proto v samostatných souborech mimo databázi z OpenStreetMap. Výšky uvnitř tunelu jsou náš odhad, ne zaměření.

## Co znamenají licence

- **ODbL:** otevřená licence pro databáze. Žádá uvést zdroj a šířit upravenou databázi za stejných podmínek.
- **CC BY 4.0:** dílo smíš používat i měnit, když uvedeš autora, licenci a to, že jsi něco změnil.
- **CC0:** autor se vzdal práv, uvedení zdroje je dobrovolné.
- **MIT:** kód smíš používat, měnit i šířit, když zachováš text licence a jméno autora.

Tohle je zjednodušený výklad, rozhoduje vždy text licence.

## Nezávislý projekt

Uvedené instituce projekt neschválily ani nepodporují. Czech LajFFF není oficiálním projektem Prahy, dopravců ani státu. Názvy třetích stran patří jejich vlastníkům.
