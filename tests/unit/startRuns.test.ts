import { describe, expect, it } from 'vitest';
import { applyPreset, defaultSettings, graphicsOf, type Settings } from '../../src/settings/Settings';
import { FALL_DAYS, guardedLevel, isTemporary, nextStart, NO_FALLS, settingsToSave, START_KEY, START_PROOF_MS, StartGuard } from '../../src/settings/startGuard';
import { endedRuns, FALLS_KEY, newRunKey, readFalls, runLock, runStore, saveFalls, takeFailure, type RunStorage } from '../../src/settings/startRuns';

function memStorage(): RunStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get length() { return data.size; }, key: (i) => [...data.keys()][i] ?? null, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: (k) => { data.delete(k); } };
}
const DAY = 86_400_000, prove = (g: StartGuard) => { for (let t = 0; t < START_PROOF_MS; t += 20) g.frame(20); };

/** Prohlížeč s více kartami: `open` je jedno načtení stránky, jako v Game. */
function browser(stored: Settings) {
  const s = memStorage(), locks = new Set<string>(), state = { stored, now: 100 * DAY };
  const open = (ended: ReadonlySet<string> | null = new Set([...s.data.keys()].filter((k) => !locks.has(k)))) => {
    const key = newRunKey(), failure = takeFailure(s, ended);
    const { lowering, falls } = nextStart(state.stored, failure, readFalls(s), 'high', state.now);
    saveFalls(s, falls);
    const settings = lowering?.settings ?? state.stored;
    const guard = new StartGuard(runStore(s), key, (on) => { if (on) locks.add(key); else locks.delete(key); });
    guard.begin(guardedLevel(settings), isTemporary(settings, lowering) ? guardedLevel({ ...settings, ...lowering.own }) : null);
    return { guard, lowering, settings, falls, kill: () => locks.delete(key), run() { prove(guard); return this; } };
  };
  return { s, locks, state, open };
}
const ultra = applyPreset(defaultSettings(), 'ultra'), chosen = { ...ultra, qualityChosen: true };

describe('náhlý konec v Ultra', () => {
  it('i po ověření sníží jen příští spuštění o jednu úroveň, uložená volba i výchozí Ultra zůstanou', () => {
    for (const own of [ultra, chosen, { ...chosen, quality: 'custom' as const, treeDensity: 0.3 }]) {
      const b = browser(own);
      b.open().run().kill();
      const second = b.open().run();
      expect(second.lowering).toMatchObject({ from: 'ultra', to: 'high', own: graphicsOf(own) });
      expect(settingsToSave(second.settings, second.lowering)).toEqual(own);
      expect(second.falls.hold).toBeNull();
      second.guard.away(true); second.kill();
      expect(b.open().lowering).toBeNull();
    }
  });
  it('druhý pád do týdne nižší úroveň podrží, dokud člověk Ultru nezapne', () => {
    const b = browser(ultra);
    b.open().run().kill();
    const lower = b.open().run(); lower.guard.away(true); lower.kill();
    b.state.now += 6 * DAY;
    b.open().run().kill();
    for (let i = 0; i < 4; i++) {
      const run = b.open().run();
      expect([run.lowering?.to, run.falls.hold]).toEqual(['high', 'high']);
      expect(settingsToSave(run.settings, run.lowering)).toEqual(ultra);
      run.guard.away(true); run.kill();
      b.state.now += 5 * DAY;
    }
    saveFalls(b.s, NO_FALLS); // ruční volba
    expect(b.s.data.has(FALLS_KEY)).toBe(false);
    const again = b.open().run();
    expect(again.lowering).toBeNull();
    again.kill();
    expect(b.open().falls.hold).toBeNull();
  });
  it('pády dál než týden od sebe se nesčítají', () => {
    const b = browser(ultra);
    b.open().run().kill();
    const lower = b.open(); lower.guard.away(true); lower.kill();
    b.state.now += (FALL_DAYS + 1) * DAY;
    b.open().run().kill();
    expect(b.open().falls).toMatchObject({ hold: null, times: [b.state.now] });
  });
  it('padá-li i náhrada, jde se níž a podržená úroveň se sníží také', () => {
    const b = browser(ultra);
    saveFalls(b.s, { times: [b.state.now - DAY], hold: 'high' });
    b.open().run().kill();
    expect(b.open().falls.hold).toBe('medium');
  });
  it('náhlý konec v lehčí úrovni nic nemění', () => {
    const b = browser(applyPreset(chosen, 'high'));
    b.open().run().kill();
    expect(b.open().lowering).toBeNull();
  });
});

