import { describe, expect, it } from 'vitest';
import {
  advancePursuit, newPursuitState, PURSUIT, pursuitDirection, pursuitWasSafe, safePursuitGap,
  type PursuitObservation,
} from '../../src/missions/pursuitLogic';

const obs = (overrides: Partial<PursuitObservation> = {}): PursuitObservation => ({
  dt: 1, visible: true, safelyFollowing: false, unsafe: false, targetStopped: false, ...overrides,
});

describe('pursuitLogic okraje', () => {
  it('safePursuitGap při NaN rychlosti padá na minimální odstup a u zlomkové rychlosti škáluje přesně', () => {
    expect(safePursuitGap(Number.NaN)).toBe(10);
    expect(safePursuitGap(7.5)).toBeCloseTo(21.25, 12);
    expect(safePursuitGap(0)).toBe(PURSUIT.minGap);
  });

  it('prahy PURSUIT drží návrhové hodnoty', () => {
    expect(PURSUIT).toEqual({ sightRange: 125, lostSeconds: 5, riskSeconds: 3, minGap: 10, timeGap: 1.5, stopRange: 65 });
  });

  it('náraz má přednost před zastavením a rizikové sledování před zastavením i ztrátou', () => {
    const crashed = advancePursuit(newPursuitState(), obs({ targetStopped: true, impact: true }));
    expect(crashed.end).toBe('risk');
    const riskyStop = advancePursuit(newPursuitState(), obs({ dt: 3, unsafe: true, targetStopped: true }));
    expect(riskyStop.end).toBe('risk');
    const stoppedLost = advancePursuit(newPursuitState(), obs({ dt: 5, visible: false, targetStopped: true }));
    expect(stoppedLost.end).toBe('stopped');
  });

  it('ukončený stav se vrací beze změny i s neplatným krokem vpřed', () => {
    const ended = advancePursuit(newPursuitState(), obs({ targetStopped: true }));
    expect(advancePursuit(ended, obs({ dt: -1 }))).toBe(ended);
    expect(advancePursuit(ended, obs({ dt: Number.NaN, impact: true }))).toBe(ended);
  });

  it('záporný, NaN a nekonečný krok vyhazuje RangeError', () => {
    expect(() => advancePursuit(newPursuitState(), obs({ dt: -0.001 }))).toThrow(RangeError);
    expect(() => advancePursuit(newPursuitState(), obs({ dt: Number.NaN }))).toThrow(RangeError);
    expect(() => advancePursuit(newPursuitState(), obs({ dt: Number.POSITIVE_INFINITY }))).toThrow(RangeError);
  });

  it('nulový krok čas ani počitadla neposune, náraz v něm ale ukončí výjezd', () => {
    const still = advancePursuit(newPursuitState(), obs({ dt: 0, visible: false, unsafe: true }));
    expect(still).toEqual(newPursuitState());
    const hit = advancePursuit(newPursuitState(), obs({ dt: 0, impact: true }));
    expect(hit.end).toBe('risk');
    expect(hit.impacts).toBe(1);
    expect(hit.elapsed).toBe(0);
  });

  it('nesouvislé rizikové úseky se sčítají do celkového času, ale souvislá prodleva se resetuje', () => {
    let s = newPursuitState();
    s = advancePursuit(s, obs({ unsafe: true }));
    s = advancePursuit(s, obs({ safelyFollowing: true }));
    expect(s.unsafe).toBe(0);
    expect(s.unsafeTime).toBe(1);
    s = advancePursuit(s, obs({ unsafe: true }));
    expect(s.unsafe).toBe(1);
    expect(s.unsafeTime).toBe(2);
    expect(s.end).toBeNull();
    expect(s.safeFollowing).toBe(1);
  });

  it('pursuitWasSafe projde i výjezd ukončený ztrátou bez nárazu a bez rizikového času', () => {
    let s = newPursuitState();
    s = advancePursuit(s, obs({ dt: PURSUIT.lostSeconds, visible: false }));
    expect(s.end).toBe('lost');
    expect(pursuitWasSafe(s)).toBe(true);
  });

  it('pursuitDirection přetáčí úhly přes celá kola a záporné úhly', () => {
    expect(pursuitDirection(3 * Math.PI)).toBe('n');
    expect(pursuitDirection(5 * Math.PI / 2)).toBe('e');
    expect(pursuitDirection(-Math.PI / 2)).toBe('w');
    expect(pursuitDirection(-3 * Math.PI)).toBe('n');
  });
});
