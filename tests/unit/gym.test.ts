import type { GameCtx, Interaction } from '../../src/core/ctx';
import { GameTime } from '../../src/core/GameTime';
import { offerOpeningDoor } from '../../src/activities/openingDoors';
import type { Interiors } from '../../src/interiors/Interiors';
import { it, expect, vi } from 'vitest';
import { bagImpact, interval,onBeat } from '../../src/interiors/gym';
import { trainSet } from '../../src/player/fitness';
import { sanitizeSkills } from '../../src/player/skills';
import { exerciseEnergy } from '../../src/player/energy';
import { openingStatus } from '../../src/activities/openingHours';

it('lapy střídají rytmus, ukvapený úder neplatí', () => {
  expect(interval('pads',1)).toBeLessThan(interval('pads',0));
  expect(onBeat(.01,interval('bag',0))).toBe(false);
  expect(onBeat(1.34,interval('bag',0))).toBe(true);
  expect(bagImpact(1.2,1)).toBeGreaterThan(bagImpact(.96,1));
  expect(bagImpact(1.2,10)).toBeGreaterThan(bagImpact(1.2,1));
});
it('počítá jen čas příslušného tréninku a chrání staré savy a božský režim', () => {
  const start = sanitizeSkills({ fitness:42, strength:Infinity });
  expect(trainSet(start,true,2,false,1)).toMatchObject({ fitness:46,strength:10,boxing:0 });
  expect(trainSet(start,false,1,false,1)).toMatchObject({ fitness:44,strength:2,boxing:5 });
  expect(trainSet(start,false,2,true,1)).toEqual(start);
  expect(exerciseEnergy(50,90,10)).toBeGreaterThan(exerciseEnergy(50,90,1));
  expect(exerciseEnergy(.1,90,1)).toBe(0);
});

it('série ani načtení uložené série neobnoví rezervu adaptace', () => {
  const s = sanitizeSkills({ fitness:10000, decayAt:691200001, recoveredAt:86400001 });
  const result = sanitizeSkills(JSON.parse(JSON.stringify(trainSet(s, true, 2, false, 1))));
  expect(result).toMatchObject({ fitness:10000, strength:10, decayAt:691200001, recoveredAt:86400001 });
});

it('u dveří účtuje až po úspěšném vstupu, při odmítnutí nebo bez peněz neúčtuje', () => {
  const pos = { x: 1, y: 2, z: 0 };
  const canSpend = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  const spend = vi.fn().mockReturnValue(true);
  let confirm!: () => void;
  const ctx = {
    player: { pos, heading: 0 }, time: new GameTime(36000), canTravel: true,
    economy: { canSpend, spend }, hud: { notify: vi.fn() },
    offerInteraction(i: Interaction) { confirm = i.action; },
  } as unknown as GameCtx;
  const enter = vi.fn();
  const rooms = { enter, custom: new Map() } as unknown as Interiors;
  offerOpeningDoor(ctx, rooms, { type: 'gym', x: 0, z: 0, seed: 1, tile: '0,0', name: null }, 'Gym', 1);
  pos.x = 5;
  confirm();
  expect(canSpend).not.toHaveBeenCalled();
  expect(spend).not.toHaveBeenCalled();
  pos.x = 1;
  confirm();
  expect(canSpend).toHaveBeenCalledWith(200);
  expect(spend).not.toHaveBeenCalled();
  expect(enter).not.toHaveBeenCalled();
  confirm();
  expect(enter).toHaveBeenCalledOnce();
  expect(spend).not.toHaveBeenCalled();
  const arrival = enter.mock.calls[0][6];
  expect(arrival.visit.from).toMatchObject({ x: 1, z: 0, heightHint: 2 });
  arrival.afterEnter();
  expect(spend).toHaveBeenCalledTimes(1);
  expect(spend).toHaveBeenLastCalledWith(200, 'Gym', true);
});

it('tréninkový klub má běžný pražský ranní a víkendový provoz', () => {
  const weekday = { y:2026, m:12, d:18, wd:5 };
  expect(openingStatus('boxing', weekday, 5*3600).open).toBe(false);
  expect(openingStatus('boxing', weekday, 6*3600).open).toBe(true);
  expect(openingStatus('boxing', weekday, 22*3600).open).toBe(false);
  const saturday = { y:2026, m:12, d:19, wd:6 };
  expect(openingStatus('gym', saturday, 7*3600).open).toBe(false);
  expect(openingStatus('gym', saturday, 8*3600).open).toBe(true);
});

