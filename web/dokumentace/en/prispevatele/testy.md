---
titulek: Checks and tests
popis: Which checks to run before you send a change, and what each one covers.
druh: postup
adresa: tests
overeno: 2026-12-23
---

# Checks and tests

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

## Before every code change

```bash
npm run verify
```

This checks the types, runs the unit tests and builds the project, in that order. If one step fails, the next does not run.

You can also run the steps separately:

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | TypeScript types |
| `npm test` | unit tests |
| `npm run build` | types and the build |

To run a single test file, for example:

```bash
npx vitest run tests/unit/i18n.test.ts
```

## If the change shows on screen

```bash
npm run verify:browser
```

This compares your branch with the main one, picks checks based on the files you changed and runs them in a real browser. It prints the results as a table and saves detailed logs in `test-results/verify/`.

You can name a particular check; `smoke` covers a basic start:

```bash
npm run verify:browser -- smoke
```

Before the first run on Ubuntu or Debian, install Chromium and its system dependencies. You need administrator privileges to install system packages. On a machine without a display, also install Xvfb and the software rendering packages:

```bash
npx playwright install --with-deps chromium
sudo apt-get install -y --no-install-recommends xvfb xauth libgl1 libglx-mesa0 libgl1-mesa-dri libegl1
```

On a Mac or Windows, add `--gl=gpu` after `--` to use the Chrome you have installed. The checks are demanding, so do not run several at once.

## When to add a test

- **A calculation or rule:** a unit test in `tests/unit/`.
- **A bug fix:** a test that fails without the fix.
- **A new feature on screen:** try it in a browser and watch the console for errors.

A change that draws something new must not slow the simulation down noticeably. Measure it before and after, in the same place.
