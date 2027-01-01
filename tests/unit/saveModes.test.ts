import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modeEntry, modeRegistry, type ModeId } from '../../src/core/gameMode';
import { SAVE_SLOT_KEYS, activeSaveSlot, saveSlot } from '../../src/save/saveSlots';
import type { SaveData, SaveDefaults } from '../../src/save/Save';
// První překlad celého grafu závislostí proběhne při načtení souboru, ne v limitu prvního testu.
import '../../src/save/Save';
import '../../src/save/saveGuard';

const DEF: SaveDefaults = { pos: [-10, 5], heading: 1.5, money: 1500 };
const values = new Map<string, string>();

beforeEach(() => { values.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

function storage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
}

async function modulesFor(search: string) {
  vi.stubGlobal('location', { search });
  vi.resetModules();
  storage();
  const save = await import('../../src/save/Save');
  const guard = await import('../../src/save/saveGuard');
  return { save, guard };
}

const withoutMeta = (save: SaveData): Omit<SaveData, 'v' | 'savedAt'> => {
  const { v: _v, savedAt: _savedAt, ...rest } = save;
  return rest;
};

const payload = (money: number, extra: Record<string, unknown> = {}) => ({
  v: 9, pos: [120, -340], heading: 0.4, money, photos: ['tyn'], time: { day: 2, seconds: 54000 }, ...extra,
});
const raw = (money: number, extra: Record<string, unknown> = {}) => JSON.stringify(payload(money, extra));

describe('sloty uložení podle režimů', () => {
  it('dnešní dva klíče zůstávají sloty Real life a God, každý další režim má vlastní klíč', () => {
    expect(saveSlot('real-life')).toEqual({
      mode: 'real-life', key: 'prague-life-save', god: false, courierKey: 'prague-life-courier',
    });
    expect(saveSlot('god')).toEqual({
      mode: 'god', key: 'prague-life-god-save', god: true, courierKey: null,
    });
    expect(saveSlot('sports').key).toBe('prague-life-sports-save');
    expect(saveSlot('flood').key).toBe('prague-life-flood-save');
    expect(saveSlot('hero').key).toBe('prague-life-hero-save');
    expect(saveSlot('hero').courierKey).toBeNull();
    const all = Object.values(SAVE_SLOT_KEYS);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(modeRegistry.length);
    for (const { id, saveKey } of modeRegistry) expect(SAVE_SLOT_KEYS[id]).toBe(saveKey);
    expect(activeSaveSlot('?mode=sports')).toMatchObject({ mode: 'sports', key: 'prague-life-sports-save' });
    expect(activeSaveSlot('?mode=god')).toMatchObject({ mode: 'god', key: 'prague-life-god-save' });
    expect(activeSaveSlot('?mode=mmo')).toMatchObject({ mode: 'real-life', key: 'prague-life-save' });
  });

  it('hero a flood mají připravené vlastní klíče, ale do napojení mainu zůstávají na slotu Real life', () => {
    expect(saveSlot('hero').key).toBe('prague-life-hero-save');
    expect(saveSlot('flood').key).toBe('prague-life-flood-save');
    for (const search of ['?mode=hero', '?heroTrial=1', '?mode=flood']) {
      expect(activeSaveSlot(search)).toMatchObject({ mode: 'real-life', key: 'prague-life-save' });
    }
  });

  it.each(['?mode=ride', '?rideTrial=1'])('skrytá Jízda (%s) má vlastní slot a uložení Real life nevidí', async search => {
    values.set('prague-life-save', raw(820));
    values.set(SAVE_SLOT_KEYS.ride, raw(700, { mode: 'ride' }));
    const mod = await modulesFor(search);
    expect(mod.guard.checkSlot().raw).toBe(values.get(SAVE_SLOT_KEYS.ride));
    expect(mod.save.loadSave(DEF)?.money).toBe(700);
  });

  it('Pokračovat načte vlastní slot Volné kamery', async () => {
    const camera = raw(700, { mode: 'free-camera' });
    values.set(SAVE_SLOT_KEYS['real-life'], raw(820));
    values.set(SAVE_SLOT_KEYS['free-camera'], camera);
    const mod = await modulesFor('?mode=free-camera');
    expect(mod.guard.checkSlot().raw).toBe(camera);
    expect(mod.guard.checkSlot().problem).toBeUndefined();
    expect(mod.save.loadSave(DEF)?.money).toBe(700);
  });

  it('nabídka rozpozná uloženou Volnou kameru bez data a ponechá slot pro pozdější načtení', async () => {
    const key = SAVE_SLOT_KEYS['free-camera'];
    const initial = raw(700, { mode: 'free-camera', savedAt: 'neplatné datum' });
    values.set(key, initial);
    const { guard, save } = await modulesFor('?mode=real-life');
    expect(save.inspectSave('free-camera')).toMatchObject({ money: 700, savedAt: '' });
    expect(guard.checkSlot().raw).toBeNull();
    expect(values.get(key)).toBe(initial);
    values.set(key, raw(700, { mode: 'sports' }));
    expect(save.inspectSave('free-camera')).toBeNull();
  });

  // Každé modulesFor načte Save s celým grafem závislostí znovu (jako nová karta), proto nejvýš dvě v jednom testu.
  it('první uložení ve Sportech nepřepíše ani nesmaže slot Real life', async () => {
    const real = await modulesFor('?mode=real-life');
    expect(real.save.loadSave(DEF)).toBeNull();
    const realSave = real.save.sanitizeSave(payload(820), DEF)!;
    expect(real.save.writeSave(withoutMeta(realSave))).toBe(true);
    const realRaw = values.get('prague-life-save')!;
    expect(JSON.parse(realRaw).money).toBe(820);
    expect(JSON.parse(realRaw).mode).toBeUndefined();

    const sports = await modulesFor('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    const sportsSave = sports.save.sanitizeSave(payload(4321), DEF)!;
    expect(sports.save.writeSave(withoutMeta(sportsSave))).toBe(true);
    expect(JSON.parse(values.get('prague-life-sports-save')!).money).toBe(4321);
    expect(JSON.parse(values.get('prague-life-sports-save')!).mode).toBe('sports');
    expect(values.get('prague-life-save')).toBe(realRaw);
  });

  it('s oběma sloty načte každý režim svůj a změna v Real life nesáhne na sportovní', async () => {
    const sportsRaw = raw(4321, { mode: 'sports' });
    values.set('prague-life-save', raw(820));
    values.set('prague-life-sports-save', sportsRaw);
    const sports = await modulesFor('?mode=sports');
    expect(sports.save.loadSave(DEF)?.money).toBe(4321);
    const real = await modulesFor('?mode=real-life');
    expect(real.save.loadSave(DEF)?.money).toBe(820);

    const changed = real.save.sanitizeSave(payload(999), DEF)!;
    expect(real.save.writeSave(withoutMeta(changed))).toBe(true);
    expect(values.get('prague-life-sports-save')).toBe(sportsRaw);
    expect(JSON.parse(values.get('prague-life-save')!).money).toBe(999);
  });

  it('God má vlastní slot a jeho uložení nezmění běžný ani sportovní slot', async () => {
    values.set('prague-life-save', raw(820));
    values.set('prague-life-sports-save', raw(4321));
    const god = await modulesFor('?mode=god');
    expect(god.save.loadSave(DEF)).toBeNull();
    const s = god.save.sanitizeSave(payload(777), DEF)!;
    expect(god.save.writeSave(withoutMeta(s))).toBe(true);
    expect(JSON.parse(values.get('prague-life-god-save')!)).toMatchObject({ mode: 'god', money: 777 });
    expect(values.get('prague-life-save')).toBe(raw(820));
    expect(values.get('prague-life-sports-save')).toBe(raw(4321));
    const godAgain = await modulesFor('?mode=god');
    expect(godAgain.save.loadSave(DEF)?.money).toBe(777);
  });

  it('migrace dnešních dvou klíčů: staré uložení bez mode se načte v Real life, god klíč v God', async () => {
    values.set('prague-life-save', raw(33_900));
    values.set('prague-life-god-save', raw(12_345, { mode: 'god' }));
    const real = await modulesFor('');
    expect(real.save.loadSave(DEF)?.money).toBe(33_900);
    expect(real.guard.checkSlot()).toMatchObject({ raw: raw(33_900) });
    const god = await modulesFor('?mode=god');
    expect(god.save.loadSave(DEF)?.money).toBe(12_345);
    expect(god.guard.checkSlot()).toMatchObject({ raw: raw(12_345, { mode: 'god' }) });
  });

  it('starý klíč statistik kurýra patří jen Real life, sporty ani god ho nesmějí smazat', async () => {
    values.set('prague-life-save', raw(820));
    values.set('prague-life-courier', '{"deliveries":3}');
    for (const search of ['?mode=sports', '?mode=god']) {
      const mod = await modulesFor(search);
      expect(mod.save.loadSave(DEF)).toBeNull();
      const s = mod.save.sanitizeSave(payload(500), DEF)!;
      expect(mod.save.writeSave(withoutMeta(s))).toBe(true);
      expect(values.get('prague-life-courier')).toBe('{\"deliveries\":3}');
      expect(mod.guard.checkSlot().courier).toBeNull();
    }
    expect(values.get('prague-life-save')).toBe(raw(820));
  });

  it('uložení označené jiným režimem se v daném slotu odmítne a originál zůstane', async () => {
    const foreign = raw(33_900, { mode: 'sports' });
    values.set('prague-life-save', foreign);
    const real = await modulesFor('');
    expect(real.save.loadSave(DEF)).toBeNull();
    expect(real.guard.checkSlot()).toMatchObject({ raw: foreign, problem: 'damaged' });
    const sports = await modulesFor('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    expect(sports.guard.checkSlot()).toMatchObject({ raw: null });
    expect(values.get('prague-life-save')).toBe(foreign);
  });

  const LAUNCHED: ModeId[] = ['real-life', 'god', 'sports', 'bird-view', 'free-camera'];
  it.each(LAUNCHED)('režim %s zapíše svůj mode do vlastního klíče, ostatní nechá a nová karta ho načte', async (id) => {
    const search = id === 'real-life' ? '' : `?mode=${id}`;
    const key = modeEntry(id).saveKey;
    const others = LAUNCHED.filter((other) => other !== id).map((other, i) => [
      modeEntry(other).saveKey, raw(2000 + i, other === 'real-life' ? {} : { mode: other }),
    ] as const);
    for (const [otherKey, text] of others) values.set(otherKey, text);
    const mod = await modulesFor(search);
    expect(mod.save.loadSave(DEF)).toBeNull();
    const s = mod.save.sanitizeSave(payload(1000), DEF)!;
    expect(mod.save.writeSave(withoutMeta(s))).toBe(true);
    expect(JSON.parse(values.get(key)!).money).toBe(1000);
    expect(JSON.parse(values.get(key)!).mode).toBe(id === 'real-life' ? undefined : id);

    const again = await modulesFor(search);
    expect(again.save.loadSave(DEF)?.money).toBe(1000);
    expect(values.size).toBe(LAUNCHED.length);
    for (const [otherKey, text] of others) expect(values.get(otherKey)).toBe(text);
  });
});
