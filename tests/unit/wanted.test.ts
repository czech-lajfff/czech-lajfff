import { describe, expect, it, vi } from 'vitest';
import {
  advanceWanted, emptyWantedState, reportWantedIncident,
  sanitizeWantedState, WANTED_COOLING_GRACE_SECONDS, WANTED_LEVEL_INTERVAL_SECONDS, WantedSystem,
  type IncidentObserver,
} from '../../src/law/wanted';

const incident = (id: string, role: 'initiator' | 'defender', observers: readonly IncidentObserver[] = [{ id: 'passer-by-1', kind: 'witness' }]) => ({ id, role, observers });

describe('police attention', () => {
  it('counts unique witnesses and cameras once, with less attention when the player was defending', () => {
    const witnesses = [
      { id: 'person-1', kind: 'witness' as const },
      { id: 'person-1', kind: 'witness' as const },
      { id: 'street-camera-1', kind: 'camera' as const },
    ];
    expect(reportWantedIncident(emptyWantedState(), incident('attack-1', 'initiator', witnesses), 10).level).toBe(3);
    expect(reportWantedIncident(emptyWantedState(), incident('attack-2', 'defender', witnesses), 10).level).toBe(2);
  });

  it('ignores unseen incidents, invalid evidence and duplicate event delivery', () => {
    const clean = emptyWantedState();
    expect(reportWantedIncident(clean, incident('unseen', 'initiator', []), 10)).toBe(clean);
    expect(reportWantedIncident(clean, incident('', 'initiator'), 10)).toBe(clean);
    const reported = reportWantedIncident(clean, incident('fight-1', 'initiator'), 10);
    expect(reportWantedIncident(reported, incident('fight-1', 'initiator'), 11)).toBe(reported);
    expect(reportWantedIncident(reported, incident('fight-2', 'initiator'), 9).lastUpdatedAt).toBe(10);
  });

  it('caps at four and keeps distinct offenses from repeating the same camera', () => {
    let state = emptyWantedState();
    state = reportWantedIncident(state, incident('fight-1', 'initiator', [
      { id: 'cam', kind: 'camera' }, { id: 'w1', kind: 'witness' },
    ]), 1);
    state = reportWantedIncident(state, incident('fight-2', 'defender', [
      { id: 'cam', kind: 'camera' }, { id: 'w2', kind: 'witness' },
    ]), 2);
    expect(state.level).toBe(4);
  });

  it('holds its level while watched, starts a grace period on loss, then decays one level per interval', () => {
    let state = reportWantedIncident(emptyWantedState(), incident('fight-1', 'initiator'), 100);
    expect(state.level).toBe(2);
    state = advanceWanted(state, 300, true);
    expect(state).toMatchObject({ level: 2, watched: true, lastObservedAt: 300, nextDecayAt: 420 });
    state = advanceWanted(state, 301, false);
    expect(state).toMatchObject({ level: 2, watched: false, nextDecayAt: 421 });
    expect(advanceWanted(state, 420, false)).toMatchObject({ level: 2 });
    state = advanceWanted(state, 421, false);
    expect(state.level).toBe(1);
    state = advanceWanted(state, 421 + WANTED_LEVEL_INTERVAL_SECONDS * 2, false);
    expect(state.level).toBe(0);
  });

  it('does not decay during the grace period and ignores backwards or invalid time', () => {
    let state = reportWantedIncident(emptyWantedState(), incident('fight-1', 'defender'), 200);
    const before = advanceWanted(state, 200 + WANTED_COOLING_GRACE_SECONDS - 1, false);
    expect(before.level).toBe(1);
    state = advanceWanted(before, 200, false);
    expect(state.level).toBe(1);
    expect(advanceWanted(state, Number.NaN, false)).toBe(state);
  });

  it('uchová roli po uložení a vymaže ji po vyřízení nebo vychladnutí', () => {
    const wanted = new WantedSystem();
    wanted.report(incident('defence', 'defender'), 10);
    expect(wanted.state.incidentRole).toBe('defender');
    expect(sanitizeWantedState(wanted.state)?.incidentRole).toBe('defender');
    wanted.report(incident('attack', 'initiator'), 20);
    wanted.report(incident('another-defence', 'defender'), 21);
    expect(wanted.state.incidentRole).toBe('initiator');
    wanted.clear();
    expect(wanted.state.level).toBe(0);
    expect(wanted.state.incidentRole).toBeUndefined();
  });

  it('notifies the HUD only when state changes', () => {
    const changed = vi.fn();
    const wanted = new WantedSystem(changed);
    expect(changed).toHaveBeenCalledTimes(1);
    wanted.report(incident('fight-1', 'initiator'), 10);
    wanted.report(incident('fight-1', 'initiator'), 11);
    expect(changed).toHaveBeenCalledTimes(2);
    wanted.update(11, false);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('validates saved alert data, starts a grace period after a watched save, and cools while offline otherwise', () => {
    expect(sanitizeWantedState({ level: 8, watched: true, lastObservedAt: 100, nextDecayAt: 90,
      lastUpdatedAt: 120, incidentIds: [' one ', 'one', '', 7] })).toEqual({
      level: 4, watched: true, lastObservedAt: 100, nextDecayAt: 220, lastUpdatedAt: 120, incidentIds: ['one'],
    });
    expect(sanitizeWantedState({ level: 'four' })).toBeNull();

    const wanted = new WantedSystem();
    expect(wanted.restore({ level: 2, watched: true, lastObservedAt: 100, nextDecayAt: 220,
      lastUpdatedAt: 200, incidentIds: ['fight'] }, 1000)).toMatchObject({
      level: 2, watched: false, nextDecayAt: 1000 + WANTED_COOLING_GRACE_SECONDS,
    });
    expect(wanted.restore({ level: 2, watched: false, lastObservedAt: 100, nextDecayAt: 220,
      lastUpdatedAt: 200, incidentIds: ['fight'] }, 220).level).toBe(1);
  });
});
