import { expect, it, vi } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { GameTime } from '../../src/core/GameTime';

function walk(reload: 'none' | 'manual' | 'auto', jump = false) {
  const hud = { notify: vi.fn() }, economy = new Economy(hud, new GameTime());
  const pos = { x: -505, y: 12, z: 158 };
  const makeTrip = () => new Trip({
    economy, hud, player: { pos, godMode: false, swimming: false },
    photo: { taken: new Set() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
  });
  let trip = makeTrip();
  for (let i = 0; i <= 1600; i++) {
    pos.x = -505 - 529 * i / 1600;
    pos.z = 158 - 136.59 * i / 1600;
    trip.update(0.05);
    if (i !== 800 || reload === 'none') continue;
    let save = trip.serialize();
    if (reload === 'manual') trip.save(state => { save = state; return true; });
    trip = makeTrip();
    trip.load(JSON.parse(JSON.stringify(save)));
    if (jump) i += 200;
  }
  return { ...trip.serialize(), earned: economy.log.map(e => e.amount) };
}

it('chůze od Staroměstské věže bez přerušení', () => {
  expect(walk('none')).toEqual({ done: ['bridge'], earned: [100] });
});

it.each(['manual', 'auto'] as const)('po načtení uprostřed mostu pokračuje stejná chůze (%s)', mode => {
  expect(walk(mode)).toEqual(mode === 'manual'
    ? { done: ['bridge', 'save'], earned: [100, 50] }
    : { done: ['bridge'], earned: [100] });
  expect(walk(mode, true).done).not.toContain('bridge');
});

it('ze starého nebo poškozeného záznamu u cíle nevyrobí přechod', () => {
  const hud = { notify: vi.fn() }, economy = new Economy(hud, new GameTime());
  const pos = { x: -1034, y: 12, z: 21.41 };
  const trip = new Trip({
    economy, hud, player: { pos, godMode: false, swimming: false },
    photo: { taken: new Set() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
  });
  for (const crossing of [undefined, {}, { ...pos, x: NaN }, { ...pos, z: '21' }, pos]) {
    trip.load({ done: ['save'], crossing });
    trip.update(0.05);
    expect(trip.serialize()).toEqual({ done: ['save'] });
  }
});
