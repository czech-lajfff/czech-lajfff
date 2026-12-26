---
titulek: How to rebuild the data
popis: Downloading the sources, building the map in a separate folder and checking that only the right things changed.
druh: postup
adresa: rebuild-data
overeno: 2026-12-23
---

# How to rebuild the data

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

Rebuild the data only if you are changing the scripts in `tools/` or need a newer map. For anything else, the finished files in the repository are enough. [How the map is made from data](mapa-z-dat.md) explains how the steps fit together.

## 1. Download the sources

They are saved in the `data-raw/` folder, which does not belong in Git.

| Command | What it downloads |
|---|---|
| `npm run data:osm` | the main OpenStreetMap extract |
| `npm run data:nodes` | traffic lights, crossings and road signs |
| `npm run data:water` | weirs and locks |
| `npm run data:green` | avenues of trees, hedges and flower beds |
| `npm run data:street` | squares and street furniture |
| `npm run data:dem` | ČÚZK elevation data |

Download the timetables from [PID open data](https://pid.cz/o-systemu/opendata/) and unpack them into `data-raw/gtfs/`.

OpenStreetMap servers are shared and free. Download once, and do not run several commands at the same time. If the main extract is interrupted, it picks up where it left off.

## 2. Build the map in a separate folder

Leave the finished data in `public/data/` alone for now. Save the result in a temporary folder:

```bash
node tools/build-world.mjs --terrain=public/data/terrain.bin --out=/tmp/map
```

Public transport is built the same way. The date sets the day the timetables are taken from:

```bash
node tools/build-transit.mjs --date=20261202 --world=public/data/world --out=/tmp/map
```

Building needs no internet connection.

## 3. Compare the result

Your download is a newer map than the one in the repository, so places you never touched will change too. To see the effect of your own edit:

1. Build the map from your sources **before editing** the script.
2. Edit the script and build it again into another folder.
3. Compare the two folders:

```bash
diff -rq /tmp/map-before /tmp/map-after
```

The same input and the same code always produce the same files. Only the tiles your edit affects should differ, along with the fingerprint in `pipeline.json`.

## 4. Replace the finished data

This command runs everything in the right order and overwrites `public/data/`:

```bash
npm run data:build
```

Then:

1. Run `npm run verify`.
2. Visit the places that changed and look for holes, doubled buildings and things hanging in the air.
3. Submit the whole `public/data/world/` folder, including `pipeline.json` and any deleted tiles.
4. If there is a new source or the date of the data has changed, update `public/data/LICENSE-DATA.md`.

## If something fails

- **A file is missing in `data-raw/`:** go back to downloading; the error message names the file.
- **A test reports an outdated map:** the script changed after the build. Build the map again; do not edit the fingerprint by hand.
- **The snapshot date does not match:** do not mix sources downloaded on different days.
