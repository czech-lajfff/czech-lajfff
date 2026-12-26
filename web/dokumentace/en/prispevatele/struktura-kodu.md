---
titulek: How the code is organised
popis: What is in each folder and how the parts fit together.
druh: vysvětlení
adresa: code-structure
overeno: 2026-12-23
---

# How the code is organised

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

The whole simulation runs in the browser. It is written in TypeScript; three.js draws the picture and Rapier handles the physics of small objects. The interface does not use a framework.

## Main folders

| Folder | What it contains |
|---|---|
| `src/` | the simulation program |
| `public/data/` | the finished map, terrain and timetables that the browser downloads |
| `tools/` | the scripts that create this data |
| `tests/` | unit tests and browser checks |

## Inside the program

| Folders in `src/` | What they look after |
|---|---|
| `core/` | the frame loop, time, input, modes and the links between the other parts |
| `world/`, `render/` | buildings, terrain, water, sky, landmarks and Ultra quality |
| `city/`, `people/` | weather, city sounds and street furniture, pedestrians |
| `roads/`, `vehicles/`, `transit/` | the road network and traffic, vehicles, public transport |
| `physics/` | physics; the character and camera have a folder of their own next to it |
| `activities/`, `attractions/`, `interiors/`, `missions/`, `sports/`, `airport/` | things to do in the city and places to enter |
| `ui/`, `i18n/`, `audio/` | map, phone and menus, text in two languages, sound |
| `save/`, `settings/` | saving and settings |
| `data/`, `geo/` | data formats, catalogues and conversion of geographic coordinates |

## How a frame is made

The heart of the program, in `core/`, holds everything together. In each frame it reads the input, moves time forward, updates the traffic, people and weather, and finally has three.js draw the picture.

The city is not loaded all at once. It is divided into squares 500 metres across, which are downloaded depending on where you are. They are unpacked outside the main thread so that the picture does not stutter. Distant buildings have simpler shapes.

## Coordinates

The internal unit is the metre, and the origin is in Old Town Square. The x axis points east, z south and y up. Zero height is the level of the Vltava below the Old Town weir.

## Principles you will meet in the code

- **Calculations are kept apart from drawing.** Rules are often in files ending in `Logic.ts`, so they can be tested without a browser.
- **Few draw calls.** Similar things are drawn together; otherwise the simulation could not keep up on weaker computers.
- **Every text in two languages.** [Changing text](texty.md) explains how.
