---
titulek: How to add a sound
popis: When to synthesise a sound and when to use a recording, which licence it needs and how to connect it.
druh: postup
adresa: add-a-sound
overeno: 2026-12-23
---

# How to add a sound

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

Most sounds are synthesised right in the browser. Recordings are used mainly for city noise, crowds and rain, where synthesis would sound artificial.

## 1. Choose a method

| Sound | Method |
|---|---|
| a short beep, a crash, an engine | synthesis in `src/audio/AudioFx.ts` |
| long background noise that repeats | a recording used as a loop |
| clinking glasses and other small noises | several short sounds in one file |

## 2. Check the licence of a recording

Only **CC0** and **CC BY** licences are allowed. The author of a CC BY recording must also appear in the simulation’s credits. Read the terms on the source’s own page, then note the author, link, download date and your edits in `public/data/LICENSE-DATA.md`.

A recording of your own must not contain strangers’ intelligible speech or music from loudspeakers. Do not add real public transport announcements; the simulation reads them with the browser’s voice.

## 3. Prepare the file

- MP3 at 32 kHz and no larger than 0.4 MB; a bigger file fails the test.
- A loop must join up without a click. Leave a short overlap at both ends.
- Match the volume to the other recordings, which are at roughly −24 LUFS.

City noise is prepared by `tools/audio/build-audio.py`; animals, weather and sport by `tools/audio/build-nature.py`. Both need Python with numpy and scipy, and ffmpeg. The finished file belongs in `public/data/audio/`.

## 4. Connect it

1. Add the name and file to `src/audio/sampleList.ts`, or to `src/audio/natureSamples.ts` for nature and sport.
2. Send the sound to the shared output with `soundOut` and choose a group. Never send it straight to the speakers:

| Group | What belongs there |
|---|---|
| `city` | city noise and weather |
| `vehicles` | cars, trams, sirens |
| `people` | footsteps and voices |
| `ui` | interface sounds |
| `music` | music |

3. For background noise, set the volume by place, hour and weather in `src/city/soundscape.ts`.
4. Provide a synthesised stand-in. A recording is downloaded only when needed, and there should be no silence until then.

The shared output adds the echo of the streets and keeps the sound from getting too loud.

## 5. Add a caption

If a sound carries information, such as a siren or thunder, people who cannot hear it must be able to notice it too. Add the caption text in both [languages](texty.md).

## 6. Check the result

- Listen to it in a street, in a square and indoors, by day and by night.
- Try the volume sliders in the settings, and full mute.
- Run `npx vitest run tests/unit/soundscape.test.ts`, then the other [checks](testy.md).
