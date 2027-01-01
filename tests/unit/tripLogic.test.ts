import { describe, expect, it } from 'vitest';
import { TRIP_BONUS, TRIP_STEPS, markDone, nextStep, bridgeCrossing, continuousRide, rideGoal, rideStep, sanitizeTrip, type BridgePoint, type TripState } from '../../src/activities/tripLogic';

describe('Výlet po Praze', () => {
  it('nový výlet začíná orlojem a kroky jdou v pořadí zlaté cesty', () => {
    expect(nextStep({ done: [] })?.id).toBe('orloj');
    expect(TRIP_STEPS.map((s) => s.id)).toEqual(['orloj', 'ticket', 'bridge', 'tram', 'funicular', 'petrin', 'treat', 'save']);
  });

  it('rozehraný výlet s jízdenkou z dřívějšího pořadí pokračuje orlojem a pak mostem', () => {
    const saved = sanitizeTrip({ done: ['ticket'] });
    expect(nextStep(saved)?.id).toBe('orloj');
    const after = markDone(saved, 'orloj');
    expect(after.reward).toBe(TRIP_STEPS[0].reward);
    expect(nextStep(after.state)?.id).toBe('bridge');
  });

  it('odměna jen poprvé, další krok přeskočí splněné', () => {
    let s: TripState = { done: [] };
    const a = markDone(s, 'orloj');
    expect(a.reward).toBe(50);
    s = a.state;
    expect(markDone(s, 'orloj').reward).toBe(0);
    expect(nextStep(s)?.id).toBe('ticket');
    s = markDone(s, 'ticket').state;
    expect(nextStep(s)?.id).toBe('bridge');
  });

  it('poslední krok přidá bonus a výlet je hotový', () => {
    let s: TripState = { done: [] };
    let last = { reward: 0, finished: false };
    for (const st of TRIP_STEPS) { const r = markDone(s, st.id); s = r.state; last = r; }
    expect(last.finished).toBe(true);
    expect(last.reward).toBe(TRIP_STEPS[TRIP_STEPS.length - 1].reward + TRIP_BONUS);
    expect(nextStep(s)).toBeNull();
  });

  it('save: neznámé, duplicitní a nečitelné položky se zahodí, pořadí podle výletu', () => {
    expect(sanitizeTrip(null)).toEqual({ done: [] });
    expect(sanitizeTrip({ done: 'x' })).toEqual({ done: [] });
    expect(sanitizeTrip({ done: ['save', 'nic', 'ticket', 'save', 3] })).toEqual({ done: ['ticket', 'save'] });
  });

  it('odmění správný úsek mezi skutečnými zastávkami, ne výstup v okolí nebo ve stejné stanici', () => {
    const mal = { name: 'Malostranské náměstí', x: -1210.9, z: -51.4 };
    const ujezd = { name: 'Újezd', x: -1203, z: 650 };
    const dolni = { name: 'Újezd', x: -1275, z: 538 };
    const petrin = { name: 'Petřín', x: -1760, z: 615 };
    expect(rideStep('tram', mal, ujezd)).toBe('tram');
    expect(rideStep('tram', ujezd, ujezd)).toBeNull();
    expect(rideStep('tram', ujezd, mal)).toBeNull();
    expect(rideStep('tram', mal, { ...ujezd, name: 'Hellichova' })).toBeNull();
    expect(rideStep('bus', mal, ujezd)).toBeNull();
    expect(rideStep('funicular', dolni, petrin)).toBe('funicular');
    expect(rideStep('funicular', petrin, petrin)).toBeNull();
    expect(rideStep('funicular', ujezd, petrin)).toBeNull();
  });

  it('cíl jízdy hledá na trase před hráčem', () => {
    const mal = { name: 'Malostranské náměstí', x: -1210.9, z: -51.4 };
    const hell = { name: 'Hellichova', x: -1205, z: 300 };
    const ujezd = { name: 'Újezd', x: -1203, z: 650 };
    expect(rideGoal('tram', [hell, mal, hell, ujezd], 1)).toBe('tram');
    expect(rideGoal('tram', [mal, hell, ujezd], 1)).toBeNull();
    expect(rideGoal('tram', [ujezd, hell, mal], 0)).toBeNull();
    expect(rideGoal('tram', [mal], 0)).toBeNull();
  });

  it('jízda připouští běžný snímek i dosednutí v zastávce, ne skok po koleji', () => {
    expect(continuousRide(10, 10.85, 0.05)).toBe(true);
    expect(continuousRide(10, 10, 0.05)).toBe(true);
    expect(continuousRide(10, 120, 0.05)).toBe(false);
    expect(continuousRide(10, 9.9, 0.05)).toBe(false);
  });

  it('Karlův most: cesta po mostovce, ne příchod k věži, teleport nebo průchod pod mostem', () => {
    const east = { x: -505, y: 12, z: 158 }, west = { x: -1034, y: 12, z: 21.41 };
    const dt = 0.05;
    expect(bridgeCrossing(null, west, dt)).toBeNull();
    expect(bridgeCrossing(east, west, dt)).toBeNull();
    const cross = (under: boolean, leave: boolean) => {
      let prev: BridgePoint | null = null;
      for (let i = 0; i <= 1600; i++) {
        const f = i / 1600;
        const x = east.x + (west.x - east.x) * f, z = east.z + (west.z - east.z) * f;
        const p = bridgeCrossing(prev, { x, z: leave && i === 800 ? z - 30 : z, y: under && x < -620 ? 0 : 12 }, dt);
        if (p === 'done') return true;
        prev = p;
      }
      return false;
    };
    expect(cross(false, false)).toBe(true);
    expect(cross(true, false)).toBe(false);
    expect(cross(false, true)).toBe(false);
  });

  it.each([
    { start: 'z náměstí', approach: [[-505, 158]] },
    { start: 'od taxi před Staroměstskou věží', approach: [[-527.16, 142.81], [-545.79, 146.55], [-551.22, 148.92]] },
  ])('přechod $start přes nízký nájezd a oblouk ke Kampě', ({ approach }) => {
    const points = [...approach, [-557, 146], [-639, 126], [-731, 109], [-823, 93], [-866, 83],
      [-898, 73], [-971, 52], [-992, 44], [-1017, 35]];
    let prev: BridgePoint | 'done' | null = null;
    for (let i = 1; i < points.length; i++) {
      const [x0, z0] = points[i - 1], [x, z] = points[i];
      for (let j = 0; j <= 100 && prev !== 'done'; j++) {
        const f = j / 100;
        const px = x0 + (x - x0) * f;
        const y = Math.max(6.3, Math.min(11.4, 6.884 + (-600 - px) * 0.06));
        prev = bridgeCrossing(prev, { x: px, z: z0 + (z - z0) * f, y }, 0.05);
      }
    }
    expect(prev).toBe('done');
  });

  it('cíle navigace leží v Praze (orloj u Staroměstského nám., rozhledna na Petříně)', () => {
    const t = Object.fromEntries(TRIP_STEPS.map((s) => [s.id, s.target]));
    expect(Math.hypot(t.orloj![0], t.orloj![1])).toBeLessThan(100);
    expect(Math.hypot(t.petrin![0] + 1876, t.petrin![1] - 442)).toBeLessThan(5);
  });
});
