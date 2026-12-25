import { describe, expect, it } from 'vitest';
import { currentWalkingServices, type WalkingServiceRecord } from '../../src/data/walkingServices';
import { MISSION_ENTRANCES, selectEntrance } from '../../src/missions/entranceAccess';

describe('doložené cíle pro pěší', () => {
  it('nabízí dva zdravotnické cíle, obchod a knihovnu', () => {
    const targets = currentWalkingServices();
    expect(targets.map(site => site.kind)).toEqual(['hospital', 'groceries', 'hospital', 'library']);
    expect(targets.every(site => site.address && site.checked && site.sources.length > 1)).toBe(true);
    expect(targets.find(site => site.id === 'fnkv-new-emergency')).toBeUndefined();
  });

  it('výhled zůstane mimo dnešní cíle i s přesnou polohou a kontrolovanými podklady', () => {
    const [existing] = currentWalkingServices();
    const planned: WalkingServiceRecord = { ...existing, id: 'future', status: 'planned' };
    expect(currentWalkingServices([planned, existing])).toEqual([existing]);
  });

  it('sdílí polohu doloženého vstupu ÚVN s původním ověřením', () => {
    const door = selectEntrance(MISSION_ENTRANCES, 'uvn')!;
    expect(currentWalkingServices().find(site => site.id === 'uvn-visitor')).toMatchObject({
      entry: [door.x, door.z], access: door.state,
    });
  });
});
