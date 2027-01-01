---
titulek: Data sources and licences
popis: Where the map, terrain, timetables and weather come from, the terms we use them under and what we have changed.
druh: přehled
adresa: data-sources
overeno: 2026-12-23
---

# Data sources and licences

Czech LajFFF is built on open data. The project’s code is under the MIT licence, but **the data and third-party content have licences of their own**. The MIT licence does not cover them.

This page lists the main sources. For the full list, file by file, open the map in the simulation (**M**) and follow the **Full sources and licences** link. There is also a summary on your phone, in the **Data** app.

## Map and terrain

| What | Author | Licence | What we changed |
|---|---|---|---|
| Streets, buildings, greenery, water, tracks | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | selected an area, converted it to our own format, simplified it and filled gaps with estimates |
| Prague terrain (`terrain.bin`) | DMR 5G © [ČÚZK](https://cuzk.gov.cz), [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright) | elevation source [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), whole file also under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | converted to a 10-metre grid, smoothed, river bed reshaped using OSM water polygons |
| Gardens (RÚIAN, 2026) | © [ČÚZK](https://cuzk.gov.cz) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | only the type and outline of each plot, without plot numbers; cut into tiles and rounded, garden layouts are estimates |
| 3D roofs, selected bridges, heights, parking bays and garden trees | data base © [IPR Praha](https://geoportalpraha.cz) (“datový podklad © IPR Praha”) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | selected, simplified and joined to the rest of the map |
| Land cover around Prague | © [ESA WorldCover](https://doi.org/10.5281/zenodo.7254221) project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | reduced in size, recoloured |
| Terrain around Prague (`region/terrain.bin`) | Copernicus GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under Copernicus by the European Union and ESA, DMR 5G © ČÚZK, [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright) | Copernicus DEM terms, DMR 5G [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | simplified and joined to the detailed terrain, airport flattened using the OSM boundary |

[Copernicus DEM licence](https://docs.sentinel-hub.com/api/latest/static/files/data/dem/resources/license/License-COPDEM-30.pdf). The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. Anyone who redistributes region/terrain.bin or makes it available to the public must comply with the Copernicus DEM licence and retain the required attribution and notices.

## Transport, weather and the river

| What | Author | Licence | What we changed |
|---|---|---|---|
| Lines, stops and timetables | © ROPID / [Prague Integrated Transport](https://pid.cz/o-systemu/opendata/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | selected lines, simplified routes and intervals |
| Current weather | © [Open-Meteo.com](https://open-meteo.com/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the free service is for non-commercial use only | converted to cloud, rain, snow, wind and fog |
| Historical flow of the Vltava | © Czech Hydrometeorological Institute (ČHMÚ) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | selected days from 2002 and 2013 |

## Look and sound

| What | Author | Licence |
|---|---|---|
| Surface textures | [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/) | CC0 1.0 |
| People at Ultra quality | [MakeHuman](https://github.com/makehumancommunity/makehuman) | CC0 1.0 |
| Recordings of city sounds, animals, weather and sport | Nicholas A. Judy and Wikimedia Commons authors | CC0 1.0 |
| Some bird calls | Diana Tudor, Shyamal, De Auditieve Dienst, Amada44, luc de bruijn, Simon Elliott, W.carter | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) or [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified |
| Interface typeface | Signika, The Signika Project Authors | SIL Open Font License 1.1 |
| Street sign typeface | derived from Lato, Łukasz Dziedzic | SIL Open Font License 1.1 |

The recordings were not made in Prague. The full list in the simulation says who made each file.

## The modified OpenStreetMap database

Files made from OpenStreetMap stay under the ODbL. You may use and change them if you credit the OpenStreetMap contributors and make any modified database of your own available under the same licence.

The water levels of the Vltava and the road heights in the Letná Tunnel are based on the ČÚZK terrain, so they are kept in separate files outside the database made from OpenStreetMap. Heights inside the tunnel are our estimate, not a survey.

## What the licences mean

- **ODbL:** an open licence for databases. It asks you to credit the source and share a modified database on the same terms.
- **CC BY 4.0:** you may use and change the work if you name the author and the licence and say that you changed something.
- **CC0:** the author has waived their rights; crediting the source is optional.
- **MIT:** you may use, change and share the code if you keep the licence text and the author’s name.

This is a simplified explanation. The text of each licence is what counts.

## An independent project

The institutions listed have not approved or endorsed this project. Czech LajFFF is not an official project of Prague, its transport operators or the Czech state. Third-party names belong to their owners.
