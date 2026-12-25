import { expect, it } from 'vitest';
import { CZECH_EXCHANGES } from '../../src/city/chatCzech';
import { VISITOR_EXCHANGES } from '../../src/city/chatVisitors';
import { LANG_TAG, textDirection, textLanguage, type TextLanguage } from '../../src/city/chatLanguage';
import { chatTopics, chooseExchange, type ChatTopic, type UsedExchange } from '../../src/city/chatLogic';
import { VISITOR_ORIGINS } from '../../src/data/visitorOrigins';
import { defaultSettings, migrateSettings } from '../../src/settings/Settings';

const LANGUAGES = Object.keys(LANG_TAG) as TextLanguage[];

it('má aspoň 120 různých českých výměn po dvou až čtyřech replikách, každou s anglickým překladem', () => {
  expect(CZECH_EXCHANGES.length).toBeGreaterThanOrEqual(120);
  expect(new Set(CZECH_EXCHANGES.map((e) => e.id)).size).toBe(CZECH_EXCHANGES.length);
  expect(new Set(CZECH_EXCHANGES.map((e) => e.lines.join('|'))).size).toBe(CZECH_EXCHANGES.length);
  for (const e of CZECH_EXCHANGES) {
    expect(e.lines.length, e.id).toBeGreaterThanOrEqual(2);
    expect(e.lines.length, e.id).toBeLessThanOrEqual(4);
    expect(e.en.length, e.id).toBe(e.lines.length);
    expect([...e.lines, ...e.en].every((line) => line.trim() === line && line.length > 0), e.id).toBe(true);
  }
});

it('výměny hostů říkají totéž ve všech jazycích z tabulky původu', () => {
  for (const origin of VISITOR_ORIGINS) expect(LANGUAGES, origin.id).toContain(textLanguage(origin.language));
  expect(new Set(VISITOR_EXCHANGES.map((e) => e.id)).size).toBe(VISITOR_EXCHANGES.length);
  for (const e of VISITOR_EXCHANGES) for (const language of LANGUAGES) {
    expect(e.lines[language]?.length, `${e.id} ${language}`).toBe(e.lines.cs.length);
    expect(e.lines[language].every((line) => line.trim().length > 0), `${e.id} ${language}`).toBe(true);
  }
  // písmo odpovídá jazyku, takže se sloupce překladů nepřehodily
  const script: Partial<Record<TextLanguage, RegExp>> = { uk: /\p{Script=Cyrillic}/u, he: /\p{Script=Hebrew}/u, ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u };
  for (const e of VISITOR_EXCHANGES) for (const language of LANGUAGES) {
    const text = e.lines[language].join(' ');
    expect((script[language] ?? /\p{Script=Latin}/u).test(text), `${e.id} ${language}`).toBe(true);
    if (!script[language]) expect(/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text), `${e.id} ${language}`).toBe(false);
  }
  expect(textDirection('he')).toBe('rtl');
  expect(textDirection('cs')).toBe('ltr');
});

it('každé téma má co říct a za deset minut na jednom místě se nic nezopakuje', () => {
  const topics: ChatTopic[] = ['sights', 'hotel', 'commute', 'neighbourhood', 'park', 'weather', 'winter', 'summer', 'morning', 'evening', 'advent'];
  for (const topic of topics) expect([...CZECH_EXCHANGES, ...VISITOR_EXCHANGES].some((e) => e.topic === topic && e.cast === 'adults'), topic).toBe(true);
  const ids = CZECH_EXCHANGES.map((e) => e.id), heard: string[] = [];
  let memory: readonly UsedExchange[] = [], seed = 5;
  for (let i = 0; i < 40; i++) {
    const pick = chooseExchange(ids, memory, { x: 0, z: 0 }, i * 14, seed);
    seed = pick.seed; memory = pick.value.memory; heard.push(pick.value.id!);
  }
  expect(new Set(heard).size).toBe(40);
});

it('o Vánocích se mluví jen v adventu', () => {
  const at = (month: number, day: number) => chatTopics({ place: { kind: 'street' }, month, day, hour: 12, temp: 8, weather: 'clear' });
  expect(at(12, 23)).toContain('advent');
  expect(at(12, 24)).toContain('advent');
  expect(at(12, 27)).not.toContain('advent');
  expect(at(11, 23)).not.toContain('advent');
});

it('nabízí text jako výchozí, překlad na přání a zachová vypnutí v uloženém nastavení', () => {
  expect(defaultSettings().ambientChat).toBe('text');
  expect(migrateSettings({ ambientChat: 'off' }).ambientChat).toBe('off');
  expect(migrateSettings({ ambientChat: 'translated' }).ambientChat).toBe('translated');
  expect(migrateSettings({ ambientChat: 'nesmysl' as never }).ambientChat).toBe('text');
});
