import { describe, expect, it } from 'vitest';
import { activeMode, clearModeHref, energyDrainEnabled, modeAliasHref, modeEntry, modeHref, modeRegistry, modeRules, godSwitchHref, sessionMode, recoveryModeHref, requestedMode, resolveMode, selectedMode, sessionRules, titleEntry, type ModeEntry, type ModeId, type ModeRules } from '../../src/core/gameMode';
import { activeSaveSlot } from '../../src/save/saveSlots';

/** Jediné režimy, ve kterých má dané pravidlo platit; hlídá i nová pravidla proti rozšíření mimo vlastní režim. */
const RULE_MODES: Record<keyof ModeRules, readonly ModeId[]> = {
  documentedActivities: ['real-life', 'god'],
  letnaChallenge: ['sports'],
  energyDrain: ['real-life'],
  terminal: ['sports'],
  urna: ['sports'],
  flood: ['flood'],
  heroTrial: ['hero'],
  detentionCell: ['real-life', 'sports'],
  bungee: ['sports'],
  trafficFines: ['real-life'],
  lido: ['real-life'],
  autoLife: ['real-life'],
  onboarding: ['real-life'],
  realTime: ['real-life', 'god'],
  taxiLicence: ['real-life'],
  godMode: ['god'],
  launchable: ['real-life', 'god', 'sports', 'free-camera', 'bird-view', 'ride'],
};

