import { describe, expect, it } from 'vitest';
import { playerThreat, shoveVelocity, type PedestrianMotion, type PlayerMotion } from '../../src/city/pedPlayer';

const ped = (x: number, y: number, z: number, vx = 0, vz = 0): PedestrianMotion => ({ x, y, z, vx, vz });
const player = (x: number, y: number, z: number, vx = 0, vz = 0): PlayerMotion => ({ x, y, z, vx, vz });

describe('reakce chodce na hráče', () => {
  it('v předstihu předpoví setkání a směrem od hráče zvolí úhyb', () => {
    const threat = playerThreat(ped(0.6, 0, 1.5), player(0, 0, 0, 0, 2.4));
    expect(threat?.action).toBe('dodge');
    expect(threat?.time).toBeGreaterThan(0);
    expect(threat?.distance).toBeLessThan(1.35);
  });

  it('kontakt rozliší od předpovědi a omezí odsunutí bez zranění', () => {
    const threat = playerThreat(ped(0, 0, 0.6), player(0, 0, 0, 0, 4));
    expect(threat?.action).toBe('contact');
    const impulse = shoveVelocity(threat!);
    expect(impulse.z).toBeGreaterThan(0);
    expect(Math.hypot(impulse.x, impulse.z)).toBeLessThanOrEqual(3);
    expect(impulse.duration).toBeLessThan(0.83);
  });

  it('nereaguje dál než 15 m, na hráče mimo úroveň ani na odcházejícího hráče', () => {
    expect(playerThreat(ped(0, 0, 15.1), player(0, 0, 0, 0, 5))).toBeNull();
    expect(playerThreat(ped(0, 2, 1), player(0, 0, 0, 0, 4))).toBeNull();
    expect(playerThreat(ped(0, 0, 1), player(0, 0, 0, 0, -4))).toBeNull();
    expect(playerThreat(ped(0, 0, 1), player(0, 0, 0))).toBeNull();
  });
});
