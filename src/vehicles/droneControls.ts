import type { DroneInput, DroneVector } from './droneModel';

/** Logical actions are already translated from the player's configured keyboard bindings by Input. */
export interface DroneControlsSource {
  value(action: string): number;
  pressed(action: string): boolean;
}
export interface DroneControlsFrame { input: DroneInput; command: 'none' | 'return' | 'land' }

export function droneControls(source: DroneControlsSource, wind: DroneVector): DroneControlsFrame {
  return {
    input: {
      forward: source.value('KeyW') - source.value('KeyS'),
      right: source.value('KeyD') - source.value('KeyA'),
      vertical: source.value('Space') - source.value('ShiftLeft'),
      yaw: source.value('KeyE') - source.value('KeyQ'),
      wind,
    },
    command: source.pressed('KeyR') ? 'land' : source.pressed('KeyG') ? 'return' : 'none',
  };
}
