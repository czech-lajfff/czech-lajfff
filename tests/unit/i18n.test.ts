import { describe, it, expect, afterEach } from 'vitest';
import { AREAS, cs, en } from '../../src/i18n/dict';
import {
  interpolate, pickPlural, translate, formatMoney, formatNumber, formatPercent, formatDistance, detectLanguage, parseLangParam,
  type Entry, type Dict,
} from '../../src/i18n/core';
import { t, tIn, setLanguage, getLanguage, loc, fmtMoney, onLanguageChange, setTouchUi } from '../../src/i18n';
import { formatKc } from '../../src/core/util';
import { phrase, spokenDistance, formatDistance as navDistance, type Maneuver } from '../../src/roads/navLogic';
import { SPECIES } from '../../src/attractions/animals';
import { VENUES, zooFeedings, venueStatus } from '../../src/attractions/calendar';
import { loadSettings, SETTINGS_KEY, type KeyValueStore } from '../../src/settings/Settings';
import properNames from '../fixtures/i18n-proper-names.json';

const NBSP = ' ';
const norm = (s: string) => s.replace(/[  ]/g, ' ');
const texts = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((x): x is string => typeof x === 'string'));
const params = (e: Entry): string[] => [...new Set(texts(e).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
const CZ = /[ěščřžýáíéúůňťďĚŠČŘŽÝÁÍÉÚŮŇŤĎ]/;

afterEach(() => setLanguage('cs'));

describe('i18n: úplnost slovníků', () => {
  it('každá oblast má v cs i en stejné klíče', () => {
    for (const [name, area] of Object.entries(AREAS)) {
      const a = Object.keys(area.cs).sort(), b = Object.keys(area.en).sort();
      expect(b, `oblast ${name}`).toEqual(a);
    }
  });
  it('klíče se mezi oblastmi neopakují', () => {
    const seen = new Map<string, string>();
    for (const [name, area] of Object.entries(AREAS)) for (const k of Object.keys(area.cs)) {
      expect(seen.get(k), `klíč ${k} je v ${seen.get(k)} i ${name}`).toBeUndefined();
      seen.set(k, name);
    }
    expect(Object.keys(cs).length).toBe(seen.size);
  });
  it('žádný prázdný text, plurály mají tvar other v obou jazycích', () => {
    for (const d of [cs, en] as Dict[]) for (const [k, e] of Object.entries(d)) {
      for (const s of texts(e)) expect(s.trim().length, k).toBeGreaterThan(0);
      if (typeof e !== 'string') expect(e.other, k).toBeTruthy();
    }
    for (const k of Object.keys(cs) as (keyof typeof cs)[]) expect(typeof en[k], k).toBe(typeof cs[k]);
  });
  it('zástupné symboly {param} sedí mezi cs a en', () => {
    for (const k of Object.keys(cs) as (keyof typeof cs)[]) expect(params(en[k]), k).toEqual(params(cs[k]));
  });
  it('HTML značky sedí mezi cs a en', () => {
    const tagCounts = (e: Entry) => {
      const counts = new Map<string, number>();
      for (const s of texts(e)) for (const m of s.matchAll(/<[^>]+>/g)) {
        const name = /^<\/?([a-zA-Z]+)/.exec(m[0])?.[1].toLowerCase();
        if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      return [...counts.entries()].sort();
    };
    for (const k of Object.keys(cs) as (keyof typeof cs)[]) expect(tagCounts(en[k]), k).toEqual(tagCounts(cs[k]));
  });
  it('anglické texty nemají českou diakritiku mimo vlastní jména', () => {
    const allowed = new Set(properNames.words);
    for (const [k, e] of Object.entries(en)) for (const s of texts(e)) for (const w of s.match(/[\p{L}’]+/gu) ?? []) {
      if (CZ.test(w)) expect(allowed.has(w), `${k}: „${w}“`).toBe(true);
    }
  });
  it('jednotné herní termíny v angličtině', () => {
    const banned = ['photo passport', 'a day in prague', 'sidewalk'];
    for (const [k, e] of Object.entries(en)) for (const s of texts(e)) for (const term of banned) {
      expect(s.toLowerCase(), `${k}: ${term}`).not.toContain(term);
    }
    expect(en['trip.title']).toBe('Prague Trip');
    expect(en['trip.log']).toBe('Prague Trip');
  });
  it('katalogová data mají anglický text', () => {
    for (const s of Object.values(SPECIES)) expect(s.nameEn.length).toBeGreaterThan(0);
    for (const v of Object.values(VENUES)) expect(v.ticketEn.length).toBeGreaterThan(0);
    for (const day of [{ y: 2026, m: 12, d: 5 }, { y: 2027, m: 6, d: 12 }]) for (const f of zooFeedings(day)) {
      expect(f.labelEn).toBeTruthy();
      expect(f.whereEn).toBeTruthy();
      expect(CZ.test(f.labelEn + f.whereEn)).toBe(false);
    }
  });
});

describe('i18n: interpolace a plurály', () => {
  it('interpolace dosadí parametry, neznámé nechá viditelné', () => {
    expect(interpolate('Ahoj {name}, máš {n} Kč', { name: 'Petře', n: 5 })).toBe('Ahoj Petře, máš 5 Kč');
    expect(interpolate('{a}{a}', { a: 'x' })).toBe('xx');
    expect(interpolate('chybí {x}', {})).toBe('chybí {x}');
    expect(interpolate('bez parametrů')).toBe('bez parametrů');
  });
  it('české plurály: 1 / 2–4 / 5+ / desetinná čísla', () => {
    const f = { one: '{count} zastávka', few: '{count} zastávky', many: '{count} zastávky', other: '{count} zastávek' };
    const tr = (n: number) => translate({ k: f }, 'k', { count: n }, 'cs');
    expect(tr(1)).toBe('1 zastávka');
    expect(tr(3)).toBe('3 zastávky');
    expect(tr(5)).toBe('5 zastávek');
    expect(tr(0)).toBe('0 zastávek');
    expect(tr(22)).toBe('22 zastávek');
    expect(tr(1.5)).toBe('1.5 zastávky');
    expect(pickPlural({ one: 'a', other: 'b' }, 3, 'cs')).toBe('b');
  });
  it('anglické plurály: one / other', () => {
    expect(tIn('en', 'tram.lineOption', { line: '22', headsign: 'Bílá Hora', count: 1 })).toBe('Line 22 → Bílá Hora (1 stop)');
    expect(tIn('en', 'tram.lineOption', { line: '22', headsign: 'Bílá Hora', count: 12 })).toBe('Line 22 → Bílá Hora (12 stops)');
    expect(tIn('cs', 'tram.lineOption', { line: '22', headsign: 'Bílá Hora', count: 3 })).toBe('Linka 22 → Bílá Hora (3 zastávky)');
    expect(tIn('cs', 'tram.lineOption', { line: '22', headsign: 'Bílá Hora', count: 12 })).toBe('Linka 22 → Bílá Hora (12 zastávek)');
  });
  it('zpráva o hašení oznamuje trvalé poškození v obou jazycích', () => {
    expect(tIn('cs', 'fire.done')).toBe('Požár je uhašen. Ohořelé auto zůstává na místě.');
    expect(tIn('en', 'fire.done')).toBe('Fire out. The scorched car remains at the scene.');
  });
  it('chybějící klíč vrátí klíč', () => {
    expect(translate({}, 'nic', undefined, 'en')).toBe('nic');
  });
});

describe('i18n: formáty', () => {
  it('měna: cs „1 200 Kč“, en „CZK 1,200“', () => {
    expect(norm(formatMoney(1200, 'cs'))).toBe('1 200 Kč');
    expect(formatMoney(1200, 'en')).toBe(`CZK${NBSP}1,200`);
    expect(formatMoney(-30.4, 'en')).toBe(`−CZK${NBSP}30`);
    expect(norm(formatMoney(1234567, 'cs'))).toBe('1 234 567 Kč');
    expect(formatMoney(-32, 'cs')).toBe(`−32${NBSP}Kč`);
    expect(norm(formatKc(1200))).toBe('1 200 Kč');
    setLanguage('en');
    expect(fmtMoney(99)).toBe(`CZK${NBSP}99`);
  });
  it('čísla, procenta a vzdálenosti podle jazyka', () => {
    expect(formatNumber(1.25, 'cs', 2)).toBe('1,25');
    expect(formatNumber(1.25, 'en', 2)).toBe('1.25');
    expect(norm(formatPercent(0.5, 'cs'))).toBe('50 %');
    expect(formatPercent(0.5, 'en')).toBe('50%');
    expect(norm(formatDistance(2340, 'cs'))).toBe('2,3 km');
    expect(norm(formatDistance(2340, 'en'))).toBe('2.3 km');
    expect(norm(formatDistance(347, 'en'))).toBe('347 m');
    expect(formatDistance(40, 'cs')).toBe(`40${NBSP}m`);
    expect(formatDistance(40, 'en')).toBe(`40${NBSP}m`);
    expect(formatDistance(2300, 'cs')).toBe(`2,3${NBSP}km`);
    expect(formatMoney(1200, 'cs')).toBe(`1${NBSP}200${NBSP}Kč`);
    expect(formatPercent(0.5, 'cs')).toBe(`50${NBSP}%`);
  });
  it('navigace mluví jazykem rozhraní', () => {
    const m: Maneuver = { type: 'right', s: 100, x: 0, z: 0, street: 'Národní' };
    expect(phrase(m, 200, 'cs')).toBe('Za 200 metrů odbočte vpravo do ulice Národní.');
    expect(phrase(m, 200, 'en')).toBe('In 200 metres, turn right onto Národní.');
    expect(phrase(m, null, 'en')).toBe('Turn right onto Národní.');
    expect(phrase({ ...m, type: 'arrive' }, null, 'en')).toBe('You have arrived.');
    expect(spokenDistance(1600, 'en')).toBe('1.5 kilometres');
    expect(spokenDistance(1000, 'en')).toBe('1 kilometre');
    expect(spokenDistance(1600, 'cs')).toBe('1,5 kilometru');
    expect(navDistance(2340, 'en')).toBe(`2.3${NBSP}km`);
    expect(navDistance(40, 'cs')).toBe(`40${NBSP}m`);
    expect(navDistance(40, 'en')).toBe(`40${NBSP}m`);
    expect(navDistance(995, 'cs')).toBe(`1000${NBSP}m`);
    expect(navDistance(995, 'en')).toBe(`1000${NBSP}m`);
    expect(navDistance(1000, 'cs')).toBe(`1,0${NBSP}km`);
  });
});

describe('i18n: jazyk a přepínání', () => {
  it('detekce podle prohlížeče: cs/sk → cs, jinak en', () => {
    expect(detectLanguage(['cs-CZ', 'en'])).toBe('cs');
    expect(detectLanguage(['sk'])).toBe('cs');
    expect(detectLanguage(['en-GB'])).toBe('en');
    expect(detectLanguage(['de-DE', 'cs'])).toBe('en');
    expect(detectLanguage([])).toBe('cs');
    expect(parseLangParam('?lang=en')).toBe('en');
    expect(parseLangParam('?lang=de')).toBeNull();
  });
  it('první spuštění bere jazyk prohlížeče, uložené nastavení má přednost', () => {
    const mem = (init: Record<string, string> = {}): KeyValueStore => ({ getItem: (k) => init[k] ?? null, setItem: (k, v) => { init[k] = v; } });
    expect(loadSettings(mem(), 'high', null, 'en').language).toBe('en');
    expect(loadSettings(mem({ [SETTINGS_KEY]: JSON.stringify({ v: 1, language: 'cs' }) }), 'high', null, 'en').language).toBe('cs');
  });
  it('setLanguage přepne t(), loc() a zavolá posluchače', () => {
    const seen: string[] = [];
    onLanguageChange.push((l) => seen.push(l));
    expect(getLanguage()).toBe('cs');
    expect(t('ui.saved')).toBe('Postup uložen.');
    setLanguage('en');
    expect(t('ui.saved')).toBe('Progress saved.');
    expect(loc('Žirafy', 'Giraffes')).toBe('Giraffes');
    expect(venueStatus('lapidarium', { y: 2026, m: 12, d: 1 }, 10).text).toContain('until further notice');
    setLanguage('cs');
    expect(loc('Žirafy', 'Giraffes')).toBe('Žirafy');
    expect(seen).toEqual(['en', 'cs']);
    onLanguageChange.pop();
  });
  it.each(['cs', 'en'] as const)('lanovka na dotyku radí podle tlačítek (%s)', (lang) => {
    setLanguage(lang);
    const keys = { station: 'Újezd', passengers: 42, KeyW: 'TEST_W', KeyF: 'TEST_F' };
    expect(t('funicularDuty.started', keys)).toContain('TEST_W');
    setTouchUi(true);
    try {
      const start = t('funicularDuty.started', keys);
      expect(start).toContain(t('touch.gas'));
      expect(start).toContain('👁');
      expect(start).toContain('42');
      expect(t('funicularDuty.departPrompt', keys)).toContain(t('touch.gas'));
      expect(t('funicularDuty.serviceEnded', keys)).not.toContain('TEST_F');
    } finally { setTouchUi(false); }
  });

  it('dotykové varianty: ke každé existuje základní klíč, na dotyku je t() vybere a neodkazují na klávesy', () => {
    for (const k of Object.keys(cs).filter((k) => k.endsWith('.touch'))) {
      expect(cs, k).toHaveProperty(k.slice(0, -'.touch'.length));
      for (const s of [...texts((cs as Dict)[k]), ...texts((en as Dict)[k])]) expect(s, k).not.toMatch(/\bEsc\b|Shift|Mezerník|Space|<kbd>|\(C\)|myš|mouse|\bTab\b/);
    }
    expect(t('studio.title')).toBe('Fotorežim (O)');
    expect(t('photo.cameraOn')).toContain('Esc');
    setTouchUi(true);
    try {
      expect(t('studio.title')).toBe('Fotorežim');
      expect(t('photo.cameraOn')).toContain('📷');
      expect(t('trip.step.orloj')).toContain('📷');
      expect(t('ui.saved')).toBe('Postup uložen.');
      setLanguage('en');
      expect(t('studio.title')).toBe('Photo mode');
      expect(t('photo.cameraOn')).toBe('Camera: aim at a landmark or animal and tap 📷. ✕ = close.');
    } finally { setTouchUi(false); }
  });
});
