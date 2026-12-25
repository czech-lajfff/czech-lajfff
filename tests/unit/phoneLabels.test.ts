import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cs, en, type TKey } from '../../src/i18n/dict';
import * as multiplayer from '../../src/multiplayer/strings';

/** Šířky znaků písma rozhraní (řez 400) v násobcích velikosti písma, přímo z WOFF2. */
function fontWidths(path: string): (text: string) => number {
  const file = readFileSync(path), KNOWN = ['cmap', 'head', 'hhea', 'hmtx'];
  let at = 48, offset = 0;
  const number = () => { let n = 0, c: number; do { c = file[at++]; n = n * 128 + (c & 127); } while (c & 128); return n; };
  const tables = new Map<string, [number, number]>();
  for (let i = file.readUInt16BE(12); i > 0; i--) {
    const flags = file[at++], index = flags & 63, custom = index === 63 ? file.toString('latin1', at, at += 4) : '';
    const length = number(), glyphs = index === 10 || index === 11;
    const packed = glyphs ? flags >> 6 !== 3 : flags >> 6 !== 0, size = packed ? number() : length;
    const tag = custom || KNOWN[index];
    if (tag) { expect(packed, tag).toBe(false); tables.set(tag, [offset, size]); }
    offset += size;
  }
  const data = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const table = (tag: string) => { const [from, size] = tables.get(tag)!; return data.subarray(from, from + size); };
  const cmap = table('cmap'), hmtx = table('hmtx'), upem = table('head').readUInt16BE(18), metrics = table('hhea').readUInt16BE(34);
  let sub = 0;
  for (let i = 0; i < cmap.readUInt16BE(2); i++) { const o = cmap.readUInt32BE(8 + i * 8); if (cmap.readUInt16BE(o) === 4) sub = o; }
  expect(sub, 'cmap formátu 4').toBeGreaterThan(0);
  const segments = cmap.readUInt16BE(sub + 6);
  const glyph = (code: number) => {
    for (let s = 0; s < segments; s += 2) {
      if (code > cmap.readUInt16BE(sub + 14 + s)) continue;
      const start = cmap.readUInt16BE(sub + 16 + segments + s), delta = cmap.readUInt16BE(sub + 16 + 2 * segments + s), range = sub + 16 + 3 * segments + s, skip = cmap.readUInt16BE(range);
      if (code < start) return 0;
      if (!skip) return (code + delta) & 0xffff;
      const id = cmap.readUInt16BE(range + skip + 2 * (code - start));
      return id && (id + delta) & 0xffff;
    }
    return 0;
  };
  return text => [...text].reduce((sum, c) => {
    const id = glyph(c.codePointAt(0)!);
    expect(id, `písmo nemá znak ${c}`).toBeGreaterThan(0);
    return sum + hmtx.readUInt16BE(4 * Math.min(id, metrics - 1)) / upem;
  }, 0);
}

/** Popisky všech ikon domovské obrazovky; nová aplikace sem patří také. */
const APPS: TKey[] = ['phone.app.map', 'phone.app.tickets', 'phone.app.photos', 'phone.app.taxi', 'phone.app.drone', 'phone.app.notices', 'phone.app.settings',
  'phone.app.sound', 'phone.app.save', 'phone.app.help', 'phone.app.credits', 'phone.app.trip', 'phone.app.airport', 'phone.app.tramDriver', 'phone.app.lodging',
  'phone.app.technical', 'phone.app.urna', 'progress.app', 'maintenance.title', 'jobs.title', 'jobs.missionTitle', 'courier.app', 'attr.app', 'flat.title', 'own.title',
  'waste.title', 'fire.app', 'flood2002.app', 'flood.app', 'guide.title', 'auto.app', 'skills.title', 'career.title', 'studio.album', 'nightRace.app',
  'driverPoints.app', 'running.app', 'tow.title', 'parkour.app', 'police.title', 'waterSports.recordsApp', 'faunaAtlas.app', 'hack.title'];

