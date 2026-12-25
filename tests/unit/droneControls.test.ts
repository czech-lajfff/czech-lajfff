import { expect, it } from 'vitest';
import { droneControls } from '../../src/vehicles/droneControls';

it('převede logické akce ovládání dronu na pohyb a povely', () => {
  const held = new Set(['KeyW', 'KeyA', 'Space', 'KeyE']);
  const pressed = new Set(['Escape', 'KeyR']);
  const result = droneControls({ value: key => held.has(key) ? 1 : 0, pressed: key => pressed.has(key) }, { x: 2, y: 0, z: 1 });
  expect(result).toEqual({ input: { forward: 1, right: -1, vertical: 1, yaw: 1, wind: { x: 2, y: 0, z: 1 } }, command: 'land' });
});

it('G vrací dron domů a přistání má přednost', () => {
  const wind = { x: 0, y: 0, z: 0 };
  expect(droneControls({ value: () => 0, pressed: key => key === 'KeyG' }, wind).command).toBe('return');
  expect(droneControls({ value: () => 0, pressed: () => true }, wind).command).toBe('land');
});

it('Escape není letový povel', () => {
  const controls = droneControls({ value: () => 0, pressed: key => key === 'Escape' }, { x: 0, y: 0, z: 0 });
  expect(controls.command).toBe('none');
});
