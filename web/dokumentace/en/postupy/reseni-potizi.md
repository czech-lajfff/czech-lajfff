---
titulek: Troubleshooting
popis: What to do when the simulation will not start, stutters, stays silent or reports a problem with saving.
druh: postup
adresa: troubleshooting
overeno: 2026-12-23
---

# Troubleshooting

Find what you are seeing and work through the steps in order. Before you clear any browser data, check [what you would lose](ukladani.md#where-your-data-is).

## The simulation will not start

### WebGL 2 is unavailable

The browser could not draw with WebGL 2.

1. Switch on hardware acceleration in your browser settings and restart the browser.
2. Try an up-to-date version of Chrome, Edge, Firefox or Safari on a computer.
3. Update your graphics driver.

### Loading ended with an error

The text under the progress bar starts with “Loading failed”. One of the map files did not download.

1. Check your connection.
2. Press **Try again**. The page loads again and your saved progress stays.

### City data version does not match

Your browser is holding on to older files. Reload without the cache: **Ctrl + Shift + R**, or **Cmd + Shift + R** on a Mac.

## The picture stutters

If the picture keeps slowing down, you may be offered **Lower quality**. This appears once per visit at most. You can also lower the quality yourself at any time:

1. Press **Esc** and open **Settings**.
2. Under **Graphics**, click the preview of the next lower level.
3. If that is not enough, open **Detailed graphics settings**, turn off **Shadows** and reduce **Draw distance**.

Does the page say “The CPU is rendering the graphics”? Then the browser is not using your graphics card. Switch on hardware acceleration; without it, even low quality will not help much.



For what each level changes, see [Graphics quality](../prehledy/grafika.md).

## Part of the city is missing

“Part of the city won’t load. Check your connection – we’ll keep trying.” means the connection dropped. The simulation keeps trying, and the area fills in once you are back online. There is no need to reload the page.

## There is no sound

1. Click the picture. Browsers only allow sound after a click or a key press.
2. Under **Settings → Sound**, make sure **Mute sound** is off and the volumes are not at zero.
3. Check that the browser tab itself is not muted.

Are only the public transport announcements or the navigation voice missing? They use a voice from your system or browser. Install a Czech voice for the announcements and an English one for navigation in English. You can also switch on **Captions for important sounds** to read the announcements instead.

## The mouse does not turn the view

1. Click the picture so that the browser captures the pointer.
2. If it will not, hold the left button and drag to look around.
3. Is the movement too fast or upside down? Change **Mouse and touch sensitivity** and **Invert Y axis** in the settings.

## The gamepad does not respond

Press any button on it after connecting. Until you do, the browser does not show it to the page. Gamepads that the browser reports with the standard layout will work.

## The weather does not match Prague

1. Under **Settings → Weather**, choose **Real, as in Prague now**.
2. Open **Weather** on your phone. At the bottom you will find the time of the last update, or a note that live weather is unavailable.

Without a connection to Open-Meteo, the weather is drawn at random from Prague’s climate.

## Something went wrong

The simulation hit an error, or the browser lost the graphics card, often after the computer went to sleep. The message also tells you whether the latest state was saved. Press **Reload the page**.

If it keeps happening, lower the quality and close other demanding tabs and programs.

The **Report a problem** button is on this screen and in the pause menu (**Esc**). It shows the full text of a report, which you can copy or download. It contains the simulation’s version, your browser, graphics card, quality, drawing speed and the latest errors. Your place, photos and saved progress are not in it. **Nothing is sent automatically**, and we do not have an address for reports yet.

## Saving does not work

The [Saving](ukladani.md#if-saving-fails) page explains the messages about saving and what to do about each.