describe('registr režimů', () => {
  it('jeden seznam má pravidla, položku nabídky, parametr adresy i vlastní slot pro každý režim', () => {
    expect(new Set(modeRegistry.map((m) => m.id)).size).toBe(modeRegistry.length);
    expect(new Set(modeRegistry.map((m) => m.saveKey)).size).toBe(modeRegistry.length);
    for (const entry of modeRegistry) {
      expect(entry.saveKey).toMatch(/^prague-life-[a-z-]*save$/);
      expect(entry.url).toEqual(expect.objectContaining({ param: 'mode', value: entry.id }));
      expect(entry.title.labelKey).toBeTruthy();
      expect(entry.title.detailKey).toBeTruthy();
      expect(modeEntry(entry.id)).toBe(entry);
      expect(modeRules[entry.id]).toBe(entry.rules);
    }
  });

  it('dostupné jsou Real life, God, Sporty, Volná kamera a povodeň; Pérák i ostatní jsou připravované', () => {
    expect(modeRegistry.filter((m) => m.title.state === 'title.available').map((m) => m.id))
      .toEqual(['real-life', 'god', 'sports', 'free-camera', 'bird-view', 'ride', 'flood']);
    expect(modeRegistry.filter((m) => m.title.state !== 'title.available').map((m) => [m.id, m.title.state]))
      .toEqual([['multiplayer', 'title.v2'], ['mmo', 'title.v3'], ['simulation', 'title.soon'], ['hero', 'title.soon'], ['tour', 'title.soon']]);
    expect(modeEntry('hero').title.state).toBe('title.soon');
    expect(modeEntry('flood').title.menu).toBe(false);
  });

  it('zařazuje funkce jako příznaky režimu: Terminál a URNA jen ve Sportech, povodeň a Pérák vlastní', () => {
    expect(modeRules.sports).toMatchObject({ terminal: true, urna: true, letnaChallenge: true, energyDrain: false });
    expect(modeRules['real-life']).toMatchObject({
      documentedActivities: true, energyDrain: true, terminal: false, urna: false, flood: false, heroTrial: false,
      detentionCell: true,
    });
    for (const id of ['god', 'flood', 'hero', 'simulation', 'multiplayer', 'mmo', 'tour'] as const) {
      expect(modeRules[id].terminal).toBe(false);
      expect(modeRules[id].urna).toBe(false);
    }
    expect(modeRules.flood.flood).toBe(true);
    expect(modeRules.hero.heroTrial).toBe(true);
    expect(modeRules.god.detentionCell).toBe(false);
    expect(energyDrainEnabled('real-life')).toBe(true);
    expect(energyDrainEnabled('sports')).toBe(false);
    expect(energyDrainEnabled('real-life', true)).toBe(false);
  });

  it('každé pravidlo platí jen ve svých režimech a všechny režimy mají stejnou sadu pravidel', () => {
    const ids = modeRegistry.map((m) => m.id);
    const ruleKeys = Object.keys(modeRules['real-life']).sort();
    expect(ruleKeys).toEqual(Object.keys(RULE_MODES).sort());
    for (const id of ids) expect(Object.keys(modeRules[id]).sort(), id).toEqual(ruleKeys);
    for (const [key, allowed] of Object.entries(RULE_MODES) as [keyof ModeRules, readonly ModeId[]][]) {
      for (const id of ids) expect(modeRules[id][key], `${key} v režimu ${id}`).toBe(allowed.includes(id));
    }
  });

  it('každé pravidlo rozhoduje jen o své funkci, ne o jiném režimu', () => {
    expect(modeRules.sports.terminal).toBe(true);
    expect(modeRules['real-life'].terminal).toBe(false);
    expect(modeRules.god.terminal).toBe(false);
    expect(modeRules.sports.urna).toBe(true);
    expect(modeRules['real-life'].urna).toBe(false);
    expect(modeRules.god.urna).toBe(false);
    expect(modeRules.sports.bungee).toBe(true);
    expect(modeRules['real-life'].bungee).toBe(false);
    expect(modeRules.sports.letnaChallenge).toBe(true);
    expect(modeRules['real-life'].letnaChallenge).toBe(false);
    expect(modeRules['real-life'].trafficFines).toBe(true);
    expect(modeRules.sports.trafficFines).toBe(false);
    expect(modeRules['real-life'].lido).toBe(true);
    expect(modeRules.sports.lido).toBe(false);
    expect(modeRules['real-life'].autoLife).toBe(true);
    expect(modeRules.god.autoLife).toBe(false);
    expect(modeRules['real-life'].onboarding).toBe(true);
    expect(modeRules.sports.onboarding).toBe(false);
    expect(modeRules['real-life'].realTime).toBe(true);
    expect(modeRules.god.realTime).toBe(true);
    expect(modeRules.sports.realTime).toBe(false);
    expect(modeRules.god.godMode).toBe(true);
    expect(modeRules['real-life'].godMode).toBe(false);
    expect(modeRules['real-life'].launchable).toBe(true);
    expect(modeRules.god.launchable).toBe(true);
    expect(modeRules.sports.launchable).toBe(true);
    for (const id of ['flood', 'hero', 'simulation', 'multiplayer', 'mmo', 'tour'] as const) {
      expect(modeRules[id].launchable, id).toBe(false);
    }
  });

  it('?mode=bird-view spustí režim přímo, s vlastním slotem a kartou v nabídce', () => {
    expect(resolveMode('?mode=bird-view')?.id).toBe('bird-view');
    expect(activeSaveSlot('?mode=bird-view').key).toBe('prague-life-bird-view-save');
    expect(titleEntry('?mode=bird-view', false)).toBe('direct');
    expect(selectedMode('?mode=bird-view')).toBe('bird-view');
  });

  it('adresa vybere dostupný režim i starší alias heroTrial=1, ostatní spadnou na Real life', () => {
    expect(resolveMode('')).toBeNull();
    expect(resolveMode('?mode=real-life')?.id).toBe('real-life');
    expect(resolveMode('?mode=god')?.id).toBe('god');
    expect(resolveMode('?mode=sports')?.id).toBe('sports');
    expect(resolveMode('?mode=flood')?.id).toBe('flood');
    expect(resolveMode('?mode=hero')).toBeNull();
    expect(resolveMode('?heroTrial=1')?.id).toBe('hero');
    expect(resolveMode('?mode=multiplayer')).toBeNull();
    expect(resolveMode('?mode=mmo')).toBeNull();
    expect(resolveMode('?mode=simulation')).toBeNull();
    expect(resolveMode('?mode=tour')).toBeNull();
    expect(activeMode('?mode=sports')).toBe('sports');
    expect(activeMode('?heroTrial=1')).toBe('hero');
    expect(activeMode('?mode=hero')).toBe('real-life');
    expect(activeMode('?mode=mmo')).toBe('real-life');
    // Původní API zůstává kompatibilní pro dva herní režimy.
    expect(requestedMode('?mode=real-life')).toBe('real-life');
    expect(requestedMode('?mode=sports')).toBe('sports');
    expect(requestedMode('?mode=god')).toBeNull();
    expect(requestedMode('?mode=flood')).toBeNull();
  });

  it('adresa se čte i zapisuje z ModeEntry.url, ne natvrdo z id', () => {
    const sports = modeEntry('sports');
    const original = sports.url;
    const mutable = sports as unknown as { url: ModeEntry['url'] };
    mutable.url = { param: 'rezim', value: 'sporty' } as unknown as ModeEntry['url'];
    try {
      expect(resolveMode('?rezim=sporty')?.id).toBe('sports');
      expect(resolveMode('?mode=sports')).toBeNull();
      expect(activeMode('?rezim=sporty')).toBe('sports');
      expect(selectedMode('?rezim=sporty')).toBe('sports');
      expect(sessionMode('?rezim=sporty')).toBe('sports');
      expect(titleEntry('?rezim=sporty', false)).toBe('direct');
      expect(requestedMode('?rezim=sporty')).toBe('sports');
      const url = new URL(modeHref('https://example.test/hra?mode=god&title=1&lang=cs', sports));
      expect(url.searchParams.get('rezim')).toBe('sporty');
      expect(url.searchParams.get('mode')).toBe('god');
      expect(url.searchParams.get('title')).toBeNull();
      expect(url.searchParams.get('lang')).toBe('cs');
    } finally {
      mutable.url = original;
    }
  });

  it('alias prototypu, návrat z něj i obnova uložení zapisují adresu z registru a zachovají ostatní parametry', () => {
    const hero = modeEntry('hero');
    const alias = new URL(modeAliasHref('https://example.test/hra?mode=god&title=1&lang=cs', hero));
    expect(alias.searchParams.get('heroTrial')).toBe('1');
    expect(alias.searchParams.has('mode')).toBe(false);
    expect(alias.searchParams.has('title')).toBe(false);
    expect(alias.searchParams.get('lang')).toBe('cs');

    const back = new URL(clearModeHref('https://example.test/hra?heroTrial=1&quality=low&mode=hero&title=0', hero, true));
    expect(back.searchParams.has('heroTrial')).toBe(false);
    expect(back.searchParams.has('mode')).toBe(false);
    expect(back.searchParams.get('title')).toBe('1');
    expect(back.searchParams.get('quality')).toBe('low');

    const sports = new URL(recoveryModeHref('https://example.test/hra?mode=god&lang=cs&title=0', modeEntry('sports')));
    expect(sports.searchParams.get('mode')).toBe('sports');
    expect(sports.searchParams.get('lang')).toBe('cs');
    expect(sports.searchParams.get('title')).toBe('1');

    const real = new URL(recoveryModeHref('https://example.test/hra?mode=real-life&lang=cs', modeEntry('real-life')));
    expect(real.searchParams.has('mode')).toBe(false);
    expect(real.searchParams.get('title')).toBe('1');
    expect(real.searchParams.get('lang')).toBe('cs');
  });
});

