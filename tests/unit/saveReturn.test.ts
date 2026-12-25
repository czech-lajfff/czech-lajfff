import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSave, sanitizeSave, SAVE_VERSION, writeSave, type SaveDefaults } from '../../src/save/Save';
import { advanceAlcohol, drinkAlcohol, readAlcohol } from '../../src/player/alcohol';
import { caffeineAlertness, drinkCaffeine, readCaffeine } from '../../src/player/caffeine';
import { resumeEnergy } from '../../src/player/energy';
import { sanitizeTrip } from '../../src/activities/tripLogic';
import { Economy } from '../../src/activities/Economy';
import { GameTime, resumeUntil } from '../../src/core/GameTime';

const KEY = 'prague-life-save';
const DEF: SaveDefaults = { pos: [-10, 5], heading: 1.5, money: 1500 };
const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

const base = () => ({
  v: SAVE_VERSION, pos: [120, -340] as [number, number], heading: 0.4, money: 820,
  photos: ['tyn', 'orloj'], time: { day: 20_000, seconds: 15 * 3600 },
});

describe('#581 návrat k postavě a ochrana dat', () => {
  it('opakované loadSave nevyvolá herní udělení odměny a zachová jízdenku i časové účinky', () => {
    const t0 = 1_800_000_000_000;
    const fixedNow = 1_800_000_000;
    const ticketUntil = fixedNow + 90 * 60;
    const energy = { level: 62, at: t0 - 3600000, rest: 'awake' as const };
    const alcohol = drinkAlcohol(readAlcohol(), 'item.beer', 'man', t0);
    const coffee = drinkCaffeine(readCaffeine(), Math.floor(t0 / 1000), 'item.espresso');
    const trip = sanitizeTrip({ done: ['ticket', 'orloj'] });
    const tickets = [{ kind: '90' as const, until: ticketUntil }];
    const save = sanitizeSave({ ...base(), energy, alcohol, caffeine: coffee, trip, tickets }, DEF)!;
    expect(save).toMatchObject({ energy, alcohol, caffeine: coffee, trip, tickets });
    const { v: _v, savedAt: _savedAt, ...writable } = save;
    expect(writeSave(writable)).toBe(true);

    const loaded = loadSave(DEF)!;
    expect(loaded).toMatchObject({
      v: SAVE_VERSION, pos: base().pos, heading: 0.4, money: 820, photos: base().photos,
      energy, alcohol, caffeine: coffee, trip, tickets,
    });
    expect(loaded.savedAt).not.toBe('');

    // Dvojí načtení stejného slotu nesmí změnit peníze, jízdenku, fotopas ani stav výletu.
    const again = loadSave(DEF)!;
    expect(again).toEqual(loaded);
    expect(again.money).toBe(820);
    expect(again.trip).toEqual(trip);
    expect(again.tickets).toEqual(tickets);
    // Platnost a konec platnosti jízdenky vůči pevnému hernímu času při obou načteních.
    const checkTime = new GameTime();
    for (const s of [loaded, again]) {
      expect(s.tickets).toEqual([{ kind: '90', until: ticketUntil }]);
      const economyAt = (sec: number) => {
        checkTime.setInstant(sec * 1000);
        const economy = new Economy({ notify: () => {} }, checkTime);
        economy.tickets = s.tickets.map(tk => ({ ...tk, until: resumeUntil(tk.until, s.time, checkTime.abs) }));
        return economy;
      };
      expect(economyAt(fixedNow).hasValidTicket()).toBe(true);
      expect(economyAt(ticketUntil - 1).hasValidTicket()).toBe(true);
      expect(economyAt(ticketUntil).hasValidTicket()).toBe(false);
      expect(economyAt(ticketUntil + 1).hasValidTicket()).toBe(false);
    }

    // Časové účinky nápojů a odpočinek po načtení odpovídají témuž stavu před uložením.
    const laterMs = t0 + 30 * 60 * 1000;
    const laterSec = Math.floor(laterMs / 1000);
    expect(caffeineAlertness(loaded.caffeine!, laterSec)).toBeCloseTo(caffeineAlertness(coffee, laterSec), 12);
    expect(caffeineAlertness(loaded.caffeine!, laterSec)).toBeGreaterThan(0);
    expect(advanceAlcohol(loaded.alcohol!, laterMs).level).toBeCloseTo(advanceAlcohol(alcohol, laterMs).level, 12);
    expect(advanceAlcohol(loaded.alcohol!, laterMs).level).toBeGreaterThan(0);
    expect(resumeEnergy(loaded.energy, laterMs)).toEqual(resumeEnergy(energy, laterMs));
  });

  it('starší pozice bez nových polí (výška, nápoje, energie, výlet) zůstane použitelná a jde znovu uložit', () => {
    const old = {
      v: 4, pos: [120, -340], heading: 0.4, money: 33_900,
      photos: ['tyn'], time: { day: 20_000, seconds: 54_000 },
    };
    values.set(KEY, JSON.stringify(old));
    const loaded = loadSave(DEF)!;
    expect(loaded).toMatchObject({
      v: SAVE_VERSION, pos: old.pos, heading: old.heading, money: old.money, photos: old.photos,
    });
    expect(loaded.height).toBeUndefined();
    expect(loaded.alcohol).toBeUndefined();
    expect(loaded.caffeine).toBeUndefined();
    expect(loaded.trip).toBeUndefined();
    expect(loaded.energy).toEqual({ level: 100, at: 0, rest: 'awake' });
    expect(sanitizeTrip(loaded.trip)).toEqual({ done: [] });

    const { v: _v, savedAt: _savedAt, ...writable } = loaded;
    expect(writeSave(writable)).toBe(true);
    const reloaded = loadSave(DEF)!;
    expect(reloaded).toMatchObject({
      v: SAVE_VERSION, pos: old.pos, heading: old.heading, money: old.money, photos: old.photos,
    });
    expect(reloaded.energy).toEqual(loaded.energy);
    expect(reloaded.alcohol).toBeUndefined();
    expect(reloaded.caffeine).toBeUndefined();
    expect(reloaded.trip).toBeUndefined();
  });

  it('prázdná stará karta nepřepíše uložení, které mezitím pořídila jiná karta', () => {
    expect(loadSave(DEF)).toBeNull(); // pamatuje si prázdný slot
    const peer = JSON.stringify({ ...base(), money: 33_900 });
    values.set(KEY, peer);
    const save = sanitizeSave(base(), DEF)!;
    const { v: _v, savedAt: _savedAt, ...writable } = save;
    expect(writeSave(writable)).toBe(false);
    expect(values.get(KEY)).toBe(peer);
  });
});