describe('zavření, skrytí a víc karet', () => {
  it('zavření, obnovení a skrytí není pád; po návratu se hlídá dál', () => {
    const b = browser(ultra), run = b.open().run();
    run.guard.away(true);
    expect([b.locks.size, b.s.data.size]).toEqual([0, 0]);
    expect(b.open().lowering).toBeNull();
    run.guard.away(false);
    expect(b.locks.size).toBe(2);
    run.kill();
    expect(b.open().lowering?.to).toBe('high');
  });
  it('druhá otevřená karta značku té první nesmaže ani nepočítá', () => {
    const b = browser(ultra), first = b.open().run(), second = b.open().run();
    expect(second.lowering).toBeNull();
    second.guard.away(true); second.kill();
    first.kill();
    expect(b.open().lowering?.to).toBe('high');
  });
  it('výpadek proudu s více kartami je jeden pád', () => {
    const b = browser(ultra);
    b.open().run(); b.open().run();
    b.locks.clear();
    const after = b.open();
    expect(after.falls).toMatchObject({ hold: null, times: [b.state.now] });
  });
  it('ztráta grafiky se počítá jednou, chyba v kódu po ověření vůbec', () => {
    const b = browser(ultra), lost = b.open().run();
    lost.guard.fail(); lost.guard.stop(); lost.guard.away(true); lost.guard.away(false); lost.kill();
    expect(b.open().falls.times).toHaveLength(1);
    const c = browser(ultra), error = c.open().run();
    error.guard.fail(true); error.guard.stop(); error.guard.away(false); error.kill();
    expect(c.open().lowering).toBeNull();
  });
  it('bez zámků se cizí značky nepočítají, zapsané selhání ano', () => {
    const b = browser(ultra);
    b.open().run().kill();
    expect(b.open(null).lowering).toBeNull();
    b.open(null).guard.fail();
    expect(b.open(null).lowering?.to).toBe('high');
  });
  it('záznam z předchozí verze platí a smaže se', () => {
    const s = memStorage();
    s.setItem(START_KEY, '{"level":"ultra","state":"failed"}');
    expect(takeFailure(s, null)).toEqual({ level: 'ultra', state: 'failed' });
    expect(s.data.size).toBe(0);
  });
});

describe('úložiště a zámky', () => {
  it('nedostupné úložiště a poškozené záznamy start neblokují', () => {
    const no = () => { throw new Error('x'); };
    const bad: RunStorage = { get length(): number { return no(); }, key: no, getItem: no, setItem: no, removeItem: no };
    for (const s of [null, bad]) {
      expect(takeFailure(s, new Set())).toBeNull();
      expect(readFalls(s)).toEqual(NO_FALLS);
      expect(() => { saveFalls(s, { times: [1], hold: null }); const g = new StartGuard(runStore(s)); g.begin('ultra'); prove(g); g.away(true); }).not.toThrow();
    }
    const s = memStorage();
    for (const v of ['{', '5', 'null', '{"times":"x","hold":"max"}']) { s.setItem(FALLS_KEY, v); expect(readFalls(s)).toEqual(NO_FALLS); }
    s.setItem(`${START_KEY}:abc`, '{');
    expect(takeFailure(s, new Set())).toBeNull();
  });
  it('zámek drží jen po dobu značky', async () => {
    const held: string[] = [];
    const locks = { request: async (name: string, run: () => Promise<void>) => { held.push(name); await run(); held.splice(held.indexOf(name), 1); } } as unknown as LockManager;
    const lock = runLock('a', locks);
    lock(true); lock(true);
    expect(held).toEqual(['a']);
    lock(false);
    await new Promise((r) => setTimeout(r));
    expect(held).toEqual([]);
    lock(true);
    expect(held).toEqual(['a']);
    expect(() => runLock('b', undefined)(true)).not.toThrow();
  });
  it('ukončené běhy podle držených i čekajících zámků; když to nejde zjistit, null', async () => {
    const s = memStorage(), mark = '{"level":"ultra","state":"pending"}', key = (x: string) => `${START_KEY}:${x}`;
    for (const x of ['a', 'b', 'c']) s.setItem(key(x), mark);
    s.setItem('jiny', mark);
    expect(await endedRuns(s, { query: async () => ({ held: [{ name: key('a') }], pending: [{ name: key('b') }] }) })).toEqual(new Set([key('c')]));
    expect(await endedRuns(s, { query: async () => { throw new Error('x'); } })).toBeNull();
    expect(await endedRuns(s, {} as LockManager)).toBeNull();
  });
  it('okno spuštěné během dotazu na zámky není pád', async () => {
    const s = memStorage(), key = `${START_KEY}:druhe`;
    const ended = await endedRuns(s, { query: async () => { s.setItem(key, '{"level":"ultra","state":"running"}'); return { held: [], pending: [] }; } });
    expect(takeFailure(s, ended)).toBeNull();
    expect(s.data.has(key)).toBe(true);
  });
});
