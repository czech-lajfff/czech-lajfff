import { describe, expect, it } from 'vitest';
import { cornerTurn, impactVelocity, pairImpactVelocity, resolveCapsule, separateCapsules, sweepCapsule,
  type CollisionSegment, type VehicleCapsule, type VehiclePose } from '../../src/vehicles/vehicleCollision';

const wall = (ax: number, az: number, bx: number, bz: number, base = 0, top = 4): CollisionSegment => ({ ax, az, bx, bz, base, top });
const car: VehicleCapsule = { x: 0, z: 0, heading: 0, halfLength: 1.4, radius: 0.9, base: 0.1, height: 1.8, mass: 1300 };

describe('kolize vozidel bez vykreslovací knihovny', () => {
  it('chrání příď i záď podle délky kapsle a ne jen střed vozu', () => {
    const result = resolveCapsule({ ...car, z: 0 }, [wall(-4, 2.2, 4, 2.2)]);
    expect(result.hit).toBe(true);
    expect(result.z + car.halfLength + car.radius).toBeLessThanOrEqual(2.203);
  });

  it('počítá boční obrys i po otočení vozidla', () => {
    const result = resolveCapsule({ ...car, heading: Math.PI / 2 }, [wall(0.82, -4, 0.82, 4)]);
    expect(result.hit).toBe(true);
    expect(result.x + car.halfLength + car.radius).toBeLessThanOrEqual(0.823);
  });

  it('neprořízne šikmou zeď ani roh domu při změně směru', () => {
    const angle = Math.PI / 5, length = 8, dx = Math.cos(angle) * length / 2, dz = Math.sin(angle) * length / 2;
    const angled = wall(-dx, 2.4 - dz, dx, 2.4 + dz);
    const corner = [wall(-3, 2.4, 0.7, 2.4), wall(0.7, 2.4, 0.7, 6)];
    const hitAngle = resolveCapsule({ ...car, z: 1.1 }, [angled]);
    const hitCorner = resolveCapsule({ ...car, x: -0.3, z: 1.1, heading: 0.18 }, corner);
    expect(hitAngle.hit).toBe(true);
    expect(hitCorner.hit).toBe(true);
    expect(resolveCapsule({ ...car, ...hitAngle }, [angled]).hit).toBe(false);
    expect(resolveCapsule({ ...car, ...hitCorner }, corner).hit).toBe(false);
  });

  it('kontroluje obrys i při otáčení na místě', () => {
    const result = sweepCapsule({ x: 0, z: 0, heading: 0 }, { x: 0, z: 0, heading: Math.PI / 2 },
      { halfLength: 1.4, radius: 0.9, base: 0.1, height: 1.8 }, [wall(0.9, -4, 0.9, 4)]);
    expect(result.steps).toBeGreaterThan(30);
    expect(resolveCapsule({ ...car, ...result }, [wall(0.9, -4, 0.9, 4)]).hit).toBe(false);
  });

  it('pod stoupající zdí mostu projede, u jejího nízkého konce se zastaví', () => {
    const ramp: CollisionSegment = { ax: -10, az: 1.4, bx: 10, bz: 1.4, base: 0, endBase: 6, top: 1, topB: 7 };
    expect(resolveCapsule({ ...car, x: 9 }, [ramp]).hit).toBe(false);
    expect(resolveCapsule({ ...car, x: -9 }, [ramp]).hit).toBe(true);
  });

  it('odtlačí vozidlo od úzké lampy pouze v překrývající se výšce', () => {
    const post = { x: 0, z: 1.4, radius: 0.16, base: 0, top: 2.2 };
    const result = resolveCapsule({ ...car, z: 0 }, [], [post]);
    expect(result.hit).toBe(true);
    const clear = resolveCapsule({ ...car, z: 0, base: 3 }, [], [post]);
    expect(clear.hit).toBe(false);
  });

  it('rychlý průjezd po podkrocích neprojde tenkou zdí', () => {
    const result = sweepCapsule({ x: 0, z: -5, heading: 0 }, { x: 0, z: 5, heading: 0 },
      { halfLength: 1.4, radius: 0.5, base: 0, height: 1.8 }, [wall(-3, 0, 3, 0)]);
    expect(result.steps).toBeGreaterThan(20);
    expect(result.hit).toBe(true);
    expect(result.z + 1.9).toBeLessThanOrEqual(0.003);
  });

  it('má stejný výsledek při různém počtu snímků za sekundu', () => {
    const run = (fps: number): VehiclePose => {
      let pose: VehiclePose = { x: 0, z: -5, heading: 0 };
      for (let frame = 0; frame < fps; frame++) {
        pose = sweepCapsule(pose, { ...pose, z: pose.z + 8 / fps },
          { halfLength: 1.4, radius: 0.5, base: 0, height: 1.8 }, [wall(-3, 0, 3, 0)]);
      }
      return pose;
    };
    const positions = [30, 60, 144].map(fps => run(fps).z);
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(0.025);
    expect(Math.max(...positions)).toBeLessThanOrEqual(-1.899);
  });

  it('zachovává složku podél zdi a ztrácí jen normálovou rychlost', () => {
    const n = Math.SQRT1_2;
    const result = impactVelocity(0, 10, n, -n, 1400);
    expect(result.normalSpeed).toBeCloseTo(10 * n, 5);
    expect((result.vx + result.vz) / Math.SQRT2).toBeGreaterThan(6.8);
    expect(Math.abs(result.vx * n - result.vz * n)).toBeLessThan(0.5);
  });

  it('přidá malé stočení při zásahu rohem, ne při čelním zásahu uprostřed', () => {
    const corner = { x: 0.8, z: 1.4, nx: -0.7, nz: -0.7, depth: 0.1, obstacleX: 1, obstacleZ: 1.6 };
    expect(Math.abs(cornerTurn(corner, car, 1.4, 0.9, 8))).toBeGreaterThan(0.01);
    expect(cornerTurn({ ...corner, x: 0, z: 1.4, nx: 0, nz: -1 }, car, 1.4, 0.9, 8)).toBeCloseTo(0, 6);
  });

  it('těžší vůz se při překryvu odsunuje méně a lehčí dostává větší impuls', () => {
    const light = { ...car, x: 0, mass: 100 };
    const heavy = { ...car, x: 1, mass: 2000 };
    const result = separateCapsules(light, heavy);
    expect(result.hit).toBe(true);
    expect(Math.abs(result.a.x)).toBeGreaterThan(Math.abs(result.b.x - heavy.x));
    const velocity = pairImpactVelocity({ x: 0, z: 8 }, { x: 0, z: 0 }, 0, -1, 100, 2000);
    expect(Math.abs(velocity.a.z - 8)).toBeGreaterThan(Math.abs(velocity.b.z));
  });

  it('neblokuje přechod nad stěnou ani nad stromovým kmenem', () => {
    const high = { ...car, base: 5 };
    expect(resolveCapsule(high, [wall(-4, 1, 4, 1, 0, 4)]).hit).toBe(false);
  });
});
