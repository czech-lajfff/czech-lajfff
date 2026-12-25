import { expect, it } from 'vitest';
import type { RaceLaw as RaceLawPort } from '../racing/raceLaw';
import { RaceLaw } from './raceLaw';
import { createCustodyCase, EMPTY_CUSTODY_STATE } from './custodyLogic';
import { WantedSystem, type WantedIncident } from './wanted';

it('zákon splní rozhraní nočních závodů: honička, zastavení i zásah na srazu', () => {
  const wanted = new WantedSystem(); let now = 1000, held = false;
  const law = new RaceLaw({ wanted, now: () => now, cameraSees: () => false, held: () => held });
  const port: RaceLawPort = law, raided: string[] = [];
  port.onMeetRaided = id => { raided.push(id); };
  port.meetStarted({ id: 'sraz', x: 0, z: 0, people: 12 });
  port.report({ id: 'jizda', kind: 'start', x: 0, z: 0, kmh: 0, limit: 50, organised: true });
  expect(port.status()).toBe('clear');
  port.report({ id: 'jizda', kind: 'drive', x: 0, z: 0, kmh: 130, limit: 50, organised: true });
  expect(wanted.state.kind).toBe('race');
  expect(port.status()).toBe('pursued');
  held = true; expect(port.status()).toBe('stopped');
  now += 3600; law.update(); law.update();
  expect(raided).toEqual(['sraz']);
});

it('závod nepřepíše rozdělanou rvačku, rvačka závod ano', () => {
  const T = Date.UTC(2026, 11, 24), fight = (id: string): WantedIncident => ({ id, role: 'initiator', kind: 'brawl', called: true, observers: [{ id: 'a', kind: 'witness' }, { id: 'b', kind: 'witness' }, { id: 'c', kind: 'witness' }] });
  const race: WantedIncident = { id: 'race:jizda', role: 'initiator', kind: 'race', called: true, observers: [{ id: 'neighbour', kind: 'witness' }] };
  const wanted = new WantedSystem();
  for (const id of ['r1', 'r2', 'r3']) wanted.report(fight(id), 1000);
  const before = wanted.state.level;
  wanted.report(race, 1010);
  expect(wanted.state).toMatchObject({ kind: 'brawl', level: before });
  expect(before).toBe(4);
  expect(createCustodyCase({ wantedLevel: wanted.state.level, role: 'initiator', offence: wanted.state.kind, severity: 'serious' }, EMPTY_CUSTODY_STATE, T))
    .toMatchObject({ disposition: 'court', offence: 'brawl' });
  const other = new WantedSystem();
  other.report(race, 1000); expect(other.state.kind).toBe('race');
  other.report({ id: 'cervena', role: 'initiator', kind: 'traffic', observers: race.observers }, 1005); expect(other.state.kind).toBe('race');
  other.report(fight('r1'), 1010); expect(other.state.kind).toBe('brawl');
});
