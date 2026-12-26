---
titulek: How to add a landmark
popis: When a catalogue entry is enough, when a landmark may have its own model and how to connect it.
druh: postup
adresa: add-a-landmark
overeno: 2026-12-23
---

# How to add a landmark

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

Most places need only a catalogue entry: the building is already in the city and simply gains a name and a description. Add a model of its own only when the map represents it badly.

## Check what is allowed

- **A model of its own** is only for historic works that are out of copyright. In the Czech Republic, copyright usually lasts 70 years after the author’s death.
- **A modern protected building or sculpture** stays a generic building from the map. It can be in the catalogue, but not have its own model.
- Check dimensions and appearance in public sources and note where they came from. Do not copy other people’s models, scans or photographs.

## 1. Add a catalogue entry

Open `src/data/landmarks.ts` and add an item to the `LANDMARKS` list:

```ts
{
  id: 'new-landmark', lat: 50.08700, lon: 14.42078, kind: 'church', photo: 150,
  get name() { return loc('Český název', 'English name'); },
  get info() { return loc('Krátký popis.', 'A short description.'); },
},
```

| Field | Meaning |
|---|---|
| `id` | a unique name in lower-case letters without diacritics, with hyphens; do not change it after release, as saved photo passes refer to it |
| `lat`, `lon` | position inside the detailed area |
| `kind` | type: `landmark`, `viewpoint`, `museum`, `church`, `park`, `activity`, `transport` or `shop` |
| `photo` | reward for the first photograph, in Czech crowns |
| `photoHeight` | the height to aim at when taking a photo; 12 metres if left out |
| `viewHeight` | height of the viewpoint, if you can climb up |

For memorial sites, add `noGameplayTarget: true`. They stay on the map but carry no reward.

You can stop here. Run `npm test` and look at the place on the map and in the photo pass.

## 2. Add a model

1. In `src/world/landmarkRules.ts`, add an entry to `TOWERS`: centre, rotation, dimensions and the IDs of the OpenStreetMap building parts the model replaces. Without them the landmark would stand there twice.
2. Write the model as a separate file in `src/world/`. `stoneBell.ts` is a good example.
3. Add it to `TOWER_MODELS` in `src/world/towerModels.ts` under the same key.
4. Prepare a simpler shape for longer distances. The outline must stay the same so that nobody notices the switch.

Take colours and materials from the kit the model receives. Landmarks are then drawn together and do not slow things down.

## 3. A detailed model for Ultra

This step is optional. The detailed model appears only at Ultra quality and only from close up; otherwise the ordinary model stays.

1. In `src/world/ultra/landmarks/`, add a function that builds the landmark with the `Mason` kit.
2. List it in `models.ts` under the same key as in `TOWERS`.
3. Add the expected height to the test `tests/unit/ultraLandmarks.test.ts`.

The whole model must stay under 420,000 triangles. Mark small decoration as fine; it is drawn only within 260 metres.

## 4. Check the result

- Walk around the landmark by day and by night, and look at it from the street, from a distance and from the aeroplane.
- Make sure you cannot walk through it and that passages are still open.
- Compare it with the real thing and note what is simplified.
- Run the [checks](testy.md) and [measure the drawing](rozpocty-vykonu.md#how-to-measure).

Include before and after pictures taken from the same spot.
