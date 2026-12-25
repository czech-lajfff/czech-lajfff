import { describe, expect, it, vi } from 'vitest';
import { emptyPatrol, patrolSpeed, PATROL_WALK_SPEED, stepArrestPatrol, type PatrolInput, type PatrolState } from './arrestPatrol';
import { advanceWanted, disguiseWanted, emptyWantedState, patrolDue, reportWantedIncident, sanitizeWantedState, WantedSystem, type WantedIncident } from './wanted';

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, kind: 'witness' as const }));
const brawl = (id: string, more: Partial<WantedIncident> = {}): WantedIncident => ({ id, role: 'initiator', kind: 'brawl', observers: people(6), ...more });

describe('jedna hledanost pro všechny skutky', () => {
  it('první rvačka v davu nevyvolá nejvyšší stupeň, další a útěk ho zvednou', () => {
    const one = reportWantedIncident(emptyWantedState(), brawl('a'), 10);
    expect(one.level).toBe(2);
    expect(reportWantedIncident(emptyWantedState(), brawl('a', { repeat: true }), 10).level).toBe(3);
    const evade = reportWantedIncident(one, brawl('a:evade', { kind: 'evade' }), 20);
    expect(evade).toMatchObject({ level: 3, kind: 'brawl' });
    expect(reportWantedIncident(evade, brawl('b'), 30).level).toBe(4);
  });
  it('dopravní přestupek pozornost jen vzbudí a rvačku nepřebije', () => {
    let state = emptyWantedState();
    for (const id of ['r1', 'r2', 'r3']) state = reportWantedIncident(state, brawl(id, { kind: 'traffic' }), 10);
    expect(state.level).toBe(1);
    state = reportWantedIncident(reportWantedIncident(state, brawl('a'), 11), brawl('r4', { kind: 'traffic' }), 12);
    expect(state).toMatchObject({ level: 2, kind: 'brawl' });
  });
  it('hlídka vyjede jen na zavolání a potřebuje čas na cestu', () => {
    expect(patrolDue(reportWantedIncident(emptyWantedState(), brawl('a'), 10), 1000)).toBe(false);
    const called = reportWantedIncident(emptyWantedState(), brawl('a', { called: true }), 10);
    expect(patrolDue(called, 129)).toBe(false);
    expect(patrolDue(called, 130)).toBe(true);
    expect(sanitizeWantedState(JSON.parse(JSON.stringify(called)))).toEqual(called);
  });
  it('převlečení mimo dohled ubere stupeň jednou', () => {
    const seen = reportWantedIncident(emptyWantedState(), brawl('a'), 10);
    expect(disguiseWanted(seen, 20)).toBe(seen);
    const hidden = disguiseWanted(advanceWanted(seen, 20, false), 21);
    expect(hidden.level).toBe(1);
    expect(disguiseWanted({ ...hidden, level: 2 }, 22).level).toBe(2);
  });
  it('natočený skutek se ohlásí při vychladnutí, i když simulace neběžela', () => {
    const wanted = new WantedSystem(), cooled = wanted.onCooled = vi.fn();
    const saved = advanceWanted(reportWantedIncident(emptyWantedState(), brawl('a', { filmed: true }), 10), 11, false);
    wanted.restore(saved, 100_000);
    expect(cooled).not.toHaveBeenCalled();
    wanted.update(100_001, false);
    expect(cooled).toHaveBeenCalledOnce();
    expect(cooled.mock.calls[0][0]).toMatchObject({ kind: 'brawl', filmed: true });
    expect(wanted.state).not.toHaveProperty('filmed');
  });
});

describe('výzva a útěk', () => {
  const base: PatrolInput = { dt: 0.1, wantedLevel: 2, role: 'initiator', fightsEnabled: true, outdoorsOnFoot: true, transferring: false, distance: 10, incidentId: 'a', summoned: true, visible: true };
  const approaching: PatrolState = { ...emptyPatrol(), phase: 'approaching' };
  it('hlídka vyzve jednou a útěk ohlásí jednou', () => {
    const order = stepArrestPatrol(approaching, base);
    expect(order.ordered).toBe(true);
    expect(stepArrestPatrol(order.state, base).ordered).toBe(false);
    const run = stepArrestPatrol(order.state, { ...base, distance: 35 });
    expect(run.evaded).toBe(true);
    expect(stepArrestPatrol(run.state, { ...base, distance: 40 }).evaded).toBe(false);
  });
  it('kdo výzvu neslyšel, neutíkal', () => {
    expect(stepArrestPatrol(approaching, { ...base, distance: 35 }).evaded).toBe(false);
    expect(stepArrestPatrol(approaching, { ...base, visible: false }).ordered).toBe(false);
  });

  it('během rozhovoru na ulici hlídka neodejde, po něm ano', () => {
    const caught = { phase: 'caught' as const, contactSeconds: 1.5, handedOffIncident: 'a' };
    expect(stepArrestPatrol(caught, { ...base, distance: 1.2, talking: true }).state.phase).toBe('caught');
    expect(stepArrestPatrol(caught, { ...base, distance: 1.2 }).state.phase).toBe('leaving');
  });
  it('po ztrátě hráče se minutu nevrátí', () => {
    const lost = stepArrestPatrol(approaching, { ...base, distance: 90 });
    expect(lost.state.phase).toBe('leaving');
    const idle = { ...lost.state, phase: 'none' as const };
    expect(stepArrestPatrol(idle, base).spawn).toBe(false);
    expect(stepArrestPatrol(idle, { ...base, dt: 61 }).spawn).toBe(true);
  });
  it('vzdát se jde i na čtyři metry', () => {
    const near = { ...emptyPatrol(), phase: 'near' as const, contactSeconds: 1.45, ordered: true };
    expect(stepArrestPatrol(near, { ...base, distance: 3.5 }).caught).toBe(false);
    expect(stepArrestPatrol(near, { ...base, distance: 3.5, surrendered: true }).caught).toBe(true);
  });
  it('strážník běží jen za viditelným uprchlíkem a postupně zpomalí', () => {
    expect(patrolSpeed(6, false, 0)).toBe(PATROL_WALK_SPEED);
    expect(patrolSpeed(1, true, 0)).toBe(PATROL_WALK_SPEED);
    expect(patrolSpeed(6, true, 0)).toBeGreaterThan(5);
    expect(patrolSpeed(6, true, 120)).toBeLessThan(patrolSpeed(6, true, 50));
  });
});
