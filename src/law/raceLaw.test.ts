import { describe, expect, it, vi } from 'vitest';
import { RaceLaw, raidDelay, type RaceEvent } from './raceLaw';
import { WantedSystem } from './wanted';

function setup(camera = false) {
  const wanted = new WantedSystem(), clock = { now: 100, held: false };
  const law = new RaceLaw({ wanted, now: () => clock.now, cameraSees: () => camera, held: () => clock.held });
  return { wanted, clock, law };
}
const drive: RaceEvent = { id: 'r1', kind: 'drive', x: 0, z: 0, kmh: 120, limit: 50, organised: true };

describe('závody a hledanost', () => {
  it('jedna jízda zvedne pozornost jen jednou', () => {
    const { law, wanted } = setup();
    law.report({ ...drive, kind: 'start' });
    law.report({ ...drive, kmh: 85 });
    expect(law.status()).toBe('clear');
    for (let i = 0; i < 5; i++) law.report(drive);
    expect(wanted.state).toMatchObject({ level: 2, kind: 'race', calledAt: 100 });
    expect(law.status()).toBe('pursued');
  });
  it('sólo jízdu bez kamery nikdo nenahlásí, nehodu ano', () => {
    const { law } = setup();
    law.report({ ...drive, organised: false });
    expect(law.status()).toBe('clear');
    law.report({ ...drive, organised: false, kind: 'crash' });
    expect(law.status()).toBe('pursued');
    const filmed = setup(true);
    filmed.law.report({ ...drive, organised: false });
    expect(filmed.wanted.state).toMatchObject({ level: 3, filmed: true });
  });
  it('na sraz přijede policie jednou a ukončený sraz už neřeší', () => {
    const { law, clock } = setup(), raid = law.onMeetRaided = vi.fn();
    law.meetStarted({ id: 'a', people: 10 }); law.meetStarted({ id: 'b', people: 10 }); law.meetEnded('b');
    law.update(); expect(raid).not.toHaveBeenCalled();
    clock.now += raidDelay(10); law.update(); law.update();
    expect(raid.mock.calls).toEqual([['a']]);
    clock.held = true; expect(law.status()).toBe('stopped');
  });
});
