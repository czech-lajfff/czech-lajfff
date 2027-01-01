import { describe, expect, it } from 'vitest';
import { faunaCalendar, lightAt, parkBirdActivity, pigeonActivity } from '../../src/city/faunaCalendar';
const june = { month: 5, day: 15, hour: 18, elevation: 25, temp: 21, rain: 0, snow: 0, wind: 0 };
describe('Kalendář ptáků', () => {
  it('odlišuje letní tah, zimní hejna a celoroční kavky', () => {
    const summer = faunaCalendar(june), winter = faunaCalendar({ ...june, month: 0 });
    for (const k of ['swift', 'houseMartin', 'swallow'] as const) {
      expect(winter[k]).toBe(0); expect(summer[k]).toBeGreaterThan(0);
    }
    for (const k of ['mallard', 'coot', 'swan', 'gull', 'cormorant', 'rook', 'jackdaw'] as const) expect(winter[k]).toBeGreaterThan(summer[k]);
    expect(summer.jackdaw).toBeGreaterThan(0);
  });
  it('drží návrhové hustoty v rozsahu a nenechá hmyz v zimě ani v dešti', () => {
    for (let month = 0; month < 12; month++) for (const elevation of [-30, -2, 45]) {
      const c = { ...june, month, elevation };
      const a = faunaCalendar(c);
      expect(Object.values(a).every(x => x >= 0 && x <= 1)).toBe(true);
      expect(pigeonActivity(elevation, c.rain, c.snow, c.wind)).toBe(a.pigeon);
    }
    expect(faunaCalendar({ ...june, month: 0 }).bee).toBe(0);
    expect(faunaCalendar({ ...june, rain: 1 }).butterfly).toBe(0);
    expect(faunaCalendar(june).bee).toBeGreaterThan(0);
  });
  it('tlumí hejna ve tmě a nepohodě a lov rorýsů v chladu', () => {
    const fine = faunaCalendar(june);
    for (const adverse of [{ rain: 1 }, { snow: 1 }, { wind: 20 }, { elevation: -15 }])
      expect(faunaCalendar({ ...june, ...adverse }).pigeon).toBeLessThan(fine.pigeon);
    expect(faunaCalendar({ ...june, temp: -8 }).swift).toBe(0);
    expect(faunaCalendar({ ...june, hour: 12 }).swift).toBeLessThan(fine.swift);
    expect(faunaCalendar({ ...june, month: 7, day: 12 }).swift).toBe(0);
  });
});

it('pěvci: na jaře aktivnější než v lednu, za tmy a prudkého deště umlkají', () => {
  for (const k of ['birdsong', 'sparrow', 'greatTit', 'parkBirds'] as const) {
    const winter = faunaCalendar({ ...june, month: 0 })[k];
    expect(winter).toBeGreaterThan(0);
    expect(faunaCalendar({ ...june, month: 4 })[k]).toBeGreaterThan(winter);
    expect(faunaCalendar({ ...june, rain: 1 })[k]).toBe(0);
    expect(faunaCalendar({ ...june, elevation: -12 })[k]).toBe(0);
  }
});

it('odlišuje přítomnost kosa od zpěvu a denní savce od nočních', () => {
  const spring = faunaCalendar({ ...june, month: 4 });
  const winter = faunaCalendar({ ...june, month: 0 });
  expect(winter.blackbird).toBe(spring.blackbird);
  expect(winter.birdsong).toBeLessThan(spring.birdsong);
  expect(spring.bat).toBe(0);
  expect(spring.squirrel).toBeGreaterThan(0);
  const night = { ...june, hour: 23, elevation: -12 };
  expect(faunaCalendar(night).bat).toBeGreaterThan(0);
  expect(faunaCalendar({ ...night, month: 0 }).bat).toBe(0);
  expect(faunaCalendar(night).hedgehog).toBeGreaterThan(0);
  expect(faunaCalendar({ ...night, month: 0 }).hedgehog).toBe(0);
  expect(faunaCalendar(night).squirrel).toBe(0);
  expect(faunaCalendar(night).birdsong).toBe(0);
  expect(faunaCalendar({ ...june, wind: 14 }).birdsong).toBeLessThan(faunaCalendar(june).birdsong);
  expect(faunaCalendar({ ...june, rain: 1 }).birdsong).toBe(0);
});

it('rorýsi dodržují květen až červenec včetně posledního dne', () => {
  for (const [month, day, visible] of [[3,30,false],[4,1,true],[6,31,true],[7,1,false]] as const)
    expect(faunaCalendar({...june, month, day}).swift > 0).toBe(visible);
  expect(faunaCalendar({...june, rain: 1}).swift).toBe(0);
});

