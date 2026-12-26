---
titulek: How to write documentation
popis: Types of page, the file header, placeholders and wording that keep the texts consistent.
druh: postup
adresa: writing-documentation
overeno: 2026-12-23
---

# How to write documentation

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

The documentation is written in Markdown and lives in `web/dokumentace/`. Every page has a Czech version in `cs/` and an English one in a file of the same name in `en/`.

## 1. Choose the type of page

Each page has one purpose. If a how-to starts explaining at length, split it into two pages and link them.

| Type | What it is for | Example |
|---|---|---|
| `návod` (tutorial) | takes a newcomer through step by step | [Getting started](../zaciname/prvni-spusteni.md) |
| `postup` (how-to) | helps with a specific task | [Using public transport](../postupy/mhd.md) |
| `přehled` (reference) | lets you look something up quickly | [Controls](../prehledy/ovladani.md) |
| `vysvětlení` (explanation) | shows how and why something works | [How the world works](../data/svet.md) |

The types follow the [Diátaxis](https://diataxis.fr) method.

## 2. Create both files

Every file starts with a header:

```yaml
---
titulek: Using public transport
popis: One sentence about what the page covers.
druh: postup
adresa: public-transport
overeno: 2026-12-23
---
```

- Field names and the value of `druh` stay in Czech, even in the English file.
- `titulek` (title) must match the main heading.
- `adresa` is part of the web address and differs in each language.
- `overeno` is the day you last compared the text with the simulation or the code. Do not change it just because you fixed a typo.

Both versions have headings in the same order and at the same levels. Add a new page to both `index.md` files too.

## 3. Check every claim

Before you write something, find it in the code or the data, or try it out. If something is only an estimate or a plan, say so. Avoid figures that change often.

## 4. Use placeholders

Do not copy button names by hand; insert a placeholder. The build fills in the current text in the right language.

| Placeholder | What it becomes |
|---|---|
| `ui:` and a text key | a label from the simulation, for example from the key `ui.settings` |
| `nazev` | the name of the project |
| `verze` | the version number |

Wrap the placeholder in double curly brackets. In the text, Settings then looks like any other word.

Some tables, such as ticket prices, are written from the code. Do not edit them by hand.

## 5. Keep it short

- Write as if you were explaining it to a friend. Use British English, and the informal “ty” in Czech.
- Say what the reader should do first, then why.
- Put keys and on-screen names in bold, and files and commands in `code`.
- We call the project a “simulation” and the people “visitors” or “users”.
- HTML does not belong in the text.
- Save images as WebP of up to 200 kB in `web/verejne/obrazky/dokumentace/` and add a description that also serves people who cannot see them. Then run the check with `--zapsat` to record their dimensions for the website.

The English version does not have to be a literal translation. What matters is that it says the same thing.

## 6. Run the check

```bash
node web/dokumentace/kontrola.mjs
```

It finds missing translations, mismatched headings, broken links, unknown placeholders, outdated tables and words we do not use. To refresh the tables taken from code, add `--zapsat`.

It cannot check the meaning, though. Finish by reading the whole page aloud.
