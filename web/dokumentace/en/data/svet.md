---
titulek: How the world works
popis: How the city loads in tiles, why the level of detail changes, and how the terrain and the Vltava are made.
druh: vysvětlení
adresa: how-the-world-works
overeno: 2026-12-23
---

# How the world works

The whole city would barely fit into a browser’s memory at once, and the graphics card could not keep up with drawing it. The simulation therefore keeps only your surroundings in full detail and shows the rest more simply.

## Tiles

The map is divided into 575 squares, each 500 metres across. Every square holds the buildings, streets, greenery and street furniture for its area.

- Tiles within about 850 metres are loaded.
- Tiles more than 1,200 metres away are dropped from memory. The gap between the two figures stops tiles on the edge from loading over and over.
- The work is done in a background thread so that the picture does not stutter.

If a tile fails to download, the simulation tries again, first after two seconds and then with longer pauses of up to a minute. After the third failure it leaves the area empty and keeps trying. An empty patch of city therefore usually points to a connection problem.

## Detail and distance

Distant things take up only a few pixels, so they get a simpler shape. These are the approximate limits at medium graphics quality:

| What | When it is simplified |
|---|---|
| Buildings | a coarser shape beyond the loaded tiles, coarser still from 2.2 km, only large ones from 4.5 km |
| Trees | in steps from 70, 200 and 700 metres |
| Landmarks | from 350 metres and again from 1 kilometre |
| Bridges | no detailed railings from 450 metres |
| Public transport vehicles | from 140 metres |

A longer draw distance moves these limits further out, a shorter one brings them closer. [Graphics quality](../prehledy/grafika.md) shows what each level changes.

## Terrain

Heights come from ČÚZK elevation data and are stored every 10 metres. The grid is finest around you, and each ring further out doubles the spacing. The rings move with you as you travel.

Beyond the detailed area, a coarser landscape made from satellite data takes over. It loads only when needed: when you look from high up, fly, or leave the city.

## The Vltava

The river is not at the same level everywhere, because weirs divide it. The simulation has five sections, each at its own height, which we measured from the elevation data.

| Section | Water level |
|---|---|
| above Šítkovský Weir | 187.55 m above sea level |
| between Šítkovský Weir and Old Town Weir | 186.25 m above sea level |
| between Old Town Weir and Helmovský Weir | 185.10 m above sea level |
| between Helmovský Weir and Troja | 180.70 m above sea level |
| below the weir at Troja | 175.65 m above sea level |

The level does not change during the year. Below Troja the river is simplified to a single height, so the drop at the Troja weir is larger than in reality.

## What this means for you

- When you fly fast, the detail below you fills in gradually.
- If the picture stutters, try a shorter draw distance first. It cuts down the buildings and trees far away.
- The city is only as good as the data it was made from. [What is accurate and what is simplified](presnost.md) explains where we estimate.
