import { expect, it } from 'vitest';
import { sanitizeJobs } from './jobs';
import { sanitizeSave, SAVE_VERSION } from './Save';

it('migrace zachová kondici i starý účet kurýra', () => {
  const s = sanitizeSave({ v: 3, skills: { fitness: 87 }, courier: { earned: 600, deliveries: 3 } },
    { pos: [0, 0], money: 0, heading: 0 });
  expect(s).toMatchObject({ skills: { fitness: 87 }, jobs: { interrupted: null,
    stats: { courier: { earned: 600, deliveries: 3 }, taxi: { completed: 0 } } } });
});

it('pozice v4 zachová energii i starší statistiku rozvozu', () => {
  const energy = { level: 23, at: 12345, rest: 'off' };
  const s = sanitizeSave({ v: 4, energy, courier: { earned: 300 } }, { pos: [0, 0], money: 0, heading: 0 });
  expect(s).toMatchObject({ v: SAVE_VERSION, energy, jobs: { stats: { courier: { earned: 300 } } } });
});

it('stopa mise nepřenáší příkaz k výplatě ani neznámý druh práce', () => {
  const interrupted = { kind: 'courier', id: 'courier:7', step: 1 };
  expect(sanitizeJobs({ interrupted: { ...interrupted, pay: 900 } }).interrupted).toEqual(interrupted);
  for (const bad of [{ kind: 'x' }, { id: {} }, { step: 9 }])
    expect(sanitizeJobs({ interrupted: { ...interrupted, ...bad } }).interrupted).toBeNull();
});

it('save v5 zachová hvězdy a třetí krok taxi bez obnovení zakázky', () => {
  const taxi = { completed: 3, earned: 482, lastStars: 4 };
  const interrupted = { kind: 'taxi', id: 'taxi:7', step: 2 };
  const s = sanitizeSave(JSON.parse(JSON.stringify({ v: 5, jobs: { stats: { taxi }, interrupted } })),
    { pos: [0, 0], money: 0, heading: 0 });
  expect(s?.jobs).toMatchObject({ stats: { taxi }, interrupted });
});

it('souhrny hodnocení přežijí načtení; neznámou práci a neplatné částky zahodí', () => {
  const taxi = { completed: 3, stars: 9, pay: 120, tips: 10 };
  expect(sanitizeJobs({ ratings: { taxi, izs: { ...taxi, pay: -1 }, cizi: taxi } }).ratings)
    .toEqual({ taxi, izs: { ...taxi, pay: 0 } });
  expect(sanitizeJobs({}).ratings).toEqual({});
});

it('pozice v5 uloží stopu sanitky včetně převozu i předání a taxíku s delší trasou', () => {
  const ambulance = { kind: 'ambulance', id: 'ambulance:1', step: 3 };
  const save = sanitizeSave({ v: 5, jobs: { interrupted: { ...ambulance, vehicleId: 'old', pay: 250 } } },
    { pos: [0, 0], money: 0, heading: 0 });
  expect(save).toMatchObject({ jobs: { interrupted: ambulance } });
  expect(sanitizeJobs({ interrupted: { ...ambulance, vehicleId: 'old', pay: 250 } }).interrupted).toEqual(ambulance);
  for (const kind of ['taxi', 'ambulance'] as const) for (const step of [0, 1, 2, 3, 4]) {
    const interrupted = { kind, id: `${kind}:7`, step };
    expect(sanitizeJobs({ interrupted }).interrupted).toEqual(interrupted);
  }
  expect(sanitizeJobs({ interrupted: { ...ambulance, step: 16 } }).interrupted).toBeNull();
  expect(sanitizeJobs({ interrupted: { kind: 'taxi', id: 'taxi:1', step: 5 } }).interrupted).toBeNull();
  expect(sanitizeJobs({ interrupted: { ...ambulance, step: 1.5 } }).interrupted).toBeNull();
});

it('kurýr v5 ponechá stopu všech zastávek bez rozpracované odměny', () => {
  for (const step of [0, 1, 2, 3]) {
    const interrupted = { kind: 'courier', id: 'courier:7', step };
    expect(sanitizeJobs({ interrupted: { ...interrupted, pay: 250 } }).interrupted).toEqual(interrupted);
  }
  expect(sanitizeJobs({ interrupted: { kind: 'courier', id: 'courier:7', step: 4 } }).interrupted).toBeNull();
});

it('úvazek přežije uložení, poškozený se zahodí a starší save ho nemá', () => {
  const employment = { kind: 'bus', since: 1.7e12, place: { x: 5, z: -7 } };
  expect(sanitizeJobs(JSON.parse(JSON.stringify({ employment }))).employment).toEqual(employment);
  expect(sanitizeJobs({ employment: { ...employment, kind: 'taxi' } }).employment).toBeUndefined();
  expect(sanitizeJobs({})).not.toHaveProperty('employment');
});
