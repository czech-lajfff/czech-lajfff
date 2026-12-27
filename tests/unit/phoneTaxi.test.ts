import { afterEach, expect, it } from 'vitest';
import { LANDMARKS, isGameplayTarget, type Landmark } from '../../src/data/landmarks';
import { toLatLon } from '../../src/geo/proj';
import { fmtDist, setLanguage } from '../../src/i18n';
import { taxiDestination, taxiDistance, taxiOffers } from '../../src/ui/phoneTaxi';

afterEach(() => setLanguage('cs'));

function landmark(id: string, x: number, z: number, extra: Partial<Landmark> = {}): Landmark {
  const [lat, lon] = toLatLon(x, z);
  return { id, name: id, lat, lon, kind: 'landmark', info: '', ...extra };
}

it('nabídne taxi jen k cílům dál než 0,3 km a seřadí je od nejbližšího', () => {
  const offers = taxiOffers({ x: 0, z: 0 }, [
    landmark('daleko', 1000, 0),
    landmark('blizko', 250, 0),
    landmark('moc-blizko', 200, 0),
    landmark('stred', 0, 500),
  ]);
  expect(offers.map((offer) => offer.landmark.id)).toEqual(['blizko', 'stred', 'daleko']);
  expect(offers[0].km).toBeCloseTo(0.3375, 6);
  expect(offers[1].km).toBeCloseTo(0.675, 6);
  expect(offers[2].km).toBeCloseTo(1.35, 6);
});

it('počítá jízdné 60 Kč + 36 Kč/km za vzdálenost s objížďkou a zaokrouhlí na koruny', () => {
  expect(taxiOffers({ x: 0, z: 0 }, [landmark('cil', 1000, 0)])[0].fare).toBe(109);
  expect(taxiOffers({ x: 0, z: 0 }, [landmark('cil', 250, 0)])[0].fare).toBe(72);
});

it('prázdný seznam i samé blízké cíle vrátí prázdnou nabídku', () => {
  expect(taxiOffers({ x: 0, z: 0 }, [])).toEqual([]);
  expect(taxiOffers({ x: 0, z: 0 }, [landmark('blizko', 200, 0)])).toEqual([]);
});

it('vynechá památku mimo hratelné cíle i v reálném katalogu', () => {
  expect(taxiOffers({ x: 0, z: 0 }, [landmark('mimo-hru', 1000, 0, { noGameplayTarget: true })])).toEqual([]);
  const offers = taxiOffers({ x: 5000, z: 5000 }, LANDMARKS);
  expect(offers.length).toBeGreaterThan(0);
  expect(offers.every((offer) => isGameplayTarget(offer.landmark))).toBe(true);
  expect(offers.some((offer) => offer.landmark.id === 'stary-zidovsky-hrbitov')).toBe(false);
});

it('vzdálenost taxi formátuje přes fmtDist v obou jazycích', () => {
  expect(taxiDistance(0.4)).toBe(fmtDist(400));
  expect(taxiDistance(2.5)).toBe(fmtDist(2500));
  setLanguage('en');
  expect(taxiDistance(0.4)).toBe(fmtDist(400));
  expect(taxiDistance(2.5)).toBe(fmtDist(2500));
});

it('anglické taxi doplňuje jména z Výletu a zachová názvy z mapy', () => {
  const names = [
    ['karluv-most', 'Charles Bridge'], ['orloj', 'Old Town Astronomical Clock'],
    ['mm-vez', 'Lesser Town Bridge Tower'], ['stm-vez', 'Old Town Bridge Tower'],
    ['petrin', 'Petřín Lookout Tower'], ['lanovka', 'Petřín funicular'],
  ];
  for (const [id, english] of names) {
    const place = LANDMARKS.find(l => l.id === id)!;
    expect(taxiDestination(place, 'cs')).toBe(place.name);
    expect(taxiDestination(place, 'en')).toBe(`${english} (${place.name})`);
  }
  expect(taxiDestination({ id: 'tyn', name: 'Týnský chrám' }, 'en')).toBe('Týnský chrám');
});
