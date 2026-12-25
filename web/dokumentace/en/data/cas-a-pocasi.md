---
titulek: Time, weather and seasons
popis: Why the simulation runs on Prague time, where the weather comes from and what happens without a connection.
druh: vysvětlení
adresa: time-and-weather
overeno: 2026-12-23
---

# Time, weather and seasons

When it is a rainy evening in Prague, it is a rainy evening in the simulation too. The clock, the weather, the sky and the trees all follow the real day.

## The clock

The simulation shows Prague time even if you open it on the other side of the world. It switches between summer and winter time by itself. If you put your computer to sleep and come back later, the clock catches up.

Time keeps running after you close the page. A 30-minute ticket therefore expires after half an hour, whether the simulation is open or not.

You can set your own date and time only in God mode.

## The Sun and the Moon

The position of the Sun is calculated for Prague and the current day, so sunrise, sunset, day length and the direction of shadows are right. The Moon has the correct phase and place in the sky. It also gives light: nights are brighter when it is full.

## Real weather

The weather comes from [Open-Meteo](https://open-meteo.com/). The simulation asks about central Prague and uses the answer for the whole city, so it rains either everywhere or nowhere.

- It updates every 15 minutes, or after 5 if there was an error.
- Between two readings, the sky, wind and rain change smoothly.
- When rain starts, streets get wet gradually, then dry depending on temperature, wind and sunshine. Snow melts.
- At Ultra quality, you leave footprints in snow and mud. Heavy snowfall covers them, and rain washes them out of the mud.

### Without a connection

The latest readings stay in your browser and are used until they are 6 hours old. After that, the weather is drawn at random from what is usual for Prague in that month, based on Czech Hydrometeorological Institute (ČHMÚ) averages for 1991–2020. January will probably be cold and July warm, but it need not match the actual day.

You can also choose this for good: **Settings → Weather → Based on climate**. [Privacy](soukromi.md#what-the-simulation-connects-to) explains what is sent when the simulation asks for the weather.

## Seasons

Deciduous trees and shrubs change through the year by species: when they come into leaf, flower, turn and shed. Limes, for example, come into leaf in late April and early May and lose their leaves from late October. Horse chestnuts start to turn as early as September. Neighbouring trees differ by a few days so that an avenue does not change colour all at once.

The dates are averages. A real spring or autumn can come a week or two earlier or later, and the simulation will not notice.

People’s clothes, outdoor café seating and the ferry season also follow the time of year and the temperature.
