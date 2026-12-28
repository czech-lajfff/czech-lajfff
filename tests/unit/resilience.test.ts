import { describe, expect, it } from 'vitest';
import { RETRY_MAX_MS, RestartLimit, TileRetry, retryDelay } from '../../src/world/tileRetry';
import { crashKind, FrameGuard, MAX_FAILED_FRAMES } from '../../src/core/frameGuard';

describe('opakování dlaždic', () => {
  it('prodleva roste na nejvýš minutu', () => {
    expect([1, 2, 3].map(retryDelay)).toEqual([2000, 4000, 8000]);
    expect(retryDelay(20)).toBe(RETRY_MAX_MS);
  });
  it('po zástupné dlaždici opakuje i bez události online a prodlevu zastropuje', () => {
    const r = new TileRetry();
    const attempts: number[] = [];
    for (let t = 0; t < 600_000; t += 16) if (!r.waiting('0,0', t)) { attempts.push(t); r.fail('0,0', t); }
    expect(attempts.slice(0, 5)).toEqual([0, 2000, 6000, 14_000, 30_000]);
    expect(attempts.length).toBeGreaterThan(6);
    expect(Math.max(...attempts.slice(1).map((t, i) => t - attempts[i]))).toBe(RETRY_MAX_MS);
    expect(r.waiting('0,0', 600_000)).toBe(true);
    r.retryNow();
    expect(r.waiting('0,0', 600_000)).toBe(false);
  });
  it('hláška až po druhém neúspěchu, po načtení nebo odchodu jinam zmizí', () => {
    const r = new TileRetry();
    r.fail('0,0', 0);
    expect([r.size, r.failing]).toEqual([1, 0]);
    r.fail('0,0', 3000); r.fail('5,5', 0); r.fail('5,5', 3000);
    expect(r.failing).toBe(2);
    r.ok('0,0');
    r.keep((k) => k !== '5,5');
    expect(r.size).toBe(0);
  });
  it('po návratu sítě se zkusí hned', () => {
    const r = new TileRetry();
    r.fail('0,0', 1000);
    expect(r.waiting('0,0', 1500)).toBe(true);
    r.retryNow();
    expect(r.waiting('0,0', 1500)).toBe(false);
  });
});

describe('obnova workeru', () => {
  it('omezí i opakované tiché pády, pozdější nezávislý výpadek smí opravit', () => {
    const limit = new RestartLimit();
    expect([0, 35_000, 70_000, 300_000, 301_000].map((t) => limit.allow(t))).toEqual([true, true, false, true, false]);
  });
});

describe('chyba ve snímku', () => {
  it('ojedinělou přeskočí a zapíše jednou, opakovanou ohlásí jako pád', () => {
    const g = new FrameGuard(), log: unknown[] = [];
    const bad = () => { throw new Error('x'); };
    expect(g.run(bad, (e) => log.push(e))).toBe('skipped');
    expect(g.run(() => {}, (e) => log.push(e))).toBe('ok');
    for (let i = 1; i < MAX_FAILED_FRAMES; i++) expect(g.run(bad, (e) => log.push(e))).toBe('skipped');
    expect(g.run(bad, (e) => log.push(e))).toBe('crash');
    expect(log.length).toBe(2);
  });

  it('po úspěšném snímku se počítadlo vynuluje a každý nový běh chyb zapíše jen první chybu', () => {
    const g = new FrameGuard(), log: unknown[] = [];
    const first = new Error('první'), second = new Error('druhá');
    const fail = (error: Error) => () => { throw error; };
    for (let i = 0; i < MAX_FAILED_FRAMES - 1; i++) expect(g.run(fail(first), (e) => log.push(e))).toBe('skipped');
    expect(log).toEqual([first]);
    expect(g.run(() => {}, (e) => log.push(e))).toBe('ok');
    for (let i = 0; i < MAX_FAILED_FRAMES - 1; i++) expect(g.run(fail(second), (e) => log.push(e))).toBe('skipped');
    expect(log).toEqual([first, second]);
    expect(g.run(fail(second), (e) => log.push(e))).toBe('crash');
    expect(log).toEqual([first, second]);
  });

  it('střídání chyby a úspěchu se nikdy nepočítá jako pád, ale každá chyba po úspěchu se zaloguje', () => {
    const g = new FrameGuard(), log: unknown[] = [];
    const error = new Error('střídavě');
    for (let i = 0; i < 2 * MAX_FAILED_FRAMES; i++) {
      expect(g.run(() => { throw error; }, (e) => log.push(e))).toBe('skipped');
      expect(g.run(() => {}, (e) => log.push(e))).toBe('ok');
    }
    expect(log).toHaveLength(2 * MAX_FAILED_FRAMES);
    expect(log.every((e) => e === error)).toBe(true);
  });

  it('přesně MAX_FAILED_FRAMES chyb v řadě je pád; další spuštění zůstane pádem a už nezapisuje', () => {
    const g = new FrameGuard(), log: unknown[] = [];
    for (let i = 1; i < MAX_FAILED_FRAMES; i++) {
      expect(g.run(() => { throw i; }, (e) => log.push(e))).toBe('skipped');
    }
    expect(g.run(() => { throw 'poslední'; }, (e) => log.push(e))).toBe('crash');
    expect(log).toEqual([1]);
    expect(g.run(() => { throw 'po pádu'; }, (e) => log.push(e))).toBe('crash');
    expect(log).toEqual([1]);
  });

  it('snímek vyhazující hodnoty mimo Error (řetězec, null, undefined) se přeskočí a log dostane hodnotu', () => {
    const g = new FrameGuard(), log: unknown[] = [];
    expect(g.run(() => { throw 'text'; }, (e) => log.push(e))).toBe('skipped');
    expect(g.run(() => { throw null; }, (e) => log.push(e))).toBe('skipped');
    expect(log).toEqual(['text']);
    expect(g.run(() => {}, (e) => log.push(e))).toBe('ok');
    expect(g.run(() => { throw undefined; }, (e) => log.push(e))).toBe('skipped');
    expect(log).toEqual(['text', undefined]);
  });

  it('po ztrátě kontextu je pád ztráta grafiky, i když událost ještě nedorazila (#1712)', () => {
    expect(crashKind(true)).toBe('gpu');
    expect(crashKind(false)).toBe('error');
  });
});
