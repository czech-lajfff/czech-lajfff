import { describe, expect, it } from 'vitest';
import { glideStep, HERO_CHARGE_SECONDS, HERO_SOFT_DROP_METRES, springImpulse, springLandingSafe, stepSpringCharge, type SpringCharge } from '../../src/player/heroMotion';

const empty: SpringCharge = { charging: false, seconds: 0 };

describe('pohyb Pérákovy ukázky', () => {
  it('zachová krátký stisk a puštění mezi dvěma simulačními snímky jako jediný krátký odraz', () => {
    expect(stepSpringCharge(empty, ['press', 'release'], false, 1 / 60, true)).toEqual({ state: empty, jump: 0 });
  });

  it('nabíjí jen při držení na opoře a délku saturuje', () => {
    let result = stepSpringCharge(empty, ['press'], true, 0.5, true);
    expect(result.state).toEqual({ charging: true, seconds: 0.5 });
    result = stepSpringCharge(result.state, [], true, 2, true);
    expect(result.state).toEqual({ charging: true, seconds: HERO_CHARGE_SECONDS });
    result = stepSpringCharge(result.state, ['release'], false, 1 / 60, true);
    expect(result.jump).toBe(HERO_CHARGE_SECONDS);
    expect(result.state).toEqual(empty);
  });

  it('zachytí podržení podle stavu klávesy i bez hrany a krátké puštění mezi snímky', () => {
    const held = stepSpringCharge(empty, [], true, 0.4, true);
    expect(held.state).toEqual({ charging: true, seconds: 0.4 });
    expect(stepSpringCharge(held.state, [], false, 1 / 60, true)).toEqual({ state: empty, jump: 0.4 });
    expect(stepSpringCharge(empty, ['release'], false, 1 / 60, true).jump).toBe(0);
  });

  it('ztráta fokusu nebo opory nabití zruší a nevytvoří odraz', () => {
    const charging = { charging: true, seconds: 0.8 };
    expect(stepSpringCharge(charging, ['cancel'], false, 0.1, true)).toEqual({ state: empty, jump: null });
    expect(stepSpringCharge(charging, [], true, 0.1, false)).toEqual({ state: empty, jump: null });
  });

  it('delší držení zvýší, ale neohraničeně nenásobí svislý i vodorovný impuls', () => {
    const short = springImpulse(0, Math.PI / 2), full = springImpulse(HERO_CHARGE_SECONDS, Math.PI / 2);
    expect(short.y).toBeCloseTo(8.2);
    expect(full.y).toBeCloseTo(14.7);
    expect(full.x).toBeCloseTo(14);
    expect(full.z).toBeCloseTo(0);
    expect(springImpulse(100, 0)).toEqual(springImpulse(HERO_CHARGE_SECONDS, 0));
  });

  it('tlumí obvyklý dopad, ale neudělá z pružin ochranu před pádem z věže', () => {
    expect(springLandingSafe(12, 12 - HERO_SOFT_DROP_METRES)).toBe(true);
    expect(springLandingSafe(20, 11.9)).toBe(false);
    expect(springLandingSafe(Number.NaN, 0)).toBe(false);
  });

  it('plachtí se ztrátou výšky, řídí zatáčení a respektuje směr i sílu větru', () => {
    const calm = glideStep({ x: 0, y: 8, z: 0, heading: 0 }, 1, { x: 0, z: 0, speed: 0 }, 1, 0.5);
    const tailwind = glideStep({ x: 0, y: 8, z: 0, heading: 0 }, 1, { x: 0, z: 1, speed: 8 }, 1, 0.5);
    expect(calm.heading).toBeGreaterThan(0);
    expect(calm.y).toBeLessThan(0);
    expect(calm.y).toBeGreaterThan(-2.31);
    expect(tailwind.z).toBeGreaterThan(calm.z);
    const noAscent = glideStep({ x: 0, y: 2, z: 0, heading: 0 }, 0, { x: 0, z: 0, speed: 0 }, 1, 0.1);
    expect(noAscent.y).toBeLessThan(0);
  });
});
