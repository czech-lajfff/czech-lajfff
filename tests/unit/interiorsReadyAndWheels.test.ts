import { describe, expect, it, vi } from 'vitest';
import { Interiors } from '../../src/interiors/Interiors';
import { CarWheels } from '../../src/physics/car/CarWheels';
import { carFromSpec } from '../../src/physics/car/carFromSpec';
import { CAR_SPECS } from '../../src/vehicles/carSpecs';
import type { GameCtx } from '../../src/core/ctx';

describe('Interiors.enterWithBuilder ošetření selhání prepare()', () => {
  it('při chybě stavby interiéru nevznikne neošetřené odmítnutí promise a entering se vrátí na false', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const notify = vi.fn();
      let fadeTask: Promise<void> | undefined;
      const ctx = {
        player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 }, heading: 0, avatar: { root: {} } },
        time: { hours: 12 },
        hud: { notify },
        fade: (fn: () => Promise<void>) => {
          // Zrcadlí větev `if (this.fading) return cb()` v Game.fade, kde se `ready` neposlouchá.
          fadeTask = Promise.resolve().then(fn);
          return fadeTask;
        },
      } as unknown as GameCtx;
      const rooms = new Interiors(ctx);
      rooms.custom.set('broken', () => Promise.reject(new Error('chunk failed')));
      rooms.enter('broken', 'Rozbitý', 0, 0, 1);
      await fadeTask;
      await new Promise((r) => setTimeout(r, 20));
      expect(rooms.busy).toBe(false);
      expect(notify).toHaveBeenCalled();
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('CarWheels ochrana před NaN při rovnoběžné normále', () => {
  it('když je směr kola rovnoběžný s normálou země, nepošle NaN do impulzů tělesa', () => {
    const impulses: { x: number; y: number; z: number }[] = [];
    const body = {
      translation: () => ({ x: 0, y: 1, z: 0 }),
      rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
      linvel: () => ({ x: 0, y: 0, z: 0 }),
      angvel: () => ({ x: 0, y: 0, z: 0 }),
      applyImpulse: (v: { x: number; y: number; z: number }) => impulses.push(v),
      applyTorqueImpulse: (v: { x: number; y: number; z: number }) => impulses.push(v),
      applyImpulseAtPoint: (v: { x: number; y: number; z: number }) => impulses.push(v),
    };
    const model = carFromSpec(CAR_SPECS.car, 0);
    // Normála přesně podél +Z (rovnoběžná s dopředným směrem kola při natočení w = 1, steer = 0)
    const wheels = new CarWheels(model, body as never, (_x, _y, _z, _ux, _uy, _uz, _max, out) => {
      out.dist = 0.5; out.nx = 0; out.ny = 0; out.nz = 1; out.grip = { peak: 1, slide: 0.8 };
      return true;
    });
    for (const w of wheels.wheels) { w.slip = 0.7; w.angle = 0.4; }
    wheels.step({ pedal: 1, handbrake: false, steer: 0, device: 'keys' }, 1 / 60);
    expect(impulses.length).toBeGreaterThan(0);
    for (const v of impulses) {
      expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)).toBe(true);
    }
    for (const w of wheels.wheels) {
      expect(w.slip).toBe(0);
      expect(w.angle).toBe(0);
    }
  });
});
