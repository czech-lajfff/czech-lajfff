---
titulek: How to contribute
popis: Rules for contributions, the MIT licence, the DCO and what can be added to the project.
druh: postup
adresa: contributing
overeno: 2026-12-26
---

# How to contribute

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

The binding rules are the ones in the repository. This is a short version.

## What has been decided

- **The code is under the MIT licence** and will stay that way. You may use, change and share it if you keep the licence text and the author’s name.
- **The data and third-party content have licences of their own.** [Data sources and licences](../data/zdroje-dat.md) explains them.
- **A DCO sign-off is enough.** You will not sign a CLA, and you do not transfer the rights to your code to anyone.

## What the DCO is

The [Developer Certificate of Origin](https://developercertificate.org/) is a short statement that you have the right to provide your contribution under the project’s licence. You confirm it with a `Signed-off-by` line in every commit. Git can add it for you:

```bash
git commit -s
```

The line contains the name or nickname and the email from your Git settings, and stays publicly visible in the history. If you do not want to publish your own address, first set up the `noreply` address that GitHub offers.

If you write the code at work or as a commission, check first that you are allowed to provide it.

## How a change works

1. Agree on every change in an issue first. We close pull requests that were not agreed on.
2. Keep each change to one topic and say what changes, why, and how it was checked.
3. Run the [checks](testy.md).
4. For a visual change, attach pictures from before and after, taken from the same place.
5. A person who maintains the project reads the change before it is accepted.
6. We merge an accepted change in the public repository and copy it into development the same day. Development happens in a separate private repository and reaches the public one about once a day.

## What can be added

| Type | Condition |
|---|---|
| Code | your own, or compatible with MIT and with its origin stated |
| Models, textures and sounds | your own under CC0, or third-party under CC0 or CC BY 4.0 with source, author and date |
| Map data | only through the project’s scripts and with a licence record |

**Do not add** content from other simulations, commercial maps or their 3D views, logos and brands, detailed models of protected modern buildings and sculptures, anything under an “NC” or “ND” licence, other people’s personal data, passwords or keys.

## Working with AI

AI tools are used on this project, so we do not ban them. Under the rules, you say that you used AI, understand the change and take responsibility for it.

## What you can do now

Improve the map itself in [OpenStreetMap](https://www.openstreetmap.org/). Your correction helps everyone who uses the map, and reaches the simulation the next time the data is rebuilt.
