// Zavaděč parkovacích zón P1: v dev a Vitestu synchronní, v produkčním buildu
// ho plugin ve vite.config.ts nahradí líným chunkem staženým až při vlastním autě.
import rings from '../data/parking-blue-p1.json';
import mixed from '../data/parking-mixed-p1.json';

export type ParkingZones = { rings: number[][]; mixed: number[][] };

export const initialParkingZones: ParkingZones | null = { rings, mixed };

export async function loadParkingZones(): Promise<ParkingZones> {
  return { rings, mixed };
}
