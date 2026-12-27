import { describe, expect, it } from 'vitest';
import type { Waypoint } from '../../src/activities/Activities';
import { waypointAfterLoad } from '../../src/core/Game';
import { restoreChosenWaypoint } from '../../src/save/waypointSave';

const tow: Waypoint = { x: 4, z: -2, keep: true, label: 'Odtah' };
const own: Waypoint = { x: 12, z: 8, origin: 'player', pick: { kind: 'custom' }, label: 'Vlastní cíl' };
const missing = restoreChosenWaypoint({ kind: 'landmark', id: 'neni', x: 1, z: 1 }, () => null, () => null);

describe('uložený cíl a značka odtahu', () => {
  it('neplatný cíl s odtahem nechá značku odtahu', () => {
    expect(missing).toBeNull();
    expect(waypointAfterLoad(missing, true, tow)).toBe(tow);
  });

  it('neplatný cíl bez odtahu značku smaže', () => {
    expect(waypointAfterLoad(missing, false, tow)).toBeNull();
  });

  it('platný vlastní cíl má přednost před odtahem', () => {
    const restored = restoreChosenWaypoint({ kind: 'custom', id: '', x: own.x, z: own.z }, () => null, () => null);
    expect(restored).toMatchObject({ x: 12, z: 8 });
    expect(waypointAfterLoad(restored, true, tow)).toBe(restored);
  });
});
