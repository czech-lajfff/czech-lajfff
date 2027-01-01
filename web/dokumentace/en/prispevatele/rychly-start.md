---
titulek: Quick start for developers
popis: From downloading the project to your first visible change.
druh: návod
adresa: quick-start
overeno: 2026-12-28
---

# Quick start for developers

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

By the end, you will have the simulation running on your own computer with a change of yours in it.

## What you need

- [Node.js](https://nodejs.org/) 24 (the version our checks use; 22.13 or later 22.x and 26 or later also work)
- [Git](https://git-scm.com/)
- a browser with WebGL 2: Chrome, Edge, Firefox or Safari

The map data is part of the project, so there is nothing else to download.

## 1. Start the simulation

In the project folder, install the dependencies and start the development server:

```bash
npm ci
npm run dev
```

Open the **Local** URL printed by Vite, usually `http://localhost:5173`. If that port is in use, Vite may choose another. You will see the same start screen as any visitor.

## 2. Change something you can see

1. Open the file `src/i18n/strings/ui.ts`.
2. Find the line with the key `'phone.app.map'`. It appears twice: first in Czech, then in English.
3. Change the English text `Map` to `My map` and save the file.
4. The browser reloads the page by itself. If it does not, reload it yourself.
5. Set the language to English, enter the city and press **P**.

The app on the phone has a new name. You have just made your first change.

## 3. Undo it

```bash
git checkout -- src/i18n/strings/ui.ts
```

## Where next

- [How the code is organised](struktura-kodu.md): where to find things
- [Checks and tests](testy.md): what to run before you send a change
- [How to contribute](jak-prispet.md): licence and rules
