import { fmtDist, fmtNum, t } from '../i18n';
import type { DroneVector } from './droneModel';

export function droneHudText(position: DroneVector, home: DroneVector, ground: number, charge: number, signal = 1, wind = 0): string {
  const altitude = Math.max(0, position.y - ground);
  const distance = Math.hypot(position.x - home.x, position.y - home.y, position.z - home.z);
  return t('drone.hud', { altitude: fmtDist(altitude), distance: fmtDist(distance), battery: fmtNum(Math.round(Math.max(0, Math.min(1, charge)) * 100)), signal: fmtNum(Math.round(signal * 100)), wind: fmtNum(Math.round(wind)) });
}
