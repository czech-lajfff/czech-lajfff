import { expect, it } from 'vitest';
import { Economy } from '../activities/Economy';
import { sanitizeSave, SAVE_VERSION } from './Save';

const load = (wallet?: unknown) => sanitizeSave({ v: SAVE_VERSION, pos: [0, 0], money: -11350, wallet },
  { pos: [0, 0], heading: 0, money: 1500 })!;

it('vrátí spoluúčast i půjčovné v pořadí peněženky bez druhého stržení', () => {
  const e = new Economy({ notify() {} }, { format: () => '12:30' } as never);
  e.money = 1700;
  e.spend(150, 'Auto');
  e.spend(12900, 'Spoluúčast', true, 'rental.damageLog');
  const save = load(JSON.parse(JSON.stringify(e.log)));
  expect(save.money).toBe(e.money);
  expect(save.wallet).toEqual(e.log);
  expect(save.wallet?.[0].key).toBe('rental.damageLog');
});

it('pozici bez historie nepřidá peněženku, uloženou historii zachová i prázdnou', () => {
  const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
  const old = sanitizeSave({ v: SAVE_VERSION, ...def }, def)!;
  expect(old).not.toHaveProperty('wallet');
  expect(sanitizeSave(old, def)).toEqual(old);
  expect(load(null)).not.toHaveProperty('wallet');
  expect(load([]).wallet).toEqual([]);
  const wallet = [{ amount: -150, label: 'Auto', t: '09:45' }];
  expect(sanitizeSave({ ...old, wallet }, def)).toEqual({ ...old, wallet });
});

it('neplatné položky nemění zůstatek', () => {
  const entry = { amount: -150, label: 'Auto', t: '09:45' };
  const save = load([null, { ...entry, t: '25:00' }, { ...entry, amount: Infinity }, ...Array(40).fill(entry)]);
  expect(save.wallet).toHaveLength(27);
  expect(save.money).toBe(-11350);
});

it('první uložení Výletu obnoví i odměnu a další zápis ji nezdvojí', async () => {
  const { Trip } = await import('../activities/Trip');
  const { GameTime } = await import('../core/GameTime');
  const hud = { notify() {} }, economy = new Economy(hud, new GameTime());
  const trip = new Trip({ economy, hud, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set<string>() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {} });
  const before = economy.money;
  let stored = '';
  const save = () => trip.save((trip, money) => {
    stored = JSON.stringify({ v: SAVE_VERSION, pos: [0, 0], trip, money, wallet: economy.walletForSave(money) });
    return true;
  });
  expect(save()).toBe(true);
  const loaded = sanitizeSave(JSON.parse(stored), { pos: [0, 0], heading: 0, money: 0 })!;
  expect(loaded.money).toBe(before + 50);
  expect(loaded.wallet).toEqual(economy.log);
  expect(loaded.wallet?.[0].amount).toBe(50);
  trip.load(loaded.trip);
  expect(save()).toBe(true);
  expect(JSON.parse(stored).wallet).toHaveLength(1);
});