const css = readFileSync('src/ui/phone.css', 'utf8');
const value = (rule: RegExp) => { const found = rule.exec(css); expect(found, String(rule)).not.toBeNull(); return Number(found![1]); };
const COLUMN = value(/#phone \.apps \{[^}]*minmax\(([\d.]+)rem, 1fr\)/), FONT = value(/#phone \.app \{[^}]*font: 400 ([\d.]+)rem/);
const DOCK = value(/\.phone-dock \.app \{ font-size: min\([\d.]+rem, ([\d.]+)cqi\)/), ICON = value(/^\.app-icon \{[^}]*width: ([\d.]+)rem/m), DOCK_ICON = value(/\.phone-dock \.app-icon \{ max-width: ([\d.]+)cqi/), SPACING = value(/#phone \.app \{[^}]*letter-spacing: (-?[\d.]+)em/), GAP = 4;

/** Nejužší sloupec v násobcích písma popisku: skupiny aplikací a lišta. Odsazení odpovídají phone.css. */
function columns(viewport: number, rem: number, touch: boolean, low: boolean) {
  const phone = low && touch ? Math.min(40 * rem, viewport - 150) : Math.min(22.5 * rem, viewport - 16);
  const content = phone - 6 - 12 - 36 - (touch ? 0 : 12), apps = content + 20; // na počítači zabírá místo posuvník
  const least = low ? Math.max(COLUMN * rem, (apps - 20) / 6) : COLUMN * rem, count = Math.floor((apps + GAP) / (least + GAP) + 1e-6);
  const dockFont = Math.min(FONT * rem, content * DOCK / 100);
  return { count, apps: (apps - GAP * (count - 1)) / count / (FONT * rem), dock: (content + 16 - 3 * GAP) / 4 / dockFont, dockFont,
    // mezera mezi ikonami v px; na nízkém okně jsou ikony menší
    iconGap: Math.min((apps - GAP * (count - 1)) / count - ICON * rem, (content + 16 - 3 * GAP) / 4 - Math.min(ICON * rem, content * DOCK_ICON / 100)) + GAP };
}

describe('popisky ikon v telefonu', () => {
  const em = fontWidths('src/ui/fonts/signika-ui.woff2'), width = (text: string) => em(text) + SPACING * [...text].length;
  const labels = [cs, en].flatMap((dict, i) => [...APPS.map(key => String(dict[key])), [multiplayer.cs, multiplayer.en][i].title]);
  // šířka okna, velikost písma stránky (20 px = větší písmo), dotyk, okno do výšky 500 px
  const SCREENS: [string, number, number, boolean, boolean][] = [
    ['počítač', 1280, 16, false, false], ['počítač, větší písmo', 1280, 20, false, false], ['nízké okno', 1280, 16, false, true], ['4K', 3840, 32, false, false],
    ...[320, 360, 390, 430].flatMap(w => [16, 20].map((rem): [string, number, number, boolean, boolean] => [`telefon ${w} px, písmo ${rem}`, w, rem, true, false])),
    ...[568, 667, 844].flatMap(w => [16, 20].map((rem): [string, number, number, boolean, boolean] => [`telefon na šířku ${w} px, písmo ${rem}`, w, rem, true, true])),
  ];

  it.each(SCREENS)('%s: nejdelší slovo se vejde do sloupce a popisek na dva řádky', (_name, viewport, rem, touch, low) => {
    const { count, apps, dock, dockFont, iconGap } = columns(viewport, rem, touch, low);
    expect(count).toBeGreaterThanOrEqual(3);
    expect(dockFont).toBeGreaterThanOrEqual(11);
    expect(iconGap, 'mezera mezi ikonami').toBeGreaterThanOrEqual(8);
    for (const column of [apps, dock]) for (const label of labels) {
      const lines = label.split(' ').reduce<string[]>((all, word) => {
        const joined = all.length ? `${all.at(-1)} ${word}` : word;
        return all.length && width(joined) <= column ? [...all.slice(0, -1), joined] : [...all, word];
      }, []);
      expect(Math.max(...lines.map(width)), `${label}: nejširší řádek proti sloupci ${column.toFixed(2)}`).toBeLessThanOrEqual(column);
      expect(lines.length, `${label}: ${lines.join(' / ')}`).toBeLessThanOrEqual(2);
    }
  });

  it('rozložení má čtyři ikony v řadě na počítači i telefonu a tři na úzkém nebo s větším písmem', () => {
    expect(columns(1280, 16, false, false).count).toBe(4);
    expect(columns(390, 16, true, false).count).toBe(4);
    expect(columns(390, 20, true, false).count).toBe(3);
    expect(columns(320, 16, true, false).count).toBe(3);
  });
});

it('nástup do služby odkazuje na aplikaci Práce s navigací na stanici', () => {
  for (const dict of [cs, en]) {
    for (const key of ['fire.atStation', 'ems.atStation', 'police.atStation'] as const) {
      expect(dict[key]).toContain(dict['jobs.missionTitle']);
      expect(dict[key]).not.toContain(dict['jobs.title']);
    }
  }
});