it('zimní návrat na nocoviště vyžaduje odpolední šero, nikoli úsvit nebo noc', () => {
  const evening = {...june, month: 0, elevation: 3, hour: 16};
  expect(faunaCalendar(evening).roostFlight).toBe(1);
  for (const patch of [{hour: 8}, {elevation: -8}, {month: 6}, {elevation: 20}])
    expect(faunaCalendar({...evening,...patch}).roostFlight).toBe(0);
});

it('jiřičky zůstávají déle na podzim, poštolka loví i v zimě, ale ne v noci', () => {
  const october = faunaCalendar({...june, month: 9, day: 5});
  expect(october.swallow).toBe(0);
  expect(october.houseMartin).toBeGreaterThan(0);
  const january = {...june, month: 0, temp: -4};
  expect(faunaCalendar(january).kestrel).toBeGreaterThan(0);
  expect(faunaCalendar({...january, elevation: -12}).kestrel).toBe(0);
  for (const month of [3, 8])
    expect(faunaCalendar({...june,month,elevation: 3}).roostFlight).toBe(0);
});

describe('faunaCalendar světlo a pěvci', () => {
  it('lightAt roste lineárně mezi elevací -5 a 7 stupňů', () => {
    expect(lightAt(-5)).toBe(0);
    expect(lightAt(1)).toBe(0.5);
    expect(lightAt(7)).toBe(1);
    expect(lightAt(-2)).toBeCloseTo(0.25, 12);
  });

  it('lightAt elevaci pod -5 a nad 7 stupňů ořízne na 0 a 1', () => {
    expect(lightAt(-20)).toBe(0);
    expect(lightAt(-5.001)).toBe(0);
    expect(lightAt(20)).toBe(1);
    expect(lightAt(7.001)).toBe(1);
  });

  it('parkBirdActivity je v dubnu a květnu za pěkného počasí plná a v lednu jen sezónní zlomek', () => {
    expect(parkBirdActivity(3, 1, 0, 0, 0)).toBe(1);
    expect(parkBirdActivity(4, 1, 0, 0, 0)).toBe(1);
    expect(parkBirdActivity(0, 1, 0, 0, 0)).toBeCloseTo(0.3, 12);
    expect(parkBirdActivity(11, 1, 0, 0, 0)).toBeCloseTo(0.3, 12);
  });

  it('parkBirdActivity škáluje denní světlo a déšť násobně dolů', () => {
    expect(parkBirdActivity(3, 0, 0, 0, 0)).toBe(0);
    expect(parkBirdActivity(3, 0.5, 0, 0, 0)).toBe(0.5);
    expect(parkBirdActivity(3, 1, 0.5, 0, 0)).toBe(0.5);
    expect(parkBirdActivity(3, 1, 1, 0, 0)).toBe(0);
  });

  it('parkBirdActivity sníh a vítr tlumí podle koeficientů fairAt a vítr nad 15 m/s se dál nezhoršuje', () => {
    expect(parkBirdActivity(3, 1, 0, 1, 0)).toBeCloseTo(0.35, 12);
    expect(parkBirdActivity(3, 1, 0, 0, 15)).toBeCloseTo(0.55, 12);
    expect(parkBirdActivity(3, 1, 0, 0, 30)).toBeCloseTo(0.55, 12);
    expect(parkBirdActivity(3, 1, 0, 1, 15)).toBeCloseTo(0.35 * 0.55, 12);
  });

  it('faunaCalendar používá tutéž aktivitu pěvců jako samostatná funkce', () => {
    const activity = faunaCalendar({
      month: 3, day: 15, hour: 9, elevation: 10, temp: 12, rain: 0.2, snow: 0, wind: 3,
    });
    const expected = parkBirdActivity(3, lightAt(10), 0.2, 0, 3);
    expect(activity.parkBirds).toBe(expected);
    expect(activity.birdsong).toBe(expected);
    expect(activity.sparrow).toBe(expected);
  });
});

it('racci po setmění nelétají, ve dne ano', () => {
  const winter = { ...june, month: 0 };
  expect(faunaCalendar({ ...winter, elevation: -20 }).gullFlight).toBe(0);
  expect(faunaCalendar({ ...winter, elevation: 10 }).gullFlight).toBe(1);
  expect(faunaCalendar({ ...winter, elevation: -20 }).gull).toBeGreaterThan(0); // na vodě nocují dál
});
