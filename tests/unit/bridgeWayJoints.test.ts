import { beforeAll, describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { builtSolidParapets } from '../lib/solid-parapets';

describe('napojení cest na Barrandovském mostě', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  let collision: Collision;

  beforeAll(async () => {
    world = await builtSolidParapets();
    collision = new Collision(world.terrain, world.bridges, [], [], []);
  }, 300_000);

  // [x, z ve vnějším klínu lomu, výška horní desky, směr napříč klínem]
  it.each([
    ['73227632 → 983827589', -1058.9, 5304, 14.2, -0.35, -0.94],
    ['983827589 → 26167731', -1065.3, 5273.2, 15.8, -0.29, -0.96],
  ])('klín %s kryje horní deska a chodec ani auto jím nepropadnou', (_, x, z, height, ux, uz) => {
    expect(world.bridges.deckAt(x, z, height + 0.5)).toBeCloseTo(height, 0);
    for (const radius of [0.3, 0.9]) {
      let px = x - ux * 1.5, pz = z - uz * 1.5, y = world.bridges.deckAt(px, pz, height + 0.5)!;
      for (let k = 0; k < 30; k++) {
        const hit = collision.resolve(px + ux * 0.1, pz + uz * 0.1, radius, y + 0.35, 1.4);
        px = hit.x; pz = hit.z;
        const ground = collision.groundAt(px, pz, y + 0.5).y;
        expect(y - ground).toBeLessThan(0.6);
        y = ground;
      }
    }
  });

  it('zábrana v napojení cest 73227632 a 983827589 nemá mezeru pro chodce', () => {
    for (let shift = -2; shift <= 0; shift += 0.25) {
      // z vozovky šikmo ven přes lom, stejně jako chodec, který mezerou prošel
      let px = -1059.4 - 0.35 * shift, pz = 5304.7 - 0.9 * shift, y = world.bridges.deckAt(px, pz, 14.6)!;
      const dx = -1061.1 - px, dz = 5304.65 - pz, length = Math.hypot(dx, dz);
      for (let k = 0; k < 60; k++) {
        const hit = collision.resolve(px + dx / length * 0.1, pz + dz / length * 0.1, 0.3, y + 0.35, 1.4);
        px = hit.x; pz = hit.z;
        const ground = collision.groundAt(px, pz, y + 0.5).y;
        expect(y - ground).toBeLessThan(0.6);
        y = ground;
      }
    }
  });

  it('klín u sjezdu 983827578 je uzavřený a chodec ani auto jím nepropadnou', () => {
    for (const radius of [0.3, 0.9]) for (let start = -1054; start <= -1049; start += 0.5) {
      // z jihu, od napojení sjezdu, do všech směrů k severu
      for (let angle = -150; angle <= -30; angle += 10) {
        let px = start, pz = 5357.5, y = 9.1;
        const ux = Math.cos(angle * Math.PI / 180), uz = Math.sin(angle * Math.PI / 180);
        for (let k = 0; k < 80; k++) {
          const hit = collision.resolve(px + ux * 0.1, pz + uz * 0.1, radius, y + 0.35, 1.4);
          px = hit.x; pz = hit.z;
          const ground = collision.groundAt(px, pz, y + 0.5).y;
          expect(y - ground, `${radius} ${start} ${angle} u ${px.toFixed(1)}, ${pz.toFixed(1)}`).toBeLessThan(0.6);
          y = ground;
        }
      }
    }
  });

  it('okraj mostovky 26226911 pod horní deskou zastaví chodce i auto', () => {
    // od z 5283 jižněji se svodidlo pod horní desku vejde, severněji je jen kolize
    for (let z = 5270; z <= 5311; z += 1) {
      const a = z < 5274.5 ? [-1078.1, 5262.3, 15.7, -1074.6, 5274.5, 14.3]
        : z < 5287.6 ? [-1074.6, 5274.5, 14.3, -1070.5, 5287.6, 12.6] : [-1070.5, 5287.6, 12.6, -1060.5, 5314.6, 9.1];
      const [ax, az, ha, bx, bz, hb] = a;
      const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;
      const t = (z + ux * 8.75 - az) / (bz - az), x = ax + (bx - ax) * t + uz * 8.75, height = ha + (hb - ha) * t;
      for (const radius of [0.3, 0.9]) {
        let px = x - uz * 2.5, pz = z + ux * 2.5, y = world.bridges.deckAt(px, pz, height + 0.5)!;
        for (let k = 0; k < 40; k++) {
          const hit = collision.resolve(px + uz * 0.1, pz - ux * 0.1, radius, y + 0.35, 1.4);
          px = hit.x; pz = hit.z;
          const ground = collision.groundAt(px, pz, y).y;
          expect(y - ground, `${radius} u z ${z}`).toBeLessThan(0.6);
          y = ground;
        }
      }
    }
  });
});
