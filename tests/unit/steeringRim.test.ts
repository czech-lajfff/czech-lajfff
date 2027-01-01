// Ruce řidiče sedí na volantu kabiny Ultra: poloměr a sklon pro pózu odpovídají skutečné síti věnce.
import { describe, expect, it } from 'vitest';
import { rimPoint } from '../../src/player/avatarPose';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { carShell } from '../../src/vehicles/ultra/carShell';
import { INNER, MAT } from '../../src/vehicles/ultra/parts';
import { STEER_RATIO, steeringRim } from '../../src/vehicles/ultra/steeringRim';

describe('věnec volantu', () => {
  // Karoserie Ultra se staví mimo časovou mez testu, ten měří jen polohu rukou.
  for (const [body, g] of (['sedan', 'coupe', 'van', 'ambulance', 'fire'] as const).map(b => [b, carShell(BODY_SPECS[b]).steering!] as const)) it(`${body}: ruce leží na věnci`, () => {
    const pos = g.getAttribute('position'), mat = g.getAttribute('aInfo'), hub = BODY_SPECS[body].cockpit.wheel;
    for (const turn of [0, 0.6, -0.6]) for (const side of [0, 1]) {
      const [x, y, z] = rimPoint(steeringRim(body, turn / STEER_RATIO), side);
      let near = Infinity;
      for (let i = 0; i < pos.count; i++) if (mat.getX(i) % INNER === MAT.WHEEL_WRAP) near = Math.min(near, Math.hypot(pos.getX(i) - hub[0] - x, pos.getY(i) - hub[1] - y, pos.getZ(i) - hub[2] - z));
      expect(near).toBeLessThan(0.024); // bod leží uvnitř věnce silného 3,1 cm
      if (turn) expect(Math.sign(y)).toBe(side ? Math.sign(turn) : -Math.sign(turn)); // doleva: levá ruka dolů
    }
  });
});
