import { describe, expect, it } from 'vitest';
import { MissionRunner as R, type Sample, type Objective, type Mission, type Mode } from './MissionRunner';

const foot = { kind: 'foot' } as const;
const a = { x: 0, z: 0, radius: 1 }, b = { ...a, x: 20 };
const go: Objective = { kind: 'goTo', at: b };
const offer = (...objectives: Objective[]) => R.offer({ id: 'm1', kind: 'test', base: 100, limit: 10, objectives });
const start = (...goals: Objective[]) => R.accept(offer(...goals), foot);
const tick = (m: Mission, data: Partial<Sample> = {}) => R.advance(m, { mode: foot, position: a, dt: 1, ...data });

describe('výjezd', () => {
  it('nabídka neodpočítává; celý výjezd vyplatí přesně při dokončení', () => {
    const o = offer({ kind: 'goTo', at: a }, go);
    expect(tick(o)).toBe(o);
    const m = tick(R.accept(o, foot));
    expect(m.state).toBe('active');
    expect(m.step).toBe(1);
    const done = tick(m, { position: b });
    expect(done.rating).toEqual({ stars: 5, pay: 100, tip: 20 });
    expect(R.payout(m, done)).toBe(120);
    expect(R.payout(done, tick(done))).toBe(0);
    expect(R.cancel(done)).toBe(done);
  });

  it('průjezd nezastaví u zákazníka; sazbu určí povolání až po zastavení', () => {
    const m = start({ kind: 'goTo', at: a, maxSpeed: 2 });
    const driving = tick(m, { speed: 2 });
    expect(driving.state).toBe('active');
    const done = R.advance(driving, { mode: foot, position: a, speed: 1, dt: 1 },
      () => ({ pay: 80, tip: 12, stars: 5 }));
    expect(R.payout(driving, done)).toBe(92);
  });

  it('k převzetí i naložení potřebuje novou akci na správném místě', () => {
    const m = start({ kind: 'carry', from: a, to: b });
    expect(tick(m, { position: b, handleCargo: true }).carrying).toBe(false);
    const carrying = tick(m, { handleCargo: true });
    expect(tick(carrying, { position: b }).state).toBe('active');
    expect(tick(carrying, { handleCargo: true, position: b }).state).toBe('done');
    expect(R.cancel(carrying)).toMatchObject({ carrying: false, state: 'failed', rating: null });
  });

  it('přerušená práce s `keep` nezačíná znovu', () => {
    const m = tick(start({ kind: 'interactHold', at: a, seconds: 3, keep: true }), { holding: true });
    expect(m.progress).toBeGreaterThan(0);
    const paused = tick(m, { holding: false });
    expect(paused.progress).toBe(m.progress);
    expect(tick(paused, { holding: true }).progress).toBeGreaterThan(m.progress);
  });

  it('puštění i opuštění okruhu přeruší držení', () => {
    const m = tick(start({ kind: 'interactHold', at: a, seconds: 2 }), { holding: true });
    expect(tick(m).progress).toBe(0);
    expect(tick(m, { holding: true, position: b }).progress).toBe(0);
    expect(tick(m, { holding: true }).state).toBe('done');
  });

  it('doprovod hlídá identitu a dosah pohybujícího se cíle', () => {
    const target = { id: 'p', position: a };
    const m = tick(start({ kind: 'follow', targetId: 'p', radius: 1, seconds: 2 }), { target });
    expect(tick(m, { target: { ...target, id: 'q' } }).progress).toBe(0);
    expect(tick(m, { position: b, target }).progress).toBe(0);
    expect(tick(m, { position: b, target: { ...target, position: b } }).state).toBe('done');
  });

  it('přesně na limitu hodnotí čas, manévry i škodu; po limitu už neplatí', () => {
    const m = start(go);
    expect(tick(m, { dt: 10, position: b }).rating).toEqual({ stars: 4, pay: 100, tip: 10 });
    const bumped = tick(m, { damage: 30, roughEvents: 1 });
    expect(tick(bumped, { dt: 9, position: b }).rating).toEqual({ stars: 2, pay: 70, tip: 0 });
    const failed = tick(m, { dt: 11, position: b });
    expect(failed.failure).toBe('timeout');
    expect(R.payout(m, failed)).toBe(0);
    expect(tick(failed)).toBe(failed);
  });

  it.each(['interior', 'metro', 'transitPassenger', 'plane', 'sunk'] as const)('přijetí i postup blokuje %s', kind => {
    const mode: Mode = { kind };
    const o = offer(go);
    expect(R.accept(o, mode)).toBe(o);
    expect(tick(R.accept(o, foot), { mode, position: b }).failure).toBe('mode');
  });

  it('vázané vozidlo nelze zaměnit ani opustit', () => {
    const o = R.offer({ ...offer(go), vehicleId: 'taxi1' });
    expect(R.accept(o, foot)).toBe(o);
    const m = R.accept(o, { kind: 'vehicle', id: 'taxi1' });
    expect(tick(m).failure).toBe('mode');
    expect(tick(m, { mode: { kind: 'vehicle', id: 'taxi2' } }).failure).toBe('mode');
  });

  it('vozidlová mise povolí pěší režim jen v určených krocích a vyžaduje návrat do stejného vozu', () => {
    const vehicle = { kind: 'vehicle', id: 'ambulance-1' } as const;
    const mission = R.accept(R.offer({ id: 'ems', kind: 'ambulance', vehicleId: vehicle.id, footSteps: [1, 2],
      limit: 60, base: 0, objectives: [
        { kind: 'goTo', at: a }, { kind: 'interactHold', at: a, seconds: 2 }, { kind: 'confirm' },
      ] }), vehicle);
    const atScene = R.advance(mission, { mode: vehicle, position: a, speed: 0, dt: 0.1 });
    const treated = R.advance(atScene, { mode: foot, position: a, holding: true, dt: 2 });
    expect(treated).toMatchObject({ state: 'active', step: 2 });
    expect(R.advance(treated, { mode: foot, position: a, dt: 1 }).state).toBe('active');
    expect(R.advance(treated, { mode: { kind: 'vehicle', id: 'other' }, position: a, confirmed: true, dt: 1 }).failure).toBe('mode');
    expect(R.advance(treated, { mode: vehicle, position: a, confirmed: true, dt: 1 }).state).toBe('done');
    expect(() => R.offer({ id: 'bad', kind: 'x', objectives: [go], footSteps: [1], limit: 10, base: 0 })).toThrow(RangeError);
  });
});

it('potvrzené předání posune právě jeden krok; bez potvrzení se další zásilka nevyplatí', () => {
  const confirm = { kind: 'confirm' } as const;
  const m = start(confirm, confirm);
  expect(tick(m).step).toBe(0);
  const next = tick(m, { confirmed: true, mode: { kind: 'vehicle', id: 'kolo' } });
  expect(next.step).toBe(1);
  expect(R.payout(m, next)).toBe(0);
  expect(tick(next).step).toBe(1);
  expect(R.payout(next, tick(next, { confirmed: true }))).toBe(120);
  expect(tick(next, { confirmed: true, mode: { kind: 'metro' } }).state).toBe('failed');
});
