import { expect, it } from 'vitest';
import { SportSession } from '../../src/sports/SportSession';
import type { SportRoute } from '../../src/missions/sportRun';

it('uzavře měřený pokus jednou, vrátí výsledek a uloží jen již bankované BMX body', () => {
  const player = { pos: { x: 0, y: 0.5, z: 0 }, godMode: false };
  const source = { simTime: 0, canTravel: true, player };
  const sport = new SportSession(source);
  const route: SportRoute = {
    id: 'bmx-test', discipline: 'bmx', maxStep: 4,
    gates: [{ a: { x: 2, z: 1 }, b: { x: 2, z: -1 }, minY: 0, maxY: 2 }],
  };
  expect(sport.start(route)).toBe(true);
  sport.trick('bmx_barspin', 120);
  sport.land(true);
  expect(sport.update()).toBeNull();
  source.simTime = 0.6; player.pos.x = 3;
  const result = sport.update();
  expect(result).toMatchObject({ routeId: 'bmx-test', discipline: 'bmx', score: 120 });
  expect(result!.seconds).toBeCloseTo(0.4);
  expect(sport.update()).toBeNull();
  expect(sport.serialize().routeTimes['bmx-test']).toBeCloseTo(0.4);
  expect(sport.serialize().disciplineScores.bmx).toBe(120);
});

it('times a dynamic activity in simulation time and keeps only the best successful result', () => {
  const player = { pos: { x: 0, y: 0, z: 0 }, godMode: false };
  const source = { simTime: 50, canTravel: true, player };
  const sport = new SportSession(source);
  expect(sport.startTimer('honicka-letna-catch', 'honicka-catch')).toBe(true);
  expect(sport.active).toBe(true);
  source.simTime = 61.25;
  const result = sport.finishTimer(1);
  expect(result).toEqual({ routeId: 'honicka-letna-catch', discipline: 'honicka-catch', seconds: 11.25, score: 1 });
  expect(sport.finishTimer(1)).toBeNull();
  expect(sport.serialize()).toEqual({ routeTimes: { 'honicka-letna-catch': 11.25 }, disciplineScores: { 'honicka-catch': 1 }, routeGhosts: {} });
  source.simTime = 70;
  expect(sport.startTimer('honicka-letna-catch', 'honicka-catch')).toBe(true);
  source.simTime = 88;
  expect(sport.finishTimer(0)?.seconds).toBe(18);
  expect(sport.serialize().routeTimes['honicka-letna-catch']).toBe(11.25);
});

it('rejects timed activity start and finish in an ineligible mode', () => {
  const player = { pos: { x: 0, y: 0, z: 0 }, godMode: true };
  const source = { simTime: 1, canTravel: true, player };
  const sport = new SportSession(source);
  expect(sport.startTimer('honicka-kampa-escape', 'honicka-escape')).toBe(false);
  player.godMode = false;
  expect(sport.startTimer('honicka-kampa-escape', 'honicka-escape')).toBe(true);
  source.simTime = 3;
  source.canTravel = false;
  expect(sport.finishTimer(1)).toBeNull();
  expect(sport.serialize().routeTimes).toEqual({});
});
