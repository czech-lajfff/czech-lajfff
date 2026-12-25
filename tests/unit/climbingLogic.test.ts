import { describe, expect, it } from 'vitest';
import { avatarDims } from '../../src/player/avatarPose';
import {
  BOULDER_CLIMB_ROUTES, WALL_CLIMB_ROUTES, beginClimbFall, canReachClimbHold, limbReach, startClimbAttempt,
  recoverForearmReserve, stepClimbAttempt, stepClimbFall, wallFaceOffset,
} from '../../src/sports/climbingLogic';

const dims = avatarDims({
  height: 1.75, hipY: 0.91, hipX: 0.12, kneeY: 0.5, ankleY: 0.08, beltY: 0.94, waistY: 1.04,
  chestY: 1.28, shoulderY: 1.47, shoulderX: 0.2, armTilt: 0.08, upperArm: 0.32, forearm: 0.27,
  handLen: 0.1, footLen: 0.24, headY: 1.58, headR: 0.11, headZ: 0.007, chinY: 1.51,
});

function climbAt(rate: number, route = WALL_CLIMB_ROUTES[0]!) {
  let attempt = startClimbAttempt();
  let time = 0, nextMoveAt = 1, restUntil = 0, restedAt = -1;
  for (let frame = 0; frame < rate * 200 && attempt.phase === 'climbing'; frame++) {
    time += 1 / rate;
    if (attempt.currentMove === -1 && route.restAfter.includes(attempt.moveIndex) && restedAt !== attempt.moveIndex) {
      restedAt = attempt.moveIndex;
      restUntil = time + 5;
      nextMoveAt = restUntil + 1;
    }
    const resting = time <= restUntil && route.restAfter.includes(attempt.moveIndex);
    const advance = !resting && time + 1e-8 >= nextMoveAt;
    if (advance) nextMoveAt += 2;
    attempt = stepClimbAttempt(attempt, route, 1 / rate, { advance, rest: resting });
  }
  return attempt;
}

describe('pražské lezení', () => {
  it('nabízí šest cest na vysoké stěně v rozsahu UIAA 5–7 a boulderové stupně Fb', () => {
    expect(WALL_CLIMB_ROUTES).toHaveLength(6);
    expect(WALL_CLIMB_ROUTES.map(r => r.gradeSystem)).toEqual(Array(6).fill('UIAA'));
    expect(WALL_CLIMB_ROUTES.map(r => r.moves.length)).toEqual(Array(6).fill(56));
    expect(WALL_CLIMB_ROUTES[0]!.moveSeconds).toBe(1.5);
    expect(BOULDER_CLIMB_ROUTES.map(r => r.grade)).toEqual(['4', '5A', '5C', '6A', '6B', '6C']);
    expect(BOULDER_CLIMB_ROUTES[0]!.moveSeconds).toBe(1.3);
    expect(BOULDER_CLIMB_ROUTES.every(r => r.gradeSystem === 'Fb' && r.kind === 'boulder')).toBe(true);
  });

  it('umisťuje chyty na profile převisu, ne za stěnu', () => {
    expect(wallFaceOffset(2, 10, 2.1, 3.6)).toBe(0);
    expect(wallFaceOffset(10, 10, 2.1, 3.6)).toBeCloseTo(2.1);
    for (const route of [...WALL_CLIMB_ROUTES, ...BOULDER_CLIMB_ROUTES]) {
      expect(route.moves.length).toBeGreaterThan(0);
      expect(route.restAfter.every(n => n > 0 && n < route.moves.length)).toBe(true);
      expect(route.moves.every(({ hold }) => Number.isFinite(hold.x + hold.y + hold.z))).toBe(true);
    }
  });

  it('omezuje dosah podle délky končetin a měřítka těla', () => {
    const shoulder = { x: 0, y: 0, z: 0 }, near = { x: 0, y: 0.55, z: 0.12 }, far = { x: 0, y: 0.7, z: 0.2 };
    expect(limbReach(dims, 1, 'leftHand')).toBeGreaterThan(limbReach(dims, 0.7, 'leftHand'));
    expect(canReachClimbHold(dims, 1, 'leftHand', shoulder, near)).toBe(true);
    expect(canReachClimbHold(dims, 0.7, 'leftHand', shoulder, near)).toBe(false);
    expect(canReachClimbHold(dims, 1, 'leftHand', shoulder, far)).toBe(false);
    expect(canReachClimbHold(dims, 1, 'leftFoot', shoulder, { x: 0, y: 0.72, z: 0.12 })).toBe(true);
  });

  it('udrží stejnou délku a rezervu předloktí při 30, 60 i 120 Hz', () => {
    const results = [30, 60, 120].map(rate => climbAt(rate));
    expect(results.every(r => r.phase === 'done' && r.succeeded)).toBe(true);
    expect(Math.max(...results.map(r => r.elapsed)) - Math.min(...results.map(r => r.elapsed))).toBeLessThan(0.1);
    expect(Math.max(...results.map(r => r.reserve)) - Math.min(...results.map(r => r.reserve))).toBeLessThan(0.25);
  });

  it('dobrý chyt vrací sílu předloktí a obyčejný chyt nepřidává falešný odpočinek', () => {
    const route = WALL_CLIMB_ROUTES[0]!;
    const atRest = { ...startClimbAttempt(), moveIndex: route.restAfter[0]!, reserve: 45 };
    const rest = stepClimbAttempt(atRest, route, 0.5, { advance: false, rest: true });
    const hang = stepClimbAttempt({ ...atRest, moveIndex: atRest.moveIndex - 1 }, route, 0.5, { advance: false, rest: true });
    expect(rest.reserve).toBeGreaterThan(45);
    expect(hang.reserve).toBeLessThan(45);
  });

  it('mezi boulderovými pokusy se předloktí zotavuje během pěti minut', () => {
    expect(recoverForearmReserve(0, 150)).toBe(50);
    expect(recoverForearmReserve(42, 300)).toBe(100);
    expect(recoverForearmReserve(80, -3)).toBe(80);
  });

  it('lano zachytí pád do 1,5 m a bouldering dopadne na podložku', () => {
    let rope = beginClimbFall(6, 'wall'), maxDrop = 0;
    for (let i = 0; i < 100 && rope.phase === 'fall'; i++) {
      rope = stepClimbFall(rope, 1 / 60);
      maxDrop = Math.max(maxDrop, 6 - rope.height);
    }
    expect(rope.phase).toBe('lower');
    expect(maxDrop).toBeLessThanOrEqual(1.5 + 0.02);
    for (let i = 0; i < 600 && rope.phase !== 'landed'; i++) rope = stepClimbFall(rope, 1 / 60);
    expect(rope.phase).toBe('landed');

    let boulder = beginClimbFall(3, 'boulder');
    for (let i = 0; i < 120 && boulder.phase !== 'landed'; i++) boulder = stepClimbFall(boulder, 1 / 60);
    expect(boulder.phase).toBe('landed');
    expect(boulder.height).toBe(0);
  });
});