it('sparing počítá zásah v polovině úderu a odmítá předčasný druhý úder', async () => {
  const { Interiors } = await import('../../src/interiors/Interiors');
  const { newBout, BOXING_PUNCH_SECONDS } = await import('../../src/interiors/boxingLogic');
  const audio = vi.fn();
  const avatar = { animateBoxing: vi.fn() };
  const player = { pos: { x: 0, z: 0 }, heading: 0, skills: { boxing: 0 }, stamina: 1, avatar };
  const room = Object.create(Interiors.prototype) as any;
  Object.assign(room, { ctx: { player, audio: { boxingHit: audio }, input: { isDown: () => false, axis: () => 0 } },
    boxingTime: 1000, boutMoveUntil: 0, boutWorkSeconds: 0, bout: newBout(), opponentOpen: 'head',
    boxingActors: { opponent: { root: { position: { x: 0, z: 1 } } } } });
  room.performPunch('jab');
  room.pendingOpponentHit = { at: 1130, move: 'jab' };
  room.performPunch('jab');
  expect(room.bout.clean).toBe(0);
  expect(audio).not.toHaveBeenCalled();
  room.boxingTime += BOXING_PUNCH_SECONDS * 500;
  room.resolveBoxingHits();
  expect(room.bout.clean).toBe(1);
  expect(room.pendingOpponentHit).toBeNull();
  expect(room.bout.opponentPoints).toBe(0);
  expect(audio).toHaveBeenCalledTimes(1);
  room.performPunch('jab');
  expect(room.bout.clean).toBe(1);
  room.boxingTime += BOXING_PUNCH_SECONDS * 500 + 1;
  room.boxingActors.opponent.root.position.z = 1;
  room.performPunch('jab');
  expect(room.bout.clean).toBe(1);
  room.boxingTime += BOXING_PUNCH_SECONDS * 500;
  room.resolveBoxingHits();
  expect(room.bout.clean).toBe(2);
  expect(audio).toHaveBeenCalledTimes(2);
});

it('poslední zásah na pytli nebo lapách nechá sérii běžet do konce úderu', async () => {
  const { Interiors } = await import('../../src/interiors/Interiors');
  for (const station of ['bag', 'pads']) {
    const set = { hits: 0 }, gloves = vi.fn(), notify = vi.fn();
    const room = Object.create(Interiors.prototype) as any;
    Object.assign(room, { boxingTime: 130, boutMoveUntil: 260, set, current: { type: 'boxing' },
      ctx: { player: { skills: { strength: 0 }, avatar: { setBoxingGloves: gloves } }, audio: { boxingHit: vi.fn() }, hud: { notify } },
      pendingTrainingHit: { at: 130, station, seconds: 1, equipment: null, set, finish: true } });
    room.resolveBoxingHits(); room.finishTraining();
    expect(room.set).toBe(set); expect(gloves).not.toHaveBeenCalled();
    room.boxingTime = 260; room.finishTraining();
    expect(room.set).toBeNull(); expect(gloves).toHaveBeenCalledOnce();
  }
});

it('nový sparing zahodí předchozí ústup soupeře', async () => {
  const { Interiors } = await import('../../src/interiors/Interiors');
  const room = Object.create(Interiors.prototype) as any;
  const pos = () => ({ set: vi.fn() });
  const avatar = { root: { position: { y: 0 } }, setBoxingGloves: vi.fn(), setBoxingHeadguard: vi.fn() };
  const opponent = { root: { position: pos(), rotation: {} }, setBoxingGloves: vi.fn(), setBoxingHeadguard: vi.fn() };
  Object.assign(room, { current: { type: 'boxing' }, opponentRetreat: { x: 1, z: 0, remaining: 1 }, boxingActors: { opponent },
    ctx: { player: { godMode: false, pos: pos(), avatar, sync: vi.fn() }, rig: { firstPerson: false, target: { copy: vi.fn() } }, audio: { boxingGong: vi.fn() }, hud: { notify: vi.fn() } } });
  room.startBout(); expect(room.opponentRetreat).toBeNull();
});

it('konec kola počká na dokončení hráčova úderu', async () => {
  const { Interiors } = await import('../../src/interiors/Interiors');
  const { newBout } = await import('../../src/interiors/boxingLogic');
  const room = Object.create(Interiors.prototype) as any;
  const state = { ...newBout(), remaining: .01 };
  Object.assign(room, { bout: state, boxingActors: {}, boxingTime: 100, boutMoveUntil: 200, pendingOpponentHit: null,
    ctx: { player: { stamina: 1, skills: { fitness: 0 } } } });
  room.updateBout(.02); expect(room.bout).toBe(state);
});
