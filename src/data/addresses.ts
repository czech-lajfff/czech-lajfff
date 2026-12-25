import { dataPath } from './dataPath';
import type { Point } from '../missions/MissionRunner';
import { retryDelay } from '../world/tileRetry';

export interface BuildingAddress extends Point { id: string; street: string; number: string }
export async function loadAddresses(): Promise<BuildingAddress[]> {
  for (let fails = 0; ;) {
    try {
      const response = await fetch(dataPath + 'addresses.json');
      if (!response.ok) throw new Error('Adresy: HTTP ' + response.status);
      return await response.json();
    } catch (error) {
      const delay = retryDelay(++fails);
      console.warn(`Adresy se nenačetly (další pokus za ${delay} ms):`, error);
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
  }
}
