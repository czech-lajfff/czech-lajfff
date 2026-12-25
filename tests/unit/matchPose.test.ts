import { describe, expect, it } from 'vitest';
import { saveHeight, saveSide, STATE } from '../../src/people/rig';
import { FootballSim } from '../../src/sports/ball/footballSim';
import { crowdMove, matchMove, sideOf } from '../../src/sports/ball/matchPose';
import { gesture, NO_INPUT, react, runTo, type Athlete, type Gesture, type MatchBall } from '../../src/sports/ball/matchTypes';

const still = { owner: false, pressing: false, windup: null };
const man = (over: Partial<Athlete> = {}): Athlete => ({ side: 0, slot: 0, keeper: false, human: false, x: 0, z: 0, heading: 0, speed: 0,
  gesture: 'none', gestureLeft: 0, gestureTotal: 0, touch: { y: 0, side: 0, power: 0 }, ...over });
const doing = (g: Gesture, touch: Partial<Athlete['touch']>, left = 0.4) => { const a = man(); gesture(a, g, 0.4, touch); a.gestureLeft = left; return a; };

describe('pózy hráčů v zápase', () => {
  it('druh rány rozhoduje výška míče a fáze doběhne do konce', () => {
    expect(matchMove(doing('kick', { y: 0.11 }), still)?.state).toBe('kick');
    expect(matchMove(doing('kick', { y: 0.55 }), still)).toMatchObject({ state: 'sideFoot', pose: { height: 0.55 } });
    expect(matchMove(doing('kick', { y: 1 }), still)?.state).toBe('thighTouch');
    expect(matchMove(doing('header', { y: 1.7 }), still)?.state).toBe('header');
    const start = matchMove(doing('kick', {}), still)!, end = matchMove(doing('kick', {}, 0), still)!;
    expect(start.phase).toBeGreaterThan(0.35); expect(start.phase).toBeLessThan(0.5); expect(end.phase).toBe(1);
  });
  it('strana: vlevo kladná, při pohledu na jih je vlevo východ', () => {
    expect(sideOf(man(), 1, 0)).toBeGreaterThan(0.9);
    expect(sideOf(man({ heading: Math.PI }), 1, 0)).toBeLessThan(-0.9);
    expect(matchMove(doing('kick', { side: 0.5 }), still)?.pose.foot).toBe('left');
    expect(matchMove(doing('kick', { side: -0.5 }), still)?.pose.foot).toBe('right');
  });
  it('zákrok nese do davu stranu i výšku', () => {
    const a = doing('save', { y: 1.4, side: -0.6 }), c = crowdMove(a, matchMove(a, still));
    expect(c.state).toBe(STATE.SAVE);
    expect(saveSide(c.amp)).toBeCloseTo(-0.6, 1); expect(0.2 + saveHeight(c.amp) * 1.8).toBeCloseTo(1.4, 0);
  });
  it('postoje: brankář ve střehu, vedení míče, bránění, radost jen na místě', () => {
    expect(matchMove(man({ keeper: true }), still)?.state).toBe('keeper');
    expect(matchMove(man({ speed: 3 }), { ...still, owner: true })?.state).toBe('dribbleFeet');
    expect(matchMove(man(), { ...still, pressing: true })?.state).toBe('defend');
    expect(matchMove(man({ gesture: 'cheer' }), still)?.state).toBe('celebrate');
    expect(matchMove(man({ gesture: 'cheer', speed: 3 }), still)).toBeNull();
    expect(matchMove(man(), { ...still, windup: 1 })?.phase).toBeCloseTo(0.28);
    expect(crowdMove(man({ speed: 5 }), null)).toMatchObject({ state: STATE.RUN, gait: null });
  });
  it('brankář uhýbá čelem k míči a zákrok nepřeruší radost', () => {
    const k = man({ keeper: true });
    for (let i = 0; i < 30; i++) runTo(k, 3, 0, 4, 1 / 60, { x: 0, z: 20 }, true);
    expect(k.speed).toBeGreaterThan(1); expect(Math.abs(k.heading)).toBeLessThan(0.2);
    gesture(k, 'save', 0.7); react(k, 'sad', 2); expect(k.gesture).toBe('save');
  });
  it('střelec po gólu slaví na místě a zápas pak pokračuje', () => {
    const ball: MatchBall = { p: { x: 0, y: 0.11, z: 0 }, v: { x: 0, y: 0, z: 0 }, dirty: false };
    const sim = new FootballSim(20, 40, 3, { goals: 5, seconds: null }, ball, 3, false);
    (sim as unknown as { goal(s: 0): void }).goal(0);
    for (let i = 0; i < 60; i++) sim.step(1 / 60, NO_INPUT);
    expect(sim.athletes.filter((a) => a.side === 0).every((a) => matchMove(a, still)?.state === 'celebrate')).toBe(true);
    expect(sim.athletes.filter((a) => a.side === 1).every((a) => a.gesture === 'sad')).toBe(true);
    for (let i = 0; i < 60 * 12; i++) sim.step(1 / 60, NO_INPUT);
    expect(sim.phase).not.toBe('goal');
  });
});
