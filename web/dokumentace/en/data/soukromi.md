---
titulek: Privacy in the simulation
popis: What stays in your browser, what the simulation connects to and how to delete your data.
druh: přehled
adresa: privacy
overeno: 2026-12-23
---

# Privacy in the simulation

The simulation has no accounts or adverts and does not use cookies. Your progress, settings and photos stay in your browser.

This page is about the simulation itself. The project website has its [own privacy information](https://czech-lajfff.rhiz3k.dev/en/privacy/).

## What is stored in your browser

| What | What for |
|---|---|
| Saved progress | your position, money, tickets and other progress, separately for each mode |
| Settings and appearance | graphics, sound, controls, language and how your character looks |
| Photo album | the pictures you take in the simulation |
| Phone use | how many times each app has been opened, so that the most used ones appear at the bottom |
| Latest weather | so that it need not be downloaded every time |
| Weather note already shown | so that it does not appear on every visit |

The simulation does not send any of this anywhere. A [problem report](../postupy/reseni-potizi.md#something-went-wrong) is not sent either; only you get the text. [Saving](../postupy/ukladani.md) explains when data is saved and what deletes it.

## What the simulation connects to

| Where | Why | What it learns |
|---|---|---|
| The server the simulation runs on | to download the program, map and sounds | your IP address and the usual details a browser sends to every website |
| [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/), Cloudflare, Inc., USA | to count visits and measure loading speed | the page visited, where the visit came from, loading times, the usual browser details and, when connecting, your IP address |
| [Open-Meteo](https://open-meteo.com/) | actual weather, at most every 15 minutes, or 5 after an error | your IP address; the request is always for central Prague and never includes your real location or your place in the simulation |

The simulation does not ask for access to your location, camera or microphone.

We use Cloudflare Web Analytics at the public address. Cloudflare [keeps full data for 7 days, then a sample of about 10%](https://developers.cloudflare.com/web-analytics/faq/). For the last 6 months, we can see how many visits there were by page, referring link, country, browser, operating system and device type, and how long pages took to load. According to Cloudflare, it [uses no cookies or other browser storage](https://www.cloudflare.com/web-analytics/) and [does not track individual people across websites](https://developers.cloudflare.com/web-analytics/data-metrics/data-origin-and-collection/). The legal basis is our legitimate interest in knowing how many people visit and how quickly pages load. You can block it, for example with a browser extension, and the simulation will still work.

Would you rather not connect to Open-Meteo? Under **Settings → Weather**, choose **Based on climate**. On your first visit, a note on the start screen tells you about this and no request is sent until you start, so you have time to change the setting. On later visits, the weather is downloaded while the simulation is loading. Your choice is remembered.

## Voice

Public transport announcements, navigation, messages about jobs and call-outs and some spoken lines are read by a voice from your browser or operating system. Depending on the browser and voice, its maker may process the text. The simulation writes the text, and it contains nothing you have typed. To turn the voice off, use the **Transit announcements and navigation** slider in the settings.

## Links to other sites

Some phone screens and the start screen link to the websites of our data sources. They open only when you click them, and their operators’ rules apply there.

## How to delete your data

- **Saved progress only:** follow [Start again](../postupy/ukladani.md#start-again).
- **Everything:** in your browser settings, clear the site data for the simulation’s address. This also removes your settings and photo album.

Deleted data cannot be recovered. We do not have a copy.
