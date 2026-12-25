import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { BMX } from '../../src/player/BMX';
import type { SportSession } from '../../src/sports/SportSession';
import { PUMP_TRACK } from '../../src/world/bmxCourse';
import { anchor } from '../../src/world/skatepark';

/** mokrý skatepark: vyřízené nasednutí se pozná podle hlášky */
function park() {
  const notes: string[] = [], keys = new Set<string>();
  const player = { pos: { x: anchor![0] + PUMP_TRACK.x, y: 0, z: anchor![1] + PUMP_TRACK.z }, mode: 'foot', onGround: false, swimming: false, skating: false, godMode: false, ragdollActive: false };
  const input = { uiOpen: false, pressed: (code: string) => keys.has(code) };
  const ctx = { canTravel: true, player, input, hud: { notify: (s: string) => notes.push(s) }, collision: {} } as unknown as GameCtx;
  const bmx = new BMX(ctx, { active: false } as unknown as SportSession, () => ({ hour: 12, rain: 1, wet: 0.8, snow: 0, snowCover: 0, fog: 0 }));
  const step = (dt: number, key = false) => { if (key) keys.add('KeyN'); bmx.update(dt); keys.clear(); };
  return { notes, player, input, step };
}

describe('BMX: nasednutí', () => {
  it('jediný stisk ve vzduchu počká na dopad a vyřídí se právě jednou', () => {
    const { notes, player, step } = park();
    step(0.05, true); step(0.05);
    expect(notes).toHaveLength(0);
    player.onGround = true;
    for (let i = 0; i < 5; i++) step(0.05);
    expect(notes).toHaveLength(1);
  });

  it('starý stisk po dlouhém pádu ani po otevření nabídky neplatí', () => {
    for (const cancel of ['time', 'ui'] as const) {
      const { notes, player, input, step } = park();
      step(0.05, true);
      if (cancel === 'time') for (let i = 0; i < 20; i++) step(0.05); else { input.uiOpen = true; step(0.05); input.uiOpen = false; }
      player.onGround = true; step(0.05);
      expect(notes).toHaveLength(0);
    }
  });
});
