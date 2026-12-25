import { describe, expect, it } from 'vitest';
import { NoticeLog, phoneGroup, PhoneUsage } from './phoneHome';

const store = (raw: string | null = null) => { let v = raw; return { getItem: () => v, setItem: (_: string, x: string) => { v = x; }, get value() { return v; } }; };
const apps = ['trip', 'map', 'tickets', 'photos', 'taxi', 'airport', 'jobs'];
describe('telefon', () => {
  it('začíná výchozí lištou a přizpůsobí se od třetího otevření', () => {
    const s = store(), u = new PhoneUsage(s);
    expect(u.dock(apps)).toEqual(['map', 'tickets', 'photos', 'taxi']);
    u.opened('jobs'); u.opened('jobs');
    expect(u.dock(apps)).not.toContain('jobs');
    u.opened('jobs');
    expect(u.dock(apps)).toEqual(['jobs', 'map', 'tickets', 'photos']);
    expect(new PhoneUsage(s).dock(apps)[0]).toBe('jobs');
  });
  it('připnuté a nedostupné aplikace do lišty nedá', () => {
    const u = new PhoneUsage(store('{"trip":30,"terminal":30}'));
    expect(u.dock(apps, new Set(['trip']))).toEqual(['map', 'tickets', 'photos', 'taxi']);
  });
  it('snese poškozený záznam i úložiště s chybou', () => {
    expect(new PhoneUsage(store('{"map":"x"')).dock(apps)).toHaveLength(4);
    const bad = { getItem: () => { throw new Error('zakázáno'); }, setItem: () => { throw new Error('plno'); } };
    const u = new PhoneUsage(bad);
    expect(() => u.opened('map')).not.toThrow();
  });
  it('neznámá aplikace je volný čas', () => { expect(phoneGroup('novinka')).toBe('free'); expect(phoneGroup('map')).toBe('travel'); });
  it('oznámení: nejnovější první, opakované jen jednou, omezená délka', () => {
    const log = new NoticeLog(2);
    log.add('a', 'info', '10:00'); log.add('b', 'good', '10:01'); log.add('b', 'good', '10:02'); log.add('c', 'bad', '10:03');
    expect(log.list.map(n => `${n.time} ${n.text}`)).toEqual(['10:03 c', '10:02 b']);
    expect(log.unseen).toBe(2);
    log.markSeen();
    expect(log.unseen).toBe(0);
  });
});
