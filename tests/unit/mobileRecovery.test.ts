import { expect, it } from 'vitest';
import { endedMobileRun, recoveryChoice, deferRecovery, takeDeferred } from '../../src/core/mobileRecovery';
import { START_KEY } from '../../src/settings/startGuard';
import { takeFailure } from '../../src/settings/startRuns';

function memory() {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); },
    removeItem: (k: string) => { values.delete(k); } };
}
const key = START_KEY + ':test';
const ended = new Set([key]);
const running = JSON.stringify({ level: 'medium', state: 'running' });

it('potřebuje doklad ukončení běžící karty ve stejné kvalitě a nabídne jen jednou', () => {
  const s = memory();
  s.setItem(key, running);
  expect(endedMobileRun(s, null, 'medium')).toBe(false);
  expect(endedMobileRun(s, new Set(), 'medium')).toBe(false);
  expect(endedMobileRun(s, ended, 'high')).toBe(false);
  expect(endedMobileRun(s, ended, 'medium')).toBe(true);
  takeFailure(s, ended);
  expect(endedMobileRun(s, ended, 'medium')).toBe(false);
});

it('při jiné živé kartě, po skrytí nebo neúspěšném startu nic nenabízí', () => {
  const s = memory();
  s.setItem(key, running);
  s.setItem(START_KEY + ':live', running);
  expect(endedMobileRun(s, ended, 'medium')).toBe(false);
  s.removeItem(START_KEY + ':live');
  s.removeItem(key);
  expect(endedMobileRun(s, ended, 'medium')).toBe(false);
  s.setItem(key, JSON.stringify({ level: 'medium', state: 'pending' }));
  expect(endedMobileRun(s, ended, 'medium')).toBe(false);
});

it('po Ponechat znovu až při druhém dalším konci, snížení vždy o jedinou úroveň', () => {
  const s = memory();
  recoveryChoice(s, 'medium')!.keep();
  expect(recoveryChoice(s, 'high')?.lower).toBe('medium');
  expect(recoveryChoice(s, 'medium')).toBeNull();
  expect(recoveryChoice(s, 'medium')?.lower).toBe('low');
  expect(recoveryChoice(s, 'low')).toBeNull();
  expect(recoveryChoice(s, 'ultra')?.lower).toBe('high');
});

it('přímý návrat odloží otázku jen do další nabídky stejné karty a kvality', () => {
  const tab = memory();
  const local = memory();
  expect(endedMobileRun(local, new Set(), 'high', true)).toBe(true);
  expect(endedMobileRun(local, null, 'high', true)).toBe(false);
  local.setItem(key, running);
  expect(endedMobileRun(local, new Set(), 'high', true)).toBe(false);
  deferRecovery('high', tab);
  expect(takeDeferred('high', memory())).toBe(false);
  expect(takeDeferred('high', tab)).toBe(true);
  expect(takeDeferred('high', tab)).toBe(false);
  deferRecovery('medium', tab);
  expect(takeDeferred('high', tab)).toBe(false);
  expect(takeDeferred('medium', tab)).toBe(false);
});