it('povodeň z telefonu dočasně vypíná celu a ukládání bez vlastní karty', () => {
  expect(modeEntry('flood').title.menu).toBe(false);
  for (const base of ['real-life', 'sports', 'god'] as const) {
    const rules = (active: boolean) => sessionRules(base, base === 'god', false, active);
    expect(rules(false).detentionCell).toBe(base !== 'god');
    expect(rules(true)).toMatchObject({ flood: true, detentionCell: false });
    expect(rules(false)).toBe(modeRules[base]);
  }
  expect(sessionRules('real-life', false, true, false).detentionCell).toBe(false);
  expect(sessionRules('real-life', true, false, false).detentionCell).toBe(false);
});

it('odložená nabídka drží režim relace i u skryté Ptačí perspektivy', () => {
  expect(sessionMode('?mode=bird-view')).toBe('bird-view');
  expect(sessionMode('?mode=free-camera')).toBe('free-camera');
  expect(sessionMode('?mode=mmo')).toBe('real-life');
});

it('Jízda má v nabídce vlastní relaci a přechod do jiného režimu zahodí zkušební parametr', () => {
  expect(sessionMode('?rideTrial=1&title=1')).toBe('ride');
  expect(sessionMode('?mode=ride')).toBe('ride');
  expect(sessionMode('?mode=bird-view')).toBe('bird-view');
  expect(titleEntry('?mode=ride', false)).toBe('direct');
  // nabídka se ukáže a její titulek souhlasí se spuštěným režimem
  for (const search of ['?mode=ride&title=1', '?rideTrial=1&title=1']) {
    expect(titleEntry(search, false)).toBe('title');
    expect(sessionMode(search)).toBe(resolveMode(search)?.id);
  }
  expect(selectedMode('?mode=ride')).toBe('ride');
  expect(modeHref('https://x.test/?rideTrial=1&title=1', modeEntry('real-life'))).toBe('https://x.test/?mode=real-life');
  expect(modeHref('https://x.test/?rideTrial=1', modeEntry('ride'))).toBe('https://x.test/?rideTrial=1&mode=ride');
});

it('ze zkušební adresy Jízdy přes Božský režim do Real life Jízda nezůstane', () => {
  const god = godSwitchHref('https://x.test/?rideTrial=1&title=1', true);
  const real = godSwitchHref(god, false);
  expect(resolveMode(new URL(god).search)?.id).toBe('god');
  expect(sessionMode(new URL(real).search)).toBe('real-life');
  expect(real).toBe('https://x.test/?title=1');
});

it('karta Real life z adresy Jízdy Jízdu neotevře', () => {
  for (const from of ['https://x.test/?mode=ride&title=1', 'https://x.test/?rideTrial=1&title=1']) {
    const href = modeHref(from, modeEntry('real-life'));
    expect(sessionMode(new URL(href).search)).toBe('real-life');
    expect(resolveMode(new URL(href).search)?.id).toBe('real-life');
  }
});
