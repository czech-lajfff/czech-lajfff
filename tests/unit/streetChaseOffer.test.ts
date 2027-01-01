import { Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import type { GameCtx, Interaction } from '../../src/core/ctx';
import { StreetChase } from '../../src/sports/StreetChase';

it('Říční: na cestě vyhraje restaurace vzdálená dva metry, bez dveří zůstane honička', () => {
  const offers: Interaction[] = [], enter = vi.fn(), dialog = vi.fn();
  const pos = { x: -961.65, z: 670.84 };
  const game = {
    scene: new Scene(), canTravel: true, player: { mode: 'foot', onGround: true, pos },
    started: true, paused: false, touchContext: Game.prototype['touchContext'],
    world: { version: 1 }, peds: { walkVersion: 1, walkPathsNear: () => [{ p: [pos.x, 665, pos.x, 680] }] },
    offers, offerInteraction: (o: Interaction) => offers.push(o), offerKeys: {}, offerButtons: {},
    input: { touchMode: true, pressed: (key: string) => key === 'KeyE' }, hud: { setPrompt: vi.fn(), dialog },
    autoWatch: {}, missions: {}, photo: {}, cellExercise: {}, winterPark: {}, vehicles: {}, inspector: {}, places: {}, sledding: {}, sport: {}, landmarks: { market: null },
  };
  const chase = new StreetChase(game as unknown as GameCtx);
  const press = () => Game.prototype['resolveInteractions'].call(game as unknown as Game);
  chase.update(0);
  expect(offers).toHaveLength(1);
  offers.push({ key: 'KeyE', dist: 2, label: 'Restaurace', action: enter });
  press();
  offers.reverse();
  press();
  expect(enter).toHaveBeenCalledTimes(2);
  expect(dialog).not.toHaveBeenCalled();
  offers.shift();
  press();
  expect(dialog).toHaveBeenCalledOnce();
  chase.dispose();
});
