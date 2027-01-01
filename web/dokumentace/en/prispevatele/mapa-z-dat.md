---
titulek: How the map is made from data
popis: From OpenStreetMap and elevation data to the tiles your browser downloads.
druh: vysvětlení
adresa: how-the-map-is-made
overeno: 2026-12-23
---

# How the map is made from data

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

Nobody draws the city by hand. Scripts in the `tools/` folder build it from open data in advance, and the browser only downloads the finished files. That is why the simulation needs no map server.

## Three steps

1. **Download.** The `fetch-*` scripts save raw data in the `data-raw/` folder. This is the only step that needs the internet.
2. **Build.** The `build-*` scripts turn it into small files in `public/data/`. They work offline, and the same input always gives the same result.
3. **Load.** The browser downloads the tiles around the visitor and builds houses, streets and greenery from them in the background.

The raw data is large, so it is not in the repository. The finished files are, which means everyday development needs no building of data.

## What goes in

| Input | What it becomes |
|---|---|
| OpenStreetMap | buildings, streets, greenery, water, tracks, street furniture and the road network |
| ČÚZK elevation data (DMR 5G) | terrain and the levels of the Vltava |
| PID timetables | routes, stops, operating hours and intervals |
| IPR Praha 3D data | roof shapes in selected parts of the city |
| Copernicus and ESA WorldCover | terrain and colours of the landscape around Prague |

For authors and licences, see [Data sources](../data/zdroje-dat.md).

## Why the order matters

`npm run data:build` runs the scripts like this:

1. **world:** finds out, among other things, where the water is
2. **terrain:** carves the river bed to match the water
3. **world again:** it can now use the finished terrain, for example for surveyed roof heights
4. **public transport:** ties the timetables to tracks and stations
5. **roads:** finally, the network for cars, bikes and pedestrians is made and the Letná Tunnel is added

## What is estimated

There is a lot the map does not know. The script therefore works from the best information down to the weakest. For the height of a building:

1. If the map gives a height, that is used.
2. If it gives only the number of storeys, each counts as 3.3 metres, plus a little for the roof.
3. If both are missing, the type of building decides, or failing that its area. The exact figure within the range comes from the building’s ID in the map, so it is the same in every build.

Adding the number of storeys to OpenStreetMap therefore improves the simulation more than adjusting a single house by hand.

## What comes out

| File | Contents |
|---|---|
| `world/t_*.bin` | detailed tiles, 500 × 500 metres |
| `world/base.bin`, `lod.bin`, `overview.bin` | shared base, distant buildings and the city overview |
| `world/index.json` | list of tiles and the format version |
| `terrain.bin`, `region/terrain.bin` | elevations from ČÚZK and Copernicus with OSM geometry. The `terrain.bin` file is also available in full under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ([© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright)). |
| `river-levels.json` | river levels from ČÚZK data |
| `river.json` | river sections and weirs from OpenStreetMap |
| `roads.bin` | road network from OpenStreetMap |
| `roads-levels.json` | road heights in the Letná Tunnel, from ČÚZK data |
| `transit.json` | public transport lines |
| `region/` | the surroundings of Prague and the airport |

The whole data folder is about 24 MB, but the browser downloads only the parts it needs.

The file `world/pipeline.json` carries a fingerprint of the code that made the map. If someone changes a script and forgets to rebuild the map, a test reports it.

## Where next

- [How the world works](../data/svet.md): what the browser does with the tiles
- [How the code is organised](struktura-kodu.md)
