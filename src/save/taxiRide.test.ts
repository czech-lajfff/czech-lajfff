import { expect, it } from 'vitest';
import { cleanDrive } from '../missions/rating';
import { TaxiMeter, estimateFare } from '../activities/taxiMeter';
import { sanitizeJobs } from './jobs';
import { readTaxiRide, type TaxiRide } from './taxiRide';

const meter = new TaxiMeter();
meter.sample(2.5, 25.25, 10.1);
meter.sample(0.75, 0, 0);
const ride: TaxiRide = {
  kind: 'hurry', pickup: { x: 100, z: 300 }, stops: [{ x: 300, z: 900, name: 'Most' }],
  metres: 900, agreed: estimateFare(900), transfer: false, vehicle: { own: false, x: 120, y: 1.2, z: 320, h: 2 },
  seeds: [127], loading: 0, clock: 60, step: 1, deadline: 180, meter: meter.snapshot(), loss: cleanDrive(),
};
const interrupted = { kind: 'taxi', id: 'taxi:2', step: 1 };

it('po návratu nepřičte druhé nástupné, čekání ani falešné brzdění', () => {
  const jobs = sanitizeJobs(JSON.parse(JSON.stringify({ taxiRide: ride, interrupted })));
  expect(jobs.interrupted).toBeNull();
  expect(jobs.taxiRide).toEqual(ride);
  const resumed = new TaxiMeter(jobs.taxiRide!.meter);
  resumed.sample(0.2, 0, 0);
  expect(resumed.snapshot().charge).toBeCloseTo(ride.meter.charge + 0.2 * 7 / 60, 8);
  expect(resumed.rough).toBe(meter.rough);
  expect(sanitizeJobs({ interrupted }).interrupted).toEqual(interrupted);
});

it('jediná vadná hodnota ruší jízdu bez přenosu účtu', () => {
  for (const bad of [{ step: 2 }, { deadline: undefined }, { seeds: [1, 2] }, { seeds: [-1] }, { loading: 3 },
    { kind: 'plain' }, { agreed: 1200 }, { metres: Infinity }, { clock: -1 }, { transfer: true },
    { stops: [] }, { stops: [{ x: 26000, z: 1, name: 'Most' }] }, { stops: [{ ...ride.stops[0], name: 'x'.repeat(121) }] },
    { vehicle: { ...ride.vehicle, y: NaN } }, { loss: { ...ride.loss, impacts: 0.1 } },
    ...[{ charge: 50001 }, { charge: 3000 }, { wait: 86401 }, { metres: -1 }, { crash: 1 }].map(m => ({ meter: { ...ride.meter, ...m } }))]) {
    const jobs = sanitizeJobs({ taxiRide: { ...ride, ...bad } });
    expect(jobs.taxiRide).toBeUndefined();
    expect(jobs.interrupted?.kind).toBe('taxi');
    expect(jobs.stats.taxi.earned).toBe(0);
  }
});

it('před nástupem rodiny zachová kufry a všechny tři cestující', () => {
  const family = { ...ride, kind: 'family', deadline: undefined, step: 0, meter: new TaxiMeter().snapshot(), loading: 2.5, seeds: [1, 2, 3] };
  expect(readTaxiRide(family)).toEqual(family);
  expect(readTaxiRide({ ...family, meter: { ...family.meter, charge: 50001 } })).toEqual(family);
  expect(readTaxiRide({ ...family, seeds: [1] })).toBeUndefined();
  expect(readTaxiRide({ ...family, step: 1 })).toBeUndefined();
  const boarding = { ...family, loading: 0, seated: [false, true, false], atStand: true };
  expect(readTaxiRide(boarding)).toEqual(boarding);
  const right = { ...boarding, seated: [true, false, false], boardingSide: -1 };
  expect(readTaxiRide(right)).toEqual(right);
  for (const bad of [{ boardingSide: 0 }, { loading: 3 }, { seated: [true] }, { atStand: 1 }, { seated: [0, true, false] }])
    expect(readTaxiRide({ ...boarding, ...bad })).toBeUndefined();
});

it('cena i rozběhnutý taxametr přežijí změnu sazby, extrémní částky ne', () => {
  for (const factor of [0.9, 1.1]) {
    const old = { ...ride, agreed: Math.round(ride.agreed * factor), meter: { ...ride.meter, charge: ride.meter.charge * factor } };
    expect(readTaxiRide(old)).toEqual(old);
  }
  for (const agreed of [1, 100.5, 6000]) expect(readTaxiRide({ ...ride, agreed })).toBeUndefined();
  expect(readTaxiRide({ ...ride, meter: { ...ride.meter, charge: 1 } })).toBeUndefined();
});
