import { describe, expect, it } from 'vitest';
import { fallSpeed, hit, impactStrength, land, restShake, shakePose, stepShake } from '../../src/player/cameraShake';

const run = (state = restShake(), seconds = 1, hz = 60) => {
  const poses = [];
  for (let i = 0; i < seconds * hz; i++) { state = stepShake(state, 1 / hz); poses.push(shakePose(state)); }
  return { state, poses, angle: Math.max(...poses.map(p => Math.hypot(p.yaw, p.pitch, p.roll))), dip: Math.max(...poses.map(p => p.dip)) };
};

describe('odezva kamery na náraz a dopad', () => {
  it('síla otřesu roste s rychlostí a parkování kamerou nehne', () => {
    expect(impactStrength(1)).toBe(0);
    expect(impactStrength(16)).toBe(1);
    expect(impactStrength(-16)).toBe(1);
    const [slow, middle, fast] = [4, 9, 16].map(v => run(hit(restShake(), impactStrength(v))).angle);
    expect(slow).toBeLessThan(middle);
    expect(middle).toBeLessThan(fast);
    expect(fast).toBeGreaterThan(0.01);
    expect(fast).toBeLessThan(0.05);
  });

  it('otřes přijde hned a do 0,6 s odezní do úplného klidu', () => {
    const { poses, state } = run(hit(restShake(), 1), 0.6);
    expect(Math.max(...poses.slice(0, 6).map(p => Math.abs(p.pitch)))).toBeGreaterThan(0.005);
    expect(state.trauma).toBe(0);
    expect(shakePose(state)).toEqual({ yaw: 0, pitch: 0, roll: 0, dip: 0 });
  });

  it('slabší náraz probíhající silnější otřes nezeslabí', () => {
    expect(hit(hit(restShake(), 0.9), 0.2).trauma).toBe(0.9);
  });

  it('doskok jen zhoupne, pád z výšky i otřese; pokles má mez a nikdy nejde nahoru', () => {
    const hop = run(land(restShake(), fallSpeed(0.9))), fall = run(land(restShake(), fallSpeed(5)));
    expect(hop.angle).toBe(0);
    expect(hop.dip).toBeGreaterThan(0.02);
    expect(fall.angle).toBeGreaterThan(0);
    expect(fall.dip).toBeGreaterThan(hop.dip);
    expect(run(land(restShake(), 60)).dip).toBeLessThanOrEqual(0.16);
    expect(Math.min(...fall.poses.map(p => p.dip))).toBeGreaterThanOrEqual(0);
    expect(fall.state).toEqual(restShake());
  });

  it('pokles nezávisí na délce snímku', () => {
    const at = (hz: number) => run(land(restShake(), 8), 0.2, hz).state.dip;
    expect(at(30)).toBeCloseTo(at(120), 8);
  });
});
