import { expect, it, vi } from 'vitest';
import { BallSports } from '../../src/sports/ball/BallSports';
import { StreetChase } from '../../src/sports/StreetChase';
import { WaterSports } from '../../src/sports/WaterSports';

const match = vi.hoisted(() => ({ start: vi.fn(() => ({})) }));
vi.mock('../../src/sports/ball/BallMatch', () => ({ BallMatch: match }));

it('závod v plavání skončí po vylezení z vody, krátké vynoření ho neukončí', () => {
  const session = { current: { state: 'active' }, cancel: vi.fn() };
  const player = { swimming: false };
  const water = {
    race: { elapsed: 0, dry: 0, level: 0, opponents: [] }, session, openNow: true, visual: null,
    ctx: { player, canTravel: true, hud: { setMission: vi.fn(), notify: vi.fn() } },
  };
  const step = (dt: number) => (WaterSports.prototype as unknown as { updateRace(dt: number): void }).updateRace.call(water, dt);
  step(2);
  player.swimming = true;
  step(2);
  player.swimming = false;
  step(2);
  expect(session.cancel).not.toHaveBeenCalled();
  step(2);
  expect(session.cancel).toHaveBeenCalledOnce();
  expect(water.race).toBeNull();
});

it('honička skončí, když časomíru zruší telefon', () => {
  const chase = { state: {}, ctx: { canTravel: true, player: { mode: 'foot' }, sport: { active: false } }, cancel: vi.fn(), tick: vi.fn() };
  StreetChase.prototype.update.call(chase as unknown as StreetChase, 0.1);
  expect(chase.cancel).toHaveBeenCalledWith(false);
  expect(chase.tick).not.toHaveBeenCalled();
});

it.each([
  ['hráč zůstal', 0, false, true],
  ['hráč odešel', 30, false, false],
  ['hráč začal jinou činnost', 0, true, false],
])('zápas po stažení modulu: %s', async (_name, walked, busy, starts) => {
  match.start.mockClear();
  const pos = { x: 0, z: 0 }, sport = { active: false };
  let loaded!: () => void;
  const balls = new BallSports({
    world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {} },
    physics: { loadAfterFrame: () => new Promise<void>((done) => { loaded = done; }) },
    canTravel: true, player: { pos }, sport, hud: { notify: vi.fn() },
  } as never, () => ({}) as never, () => ({}) as never);
  vi.spyOn(balls.pitches, 'has').mockReturnValue(true);
  const result = balls.start({} as never, {} as never);
  pos.x = walked;
  sport.active = busy;
  loaded();
  expect(await result).toBe(starts);
  expect(match.start).toHaveBeenCalledTimes(starts ? 1 : 0);
});
