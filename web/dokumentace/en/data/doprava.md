---
titulek: How traffic and transport work
popis: Where the public transport lines come from, what guides the cars and how the traffic lights differ from reality.
druh: vysvětlení
adresa: how-transport-works
overeno: 2026-12-23
---

# How traffic and transport work

Trams run on real routes and cars drive on real streets. How many you meet, and exactly when they arrive, is up to the simulation. This page explains where the line is. Modern trams in the simulation share one generic model. Timetables specify routes and times, with no vehicle model assigned to each service.

## Public transport

The lines come from the Prague Integrated Transport (PID) timetables for Wednesday 2 December 2026. The detailed area has 233 of them:

| Type | Lines |
|---|---|
| buses | 157 |
| trams | 36 |
| trains | 30 |
| trolleybuses | 4 |
| metro | 3 |
| ferries | 2 |
| funicular | 1 |

### By interval, not by the minute

From the timetable, the simulation takes the route, the stops, the operating hours and the usual interval. It then spreads vehicles along the route so that their number roughly matches. To keep things running smoothly there are fewer than in reality, buses above all.

A tram will therefore not turn up at exactly 8:12 because the real stop says so. Historic line 41 does follow its real departure times.

### Nights, holidays and seasons

- The metro runs from 4:40 am to 12:24 am, and longer on New Year’s Day 2027.
- Night trams run every 30 minutes, or every 20 in the early hours of Saturday and Sunday.
- Ferries have their own seasons and follow the weekend timetable on public holidays.
- Diversions, delays and changes made after 2 December are not included.

For boarding and ticket prices, see [Using public transport](../postupy/mhd.md).

## Cars

The road network comes from OpenStreetMap, including one-way streets, speed limits and the number of lanes where the map has them. The cars themselves do not correspond to real vehicles.

They appear 70 to 360 metres from you and disappear beyond 430 metres. At most 18, 32 or 44 are on the move at once, depending on graphics quality. At night, traffic further away is shown only as lights.

### How many there are

| When | Traffic compared with the peak |
|---|---|
| around 7:30 am and 4:30 pm | heaviest |
| midday | about 70% |
| the dead of night | about 12% |

There are more cars in the rain and fewer in snow and fog. These are our estimates, not traffic counts.

### How drivers behave

Each driver watches the car in front and keeps a distance that suits the speed. Drivers give way at junctions, get into lane, stop for pedestrians and make room for emergency vehicles with their lights and siren on. They enter a junction with traffic lights only when they can leave it again.

Cars drive around an obstacle on the road, such as the scene of a call-out. When a street is closed, they turn round or go another way. Even so, they sometimes get stuck or overlap, mostly in the centre.

## Traffic lights

The positions of traffic lights come from the map. We have no public source for their timing, so every junction uses the same simple plan: 17 seconds of green, 3 seconds of amber and 2 seconds of red for everyone. Then the other direction gets its turn. A full cycle takes 44 seconds.

Trams follow the same plan as the cars heading their way. Prague’s own tram signals and their priority are not modelled. Cars from the side wait until a tram has cleared the junction.

We place signs, lamps and other street furniture so that they do not stand in a tram’s path. Where they would be in the way, we moved them to the side or left them out, so their positions may not match reality exactly.

## What this means for you

The simulation shows you where a line goes and where it stops. Do not use it to plan a real journey or to estimate a driving time. [What is accurate and what is simplified](presnost.md) lists other simplifications.
