import { it, expect, vi } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import { GOD_DEFAULTS, densityLimitForQuality, localInstants, readClock } from '../../src/modes/godClock';
import { greenWaveGroup, greenWaveOffset, signalColor } from '../../src/roads/signals';
import { clearSave, sanitizeSave, SAVE_VERSION } from '../../src/save/Save';

it('pražský skok validuje datum i obě změny časového pásma', () => {
  expect(localInstants('2026-03-29T02:15')).toEqual([]);
  expect(localInstants('2026-02-31T12:00')).toEqual([]);
  expect(localInstants('1970-01-01T00:30')).toEqual([]); // záporný okamžik save nepřijímá
  const autumn = localInstants('2026-10-25T02:15');
  expect(autumn).toHaveLength(2);
  expect(autumn[1] - autumn[0]).toBe(3600000);
  expect(readClock({ epoch: 1000, rate: 1, gravity: 'moon', slippery: true })).toMatchObject({
    epoch: 1000, rate: 1, gravity: 'moon', slippery: true,
  });
  expect(readClock({ epoch: 1000, rate: 1, gravity: 'jupiter', slippery: 'yes' })).toEqual({ epoch: 1000, rate: 1, ...GOD_DEFAULTS });
  expect(readClock({ epoch: 1000, rate: 1, live: true, gravity: 'mars' })).toMatchObject({
    epoch: 1000, rate: 1, live: true, gravity: 'mars',
  });
  const t = new GameTime(undefined, () => autumn[0]);
  const strike = vi.fn(); t.onHour.push(strike);
  t.setInstant(localInstants('2026-03-29T01:59')[0]);
  t.stepCalendar(0);
  expect(t.format()).toBe('01:59');
  t.stepCalendar(60);
  expect(t.format()).toBe('03:00');
  t.resumeLive();
  expect(t.live).toBe(true);
  expect(t.abs * 1000).toBe(autumn[0]);
  expect(t.today.m).toBe(10);
  expect(strike).toHaveBeenCalledTimes(1);
});

it('božský zápis, poškození a výmaz nemění žádný klíč běžné hry', async () => {
  vi.stubGlobal('location', { search: '?mode=god' });
  const values = new Map([['prague-life-save','původní'],['prague-life-courier','starý']]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => values.get(k) ?? null, removeItem: (k: string) => values.delete(k),
    setItem: (k: string,v: string) => values.set(k,v),
  });
  try {
    vi.resetModules();
    const { loadSave, writeSave, clearSave } = await import('../../src/save/Save');
    const def = { pos: [0,0] as [number,number], heading: 0,money: 100 };
    const s = sanitizeSave({ v: SAVE_VERSION },def)!;
    s.godClock = { epoch: Date.now(), rate: 0, live: false, trafficDensity: 1.5, pedestrianDensity: 2, greenWave: true, transitEnabled: false };
    expect(writeSave(s)).toBe(true);
    expect(loadSave(def)?.godClock).toEqual(s.godClock);
    values.set('prague-life-god-save','{}');
    expect(loadSave(def)).toBeNull();
    // Jiná karta změnila obsah, telefon ani automatický zápis ho nesmí přepsat.
    expect(clearSave()).toBe(false);
    expect(writeSave(s)).toBe(false);
    expect(values.get('prague-life-god-save')).toBe('{}');
    vi.resetModules();
    const fresh = await import('../../src/save/Save');
    const { deleteSlot, checkSlot } = await import('../../src/save/saveGuard');
    expect(fresh.loadSave(def)).toBeNull();
    expect(checkSlot().problem).toBe('damaged');
    expect(fresh.clearSave()).toBe(false);
    expect(deleteSlot(true)).toBe(true);
    expect([...values]).toEqual([['prague-life-save','původní'],['prague-life-courier','starý']]);
    expect(readClock({epoch:Infinity,rate:1})).toBeUndefined();
    expect(readClock({epoch:NaN,rate:1})).toBeUndefined();
    expect(readClock({epoch:1,rate:1,live:true,weather:'rain'})).toMatchObject({epoch:1,rate:1,live:true,weather:'rain'});
    expect(readClock({epoch:1,rate:1,weather:'hail'})).toBeUndefined();
    expect(readClock({epoch:1,rate:1,live:'yes'})).toBeUndefined();
  } finally { vi.unstubAllGlobals(); vi.resetModules(); }
});

it('božské hustoty mají strop podle kvality a starší uložení dostane bezpečné výchozí volby', () => {
  expect(densityLimitForQuality('low')).toBe(100);
  expect(densityLimitForQuality('medium')).toBe(200);
  expect(densityLimitForQuality('high')).toBe(300);
  expect(densityLimitForQuality('custom')).toBe(300);
  expect(readClock({ epoch: 1_800_000_000_000, rate: 1 })).toEqual({
    epoch: 1_800_000_000_000, rate: 1, trafficDensity: 1, pedestrianDensity: 1, greenWave: false, transitEnabled: true,
  });
  expect(readClock({ epoch: 1_800_000_000_000, rate: 1, trafficDensity: 4, pedestrianDensity: -1, greenWave: 1, transitEnabled: 0 })).toEqual({
    epoch: 1_800_000_000_000, rate: 1, trafficDensity: 1, pedestrianDensity: 1, greenWave: false, transitEnabled: true,
  });
});

it('zelená vlna sladí příjezd na zelenou a nikdy nepovolí konfliktní skupinu současně', () => {
  expect(greenWaveGroup([0.02, Math.PI / 2], 0.1)).toBe(0);
  expect(greenWaveGroup([0.02, Math.PI / 2], Math.PI / 2 + 0.1)).toBe(1);
  expect(greenWaveGroup([null, Math.PI / 2], 0.1)).toBe(1);
  const start = 71, distance = 250, arrival = start + distance / (50 / 3.6);
  for (const group of [0, 1] as const) {
    const offset = greenWaveOffset(start, distance, group);
    expect(signalColor(arrival, offset, group)).toBe('green');
    expect(signalColor(arrival, offset, group === 0 ? 1 : 0)).toBe('red');
  }
});

it('zamítnutý výmaz nesmí označit slot jako úmyslně smazaný', () => {
  vi.stubGlobal('localStorage', { removeItem: () => { throw Error('Úložiště zakázáno'); } });
  try { expect(clearSave()).toBe(false); } finally { vi.unstubAllGlobals(); }
});
