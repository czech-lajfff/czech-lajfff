import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { LandmarkQueue, PLACE_TRAVEL_R, type PendingLandmark } from '../../src/world/landmarkQueue';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** `Game.frame` po první čtení kláves (běží dřív než fyzika i vykreslení) s památkou zařazenou u hráče */
function frameWithQueued(state: { stalled: boolean; outdoors: boolean; paused?: boolean }) {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelectorAll: () => [], querySelector: () => null }));
  const built: string[] = [];
  const world = { isAreaLoaded: () => true };
  const pending: PendingLandmark<typeof world>[] = [
    { x: 50, z: 0, run: () => built.push('u hráče') }, { x: 2000, z: 0, run: () => built.push('daleko') },
  ];
  const queue = new LandmarkQueue(pending);
  queue.collect(world);
  const game = {
    input: { pressed: () => false, endFrame() {} }, syncTouch() {}, loretaBells: {}, floodScenario: {},
    god: { frame: () => true }, reveal() {}, peds: { chat: { hide() {} } },
    paused: state.paused ?? false, outdoors: state.outdoors, landmarksStalled: state.stalled, player: { pos: { x: 0, z: 0 } },
    landmarks: { placeNear: (x: number, z: number) => queue.runNear(x, z, PLACE_TRAVEL_R) }, lastFrameAt: 0,
  };
  Game.prototype['frame'].call(game as unknown as Game, 100, 0.05);
  return { built, queue, game };
}

describe('fronta památek po přerušení', () => {
  it('po návratu z pauzy postaví památku u hráče dřív, než snímek pokračuje', () => {
    const { built, queue, game } = frameWithQueued({ stalled: true, outdoors: true, paused: true });
    expect(built).toEqual(['u hráče']);
    expect(queue.size).toBe(1);
    expect(game.landmarksStalled).toBe(true);
  });

  it('po výstupu z interiéru ji postaví také, uvnitř ji nechá ve frontě', () => {
    expect(frameWithQueued({ stalled: true, outdoors: false }).built).toEqual([]);
    expect(frameWithQueued({ stalled: true, outdoors: true }).built).toEqual(['u hráče']);
  });

  it('za běžné jízdy nechá stavbu rozpočtu snímku', () => {
    expect(frameWithQueued({ stalled: false, outdoors: true }).built).toEqual([]);
  });

  it.each([[true, ['u hráče']], [false, []]] as const)('památku zařazenou streamováním v prvním snímku po návratu (%s) postaví před fyzikou', (stalled, expected) => {
    vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelectorAll: () => [], querySelector: () => null }));
    const built: string[] = [];
    const world = { isAreaLoaded: () => true };
    const pending: PendingLandmark<typeof world>[] = [];
    const queue = new LandmarkQueue(pending);
    const nothing = { update() {} };
    const game = {
      input: { pressed: () => false, endFrame() {}, discardLook() {} }, syncTouch() {}, loretaBells: {}, floodScenario: {},
      god: { frame: () => false }, photoMode: {}, vehicles: { setGuestView() {} }, paused: false, manualFrames: true,
      outdoors: true, landmarksStalled: stalled, player: { pos: { x: 0, z: 0 } }, lastFrameAt: 0, simTime: 0, simWaits: [],
      handleGlobalKeys() {}, activeRules: {}, time: { update() {} }, director: {}, hud: { holdWanted() {} }, custody: {},
      locks: nothing, interiors: {}, metro: {}, castleGuard: nothing, beerGardens: nothing, riverBeach: nothing,
      // dlaždice, kterou streamování právě doplnilo, zařadí památku
      world: { update() { pending.push({ x: 40, z: 0, run: () => built.push('u hráče') }); queue.collect(world); } },
      landmarks: { placeNear: (x: number, z: number) => queue.runNear(x, z, PLACE_TRAVEL_R) },
      pendingIprTops: new Map(), baseCpu: 5, framePeriod: 16.7,
      // hned za streamováním, dřív než cokoli z fyziky
      updateDetail() { throw new Error('dál už ne'); },
    };
    expect(() => Game.prototype['frame'].call(game as unknown as Game, 100, 0.05)).toThrow('dál už ne');
    expect(built).toEqual(expected);
  });
});
