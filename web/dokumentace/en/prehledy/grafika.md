---
titulek: Graphics quality
popis: What each quality level changes, which one is chosen for you and what kind of computer it suits.
druh: přehled
adresa: graphics
overeno: 2026-12-23
---

# Graphics quality

Change the quality under **Esc → Settings → Graphics**. You choose from four previews of the same spot. The change takes effect straight away, with no need to reload the page.



## Which one is for you

| Level | What kind of computer |
|---|---|
| Low | an older or slower computer, a phone or a tablet |
| Medium | an ordinary laptop with integrated graphics |
| High | a computer with a dedicated graphics card |
| Ultra | a powerful dedicated graphics card |

We tune the medium level to reach 60 frames per second on Intel UHD 630 graphics at 1280 × 720. A larger display needs a faster graphics card. We have not yet measured exact minimum requirements, nor what Ultra needs.

## What the levels set

<!-- tabulka:kvalita -->
| Setting | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Shadows | no | yes | yes | yes |
| Shadow resolution | – | 1024 × 1024 | 2048 × 2048 | 4096 × 4096 |
| Roof detail | Low | Medium | High | High |
| Resolution (max pixel ratio) | 1× | 1× | 1.5× | 1.5× |
| Draw distance | 1.0 km | 1.4 km | 1.8 km | 2.2 km |
| Tree density | 40% | 75% | 100% | 100% |
| Pedestrian density | 35% | 70% | 100% | 100% |
| Ultra effects | no | no | no | yes |
<!-- /tabulka -->

- **Resolution (max pixel ratio)** is an upper limit. Values above 1× only matter on high-density displays, such as those on a Mac or a phone.
- **Draw distance** sets how far away buildings are drawn in more detail. Trees and street details follow it.
- **Roof detail** switches between accurate roofs from the city’s 3D model and simpler ones from the map.

## What Ultra adds

Besides higher numbers, Ultra downloads more detailed landmarks, cars and public transport vehicles, trees, the surface of the Vltava, people, street furniture and some interiors. It adds finer shadows, reflections, glowing lights and heavy snowflakes when it snows. Until everything has downloaded, you see the city in its ordinary form.

- **People** have different faces, and some wear glasses or have beards.
- **Snow and mud** keep the marks of shoes, wheels and dogs’ paws. Cars wear the main streets down to the tarmac, while side streets stay white. There are no marks on bridges yet.
- **The metro** runs through a dark tunnel, the carriage is reflected in the windows and every train carries different people.

You can turn the detailed look on or off separately with **Ultra effects**.

## How the level is chosen for you

On your first visit, the simulation looks at what the browser reveals about your computer. The rules run from the top, and the first match decides:

| What the browser reports | Level chosen |
|---|---|
| graphics drawn by the processor instead of a graphics card | Low |
| a touch device or a mobile graphics chip | Low |
| at most 2 GB of memory or 2 processor cores | Low |
| a recognised powerful card; if memory and cores are reported too, at least 8 GB and 6 cores | Ultra |
| Safari on a Mac, other Intel graphics, or integrated Radeon graphics | Medium |
| at most 4 GB of memory | Medium |
| anything else | High |

Powerful cards include the GeForce RTX series, GeForce GTX 1660, Radeon RX 6600 and Intel Arc A750.

The guess can be wrong, so feel free to change it:

- **Firefox** rounds the name of the card, so it never chooses Ultra by itself.
- **Safari on a Mac** does not reveal which chip the computer has. Every Mac therefore gets Medium, even if it can do better.

The preview of the level chosen for you is marked **Recommended for this device**. The simulation never changes a level you picked yourself; at most, it offers a lower one if it keeps slowing down.

## Your own settings

The individual items are under **Detailed graphics settings**. Once you change one, no preview is selected any more and your settings are marked as custom. To go back, pick one of the levels or use **Reset to defaults**, which also resets your other settings. Your language and appearance stay as they are.

If a slower graphics card needs some help, try these one at a time:

1. turn off **Shadows**,
2. lower **Resolution (max pixel ratio)**, below 1× if need be,
3. reduce **Draw distance**.
