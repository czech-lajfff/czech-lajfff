import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../src/i18n';
import { entranceLabel, entranceWaypoint, MISSION_ENTRANCES, selectEntrance, type MissionEntrance } from '../../src/missions/entranceAccess';

const door = (state: MissionEntrance['state'], osm: number): MissionEntrance => ({
  site: 'uvn', building: 1, osm, state, x: 0, z: 0, checked: '2026-12-11', sources: [],
});

afterEach(() => setLanguage('cs'));

describe('výběr pěšího vstupu', () => {
  it('upřednostní ověřený bezbariérový vstup a při shodě ponechá pořadí katalogu', () => {
    const good = door('stepFree', 3);
    expect(selectEntrance([door('closed', 1), door('steps', 2), good, door('stepFree', 4)], 'uvn')).toBe(good);
  });

  it('zachová stav schodů či neověřeného vstupu a vynechá uzavřené vstupy', () => {
    const steps = door('steps', 1), unknown = door('unverified', 2);
    expect(selectEntrance([unknown, steps], 'uvn')).toBe(steps);
    expect(selectEntrance([door('closed', 3), unknown], 'uvn')).toBe(unknown);
    expect(selectEntrance([door('closed', 3)], 'uvn')).toBeUndefined();
    expect(selectEntrance([steps], 'tyn')).toBeUndefined();
  });

  it('použije stejný bod jako Places a přeloží stav i po změně jazyka', () => {
    const point = entranceWaypoint('tyn')!;
    const door = selectEntrance(MISSION_ENTRANCES, 'tyn')!;
    expect([point.x, point.z]).toEqual([door.x, door.z]);
    expect(point.label).toContain('vstup se schody');
    expect(entranceLabel('uvn', 'unverified')).toContain('přístupnost neověřená');
    setLanguage('en');
    expect(point.label).toContain('entrance with steps');
    expect(entranceLabel('uvn', 'unverified')).toContain('accessibility unverified');
  });
});
