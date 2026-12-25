import { describe, expect, it } from 'vitest';
import {
  BALLOON_BOUNDARY_MARGIN_M, BALLOON_DESCENT_SECONDS, BALLOON_FLIGHT_SECONDS, BALLOON_MAX_WIND_MS,
  balloonAltitude, balloonSecondsToLanding, balloonSecondsToMapEdge, balloonUnavailable,
  balloonVisibleForFlights, beginBalloonDescent, newBalloonFlightState, readBalloonFlightSave,
  stepBalloonApproach, stepBalloonFlight, BALLOON_FINAL_ALTITUDE_M, type BalloonFlightState,
} from '../../src/vehicles/balloonFlight';

const calm = { hoursAfterSunrise: 0.5, windMs: 2, rain: 0, snow: 0, visibilityScale: 1, thunder: false };

describe('logika vyhlídkového balónu', () => {
  it('povolí let po východu Slunce jen za bezpečného počasí', () => {
    expect(balloonUnavailable(calm)).toBeNull();
    expect(balloonUnavailable({ ...calm, hoursAfterSunrise: -0.01 })).toBe('time');
    expect(balloonUnavailable({ ...calm, hoursAfterSunrise: 4.01 })).toBe('time');
    expect(balloonUnavailable({ ...calm, windMs: BALLOON_MAX_WIND_MS + 0.01 })).toBe('wind');
    expect(balloonUnavailable({ ...calm, rain: 0.2 })).toBe('precipitation');
    expect(balloonUnavailable({ ...calm, snow: 0.2 })).toBe('precipitation');
    expect(balloonUnavailable({ ...calm, visibilityScale: 0.59 })).toBe('visibility');
    expect(balloonUnavailable({ ...calm, thunder: true })).toBe('storm');
  });

  it('zobrazí připravovaný balón jen krátce před východem až do konce ranního okna', () => {
    expect(balloonVisibleForFlights({ ...calm, hoursAfterSunrise: -0.2 })).toBe(true);
    expect(balloonVisibleForFlights({ ...calm, hoursAfterSunrise: -0.26 })).toBe(false);
    expect(balloonVisibleForFlights({ ...calm, hoursAfterSunrise: 4 })).toBe(true);
    expect(balloonVisibleForFlights({ ...calm, hoursAfterSunrise: 4.01 })).toBe(false);
    expect(balloonVisibleForFlights({ ...calm, rain: 1 })).toBe(false);
    expect(balloonVisibleForFlights({ ...calm, snow: 1 })).toBe(false);
    expect(balloonVisibleForFlights({ ...calm, thunder: true })).toBe(false);
  });

  it('posouvá koš přesně rychlostí aktuálního větru a normalizuje jeho směr', () => {
    const start = { ...newBalloonFlightState(10, -4), elapsed: 0 };
    const next = stepBalloonFlight(start, 12, 3, 4, 2.5);
    expect(next.x).toBeCloseTo(28);
    expect(next.z).toBeCloseTo(20);
    expect(next.elapsed).toBe(12);
    expect(next.altitude).toBeGreaterThan(0);
  });

  it('pilot zvedne koš, udržuje výšku a před přistáním klesá', () => {
    expect(balloonAltitude(0)).toBe(0);
    expect(balloonAltitude(90)).toBeGreaterThan(0);
    expect(balloonAltitude(180)).toBeCloseTo(300, 0);
    expect(balloonAltitude(600)).toBeGreaterThan(300);
    expect(balloonAltitude(BALLOON_FLIGHT_SECONDS)).toBe(0);
  });

  it('žádost o dřívější přistání spustí skutečné klesání a let se neukončí skokem', () => {
    const start = { ...newBalloonFlightState(0, 0), elapsed: 600, altitude: 300 };
    const descent = beginBalloonDescent(start, 'requested', 120);
    const middle = stepBalloonFlight(descent, 30, 0, 1, 2);
    expect(middle.landingReason).toBe('requested');
    expect(middle.altitude).toBeGreaterThan(0);
    expect(middle.altitude).toBeLessThan(300);
    expect(middle.descentElapsed).toBe(30);
    expect(balloonSecondsToLanding(middle)).toBe(90);
  });

  it('automaticky začne klesat před hranicí mapy a nevynese koš mimo bezpečnou oblast', () => {
    const bounds = { minX: 0, minZ: 0, maxX: 1000, maxZ: 1000 };
    const state = { ...newBalloonFlightState(800, 500), altitude: 300 };
    expect(balloonSecondsToMapEdge(state, 1, 0, 5, bounds)).toBe(10);
    const next = stepBalloonFlight(state, 100, 1, 0, 5, bounds);
    expect(next.landingReason).toBe('boundary');
    expect(next.descentElapsed).toBe(100);
    expect(next.x).toBeLessThanOrEqual(bounds.maxX - BALLOON_BOUNDARY_MARGIN_M);
    expect(next.x).toBeGreaterThanOrEqual(bounds.minX + BALLOON_BOUNDARY_MARGIN_M);
    expect(next.altitude).toBeGreaterThan(0);
  });

  it('běžný let začne sestup včas a dosáhne země po hodině', () => {
    const start = { ...newBalloonFlightState(0, 0), elapsed: BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS - 2, altitude: 300 };
    const done = stepBalloonFlight(start, BALLOON_DESCENT_SECONDS + 2, 0, 1, 4);
    expect(done.elapsed).toBe(BALLOON_FLIGHT_SECONDS);
    expect(done.descentElapsed).toBe(BALLOON_DESCENT_SECONDS);
    expect(done.landingReason).toBe('scheduled');
    expect(done.z).toBe((BALLOON_DESCENT_SECONDS + 2) * 4);
    expect(done.altitude).toBe(0);
  });

  it('v závěru míří na vybranou plochu nad střechami a nikde neskočí', () => {
    const dt = 1 / 60, target = { x: 70, z: 0 };
    // Vítr fouká kolmo k cíli a doba klesání už vypršela, koš je ale pořád nad městem.
    let state: BalloonFlightState = { ...newBalloonFlightState(0, 0), altitude: BALLOON_FINAL_ALTITUDE_M, descentElapsed: 240, descentFromAltitude: 300 };
    let seconds = 0;
    while (state.altitude > 0 && seconds < 120) {
      const next = stepBalloonApproach(state, stepBalloonFlight(state, dt, 0, 1, 2), target, dt, 2);
      expect(Math.abs(next.altitude - state.altitude)).toBeLessThanOrEqual(2.5 * dt + 1e-9);
      expect(Math.hypot(next.x - state.x, next.z - state.z)).toBeLessThanOrEqual(2.5 * dt + 1e-9);
      if (Math.hypot(target.x - next.x, target.z - next.z) > 40) expect(next.altitude).toBeGreaterThan(20);
      state = next;
      seconds += dt;
    }
    expect(state.altitude).toBe(0);
    expect(Math.hypot(target.x - state.x, target.z - state.z)).toBeLessThan(0.2);
    expect(seconds).toBeLessThan(60);
  });

  it('bez volné plochy drží výšku a dál ho nese vítr', () => {
    const state = { ...newBalloonFlightState(0, 0), altitude: BALLOON_FINAL_ALTITUDE_M, descentElapsed: 240, descentFromAltitude: 300 };
    const next = stepBalloonApproach(state, stepBalloonFlight(state, 1, 1, 0, 2), null, 1, 2);
    expect(next.altitude).toBe(BALLOON_FINAL_ALTITUDE_M);
    expect(next.x).toBe(2);
  });

  it('validuje rozpracovaný let při načtení a odmítne neplatný stav', () => {
    const state = { ...newBalloonFlightState(12, -20), elapsed: 100, altitude: 150 };
    const data = { state, heading: 0.4, landingTarget: { x: 250, z: 500 } };
    expect(readBalloonFlightSave(data)).toEqual(data);
    expect(readBalloonFlightSave({ ...data, state: { ...state, elapsed: Infinity } })).toBeUndefined();
  });
});
