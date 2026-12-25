import { describe, expect, it } from 'vitest';
import {
  AI_SKILL, TABLE_TENNIS, advanceBall, awardPoint, newMatchScore, readyBall, strikeBall, tableTennisPlayable,
  rallyBounce, serveBounce,
} from '../../src/sports/tableTennisLogic';

describe('stolní tenis: rozměry a pravidla', () => {
  it('používá rozměry soutěžního stolu, sítě a míčku', () => {
    expect(TABLE_TENNIS).toMatchObject({ length: 2.74, width: 1.525, height: 0.76, netHeight: 0.1525, ballDiameter: 0.04, ballMass: 0.0027, netWidth: 1.83 });
  });

  it('střídá podání po dvou bodech a při shodě 10:10 po každém bodu', () => {
    let score = newMatchScore();
    score = awardPoint(score, 0);
    expect(score.server).toBe(0);
    score = awardPoint(score, 1);
    expect(score.server).toBe(1);
    score = { ...score, points: [10, 10], server: 0, servesThisTurn: 0 };
    score = awardPoint(score, 0);
    expect(score).toMatchObject({ points: [11, 10], server: 1, servesThisTurn: 0 });
  });

  it('v další hře podává ten, kdo v předchozí hře přijímal (ITTF 2.13.6)', () => {
    let score = newMatchScore(0);
    for (let i = 0; i < 11; i++) score = awardPoint(score, 0);
    expect(score.games).toEqual([1, 0]);
    expect(score.server).toBe(1);
    // Druhá hra patří druhému hráči, třetí znovu prvnímu.
    for (let i = 0; i < 11; i++) score = awardPoint(score, 1);
    expect(score.games).toEqual([1, 1]);
    expect(score.server).toBe(0);
    // Kdo začíná podávat jako hráč 1, příští hru začíná přijímat on.
    let other = newMatchScore(1);
    for (let i = 0; i < 11; i++) other = awardPoint(other, 0);
    expect(other.server).toBe(0);
  });

  it('kontroluje dva dopady podání a jediný dopad v každé další výměně', () => {
    expect(serveBounce(0, 0, 0)).toBe('own-half');
    expect(serveBounce(0, 1, 1)).toBe('opponent-half');
    expect(serveBounce(0, 0, 1)).toBe('fault');
    expect(serveBounce(1, 1, 1)).toBe('fault');
    expect(rallyBounce(0, 1, 1)).toBe('valid');
    expect(rallyBounce(0, 1, 0)).toBe('short');
    expect(rallyBounce(0, 2, 1)).toBe('second-bounce');
  });

  it('hra končí od 11 bodů až s náskokem dvou a zápas na dvě vítězné hry', () => {
    let score = { ...newMatchScore(), points: [10, 10] as [number, number] };
    score = awardPoint(score, 0);
    expect(score.games).toEqual([0, 0]);
    score = awardPoint(score, 0);
    expect(score.games).toEqual([1, 0]);
    for (let game = 0; game < 1; game++) for (let point = 0; point < 11; point++) score = awardPoint(score, 0);
    expect(score).toMatchObject({ games: [2, 0], over: true, winner: 0 });
  });

  it('úder dává míčku rychlost, topspin a první odraz na soupeřově polovině', () => {
    const struck = strikeBall({ ...readyBall(0), x: 0, y: 0.82, z: 0.58, lastBounceSide: 0, bouncesSinceHit: 1 }, 0, -0.5, 0.6, 0.8);
    expect(struck.lastHitter).toBe(0);
    expect(struck.spinX).toBeLessThan(0);
    expect(Math.hypot(struck.vx, struck.vz)).toBeGreaterThan(2.8);
    let ball = struck;
    let bounceSide: number | null = null;
    for (let i = 0; i < 80 && bounceSide === null; i++) {
      const step = advanceBall(ball, 1 / 60);
      ball = step.ball;
      const bounce = step.events.find(e => e.type === 'bounce');
      if (bounce?.type === 'bounce') bounceSide = bounce.side;
    }
    expect(bounceSide).toBe(1);
    expect(ball.y).toBeCloseTo(TABLE_TENNIS.height + TABLE_TENNIS.ballDiameter / 2, 5);
    expect(ball.bouncesSinceHit).toBe(1);
  });

  it('má síťovou chybu, tabulkový odraz i konec mimo desku', () => {
    const blocked = advanceBall({ ...readyBall(0), x: 0, y: 0.8, z: 0.02, vx: 0, vy: 0, vz: -1, lastHitter: 0 }, 0.04);
    expect(blocked.events.some(e => e.type === 'net')).toBe(true);
    const out = advanceBall({ ...readyBall(0), x: 0.7, y: 0.9, z: 0.2, vx: 3, vy: 0, vz: 0 }, 0.2);
    expect(out.events.some(e => e.type === 'out')).toBe(true);
  });

  it('rozlišuje lehkou, střední a těžkou AI a blokuje déšť i tmu bez svítidla', () => {
    expect(AI_SKILL.easy.reaction).toBeGreaterThan(AI_SKILL.medium.reaction);
    expect(AI_SKILL.medium.reaction).toBeGreaterThan(AI_SKILL.hard.reaction);
    expect(AI_SKILL.easy.error).toBeGreaterThan(AI_SKILL.hard.error);
    expect(tableTennisPlayable({ rain: 0, night: 0, lit: false })).toBe(true);
    expect(tableTennisPlayable({ rain: 0.2, night: 0, lit: true })).toBe(false);
    expect(tableTennisPlayable({ rain: 0, wet: 0.3, night: 0, lit: true })).toBe(false);
    expect(tableTennisPlayable({ rain: 0, night: 0.8, lit: false })).toBe(false);
    expect(tableTennisPlayable({ rain: 0, night: 0.8, lit: true })).toBe(true);
  });
});
