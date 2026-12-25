import { afterEach, describe, expect, it } from 'vitest';
import { ROYAL_ROUTE_STOP_IDS } from '../../src/activities/taxiRoutes';
import { ATTRACTION_LANDMARKS } from '../../src/data/attractionLandmarks';
import { LANDMARKS, PETRIN_TOWER_PRICE, towerAdmissionFee, type LandmarkKind } from '../../src/data/landmarks';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import { setLanguage, t } from '../../src/i18n';
import { formatKc } from '../../src/core/util';

afterEach(() => setLanguage('cs'));

const KINDS: LandmarkKind[] = ['landmark', 'viewpoint', 'museum', 'church', 'park', 'activity', 'transport', 'shop'];
const INTERIORS = ['church', 'museum', 'tower', 'shop', 'pub', 'cafe', 'mall', 'theatre', 'municipal-house'];
const KEY_LIKE = /^[a-z][a-zA-Z]*(\.[a-zA-Z]+)+$/;

describe('katalog památek LANDMARKS', () => {
  it('id jsou neprázdná, ve slug tvaru a v celém sloučeném katalogu jedinečná', () => {
    expect(LANDMARKS.length).toBeGreaterThan(50);
    const ids = LANDMARKS.map(l => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('všechny souřadnice jsou konečné a uvnitř BBOX herního výřezu', () => {
    for (const l of LANDMARKS) {
      expect(Number.isFinite(l.lat), l.id).toBe(true);
      expect(Number.isFinite(l.lon), l.id).toBe(true);
      expect(l.lat, l.id).toBeGreaterThanOrEqual(BBOX.south);
      expect(l.lat, l.id).toBeLessThanOrEqual(BBOX.north);
      expect(l.lon, l.id).toBeGreaterThanOrEqual(BBOX.west);
      expect(l.lon, l.id).toBeLessThanOrEqual(BBOX.east);
    }
  });

  it('druh je z výčtu LandmarkKind a interiér z povolených typů', () => {
    for (const l of LANDMARKS) {
      expect(KINDS, l.id).toContain(l.kind);
      if (l.interior !== undefined) expect(INTERIORS, l.id).toContain(l.interior);
    }
  });

  it('odměna za fotku, výška cíle a vyhlídky jsou, jsou-li vyplněné, kladné a konečné', () => {
    for (const l of LANDMARKS) {
      if (l.photo !== undefined) expect(l.photo, l.id).toBeGreaterThan(0);
      if (l.photoHeight !== undefined) expect(l.photoHeight, l.id).toBeGreaterThan(0);
      if (l.viewHeight !== undefined) expect(l.viewHeight, l.id).toBeGreaterThan(0);
    }
  });

  it('v češtině mají všechny památky vyplněný název i popis bez nezpřeložených klíčů', () => {
    setLanguage('cs');
    for (const l of LANDMARKS) {
      expect(l.name.trim().length, l.id).toBeGreaterThan(0);
      expect(l.info.trim().length, l.id).toBeGreaterThan(0);
      expect(KEY_LIKE.test(l.name), l.id).toBe(false);
      expect(KEY_LIKE.test(l.info), l.id).toBe(false);
    }
  });

  it('v angličtině mají všechny památky vyplněný název i popis bez nezpřeložených klíčů', () => {
    setLanguage('en');
    for (const l of LANDMARKS) {
      expect(l.name.trim().length, l.id).toBeGreaterThan(0);
      expect(l.info.trim().length, l.id).toBeGreaterThan(0);
      expect(KEY_LIKE.test(l.name), l.id).toBe(false);
      expect(KEY_LIKE.test(l.info), l.id).toBe(false);
    }
  });

  it('křížové odkazy: atrakční památky jsou součástí LANDMARKS a zastávky Královské cesty existují', () => {
    const ids = new Set(LANDMARKS.map(l => l.id));
    const attractionIds = ATTRACTION_LANDMARKS.map(l => l.id);
    expect(new Set(attractionIds).size).toBe(attractionIds.length);
    for (const id of attractionIds) expect(ids.has(id), id).toBe(true);
    for (const id of ROYAL_ROUTE_STOP_IDS) expect(ids.has(id), id).toBe(true);
  });
});

it('Petřínská rozhledna účtuje oficiální vstupné 250 Kč a text nabídky bere stejnou cenu', () => {
  const petrin = LANDMARKS.find(l => l.id === 'petrin')!;
  expect(PETRIN_TOWER_PRICE).toBe(250);
  expect(towerAdmissionFee(petrin)).toBe(PETRIN_TOWER_PRICE);
  expect(t('places.climb', { name: petrin.name, fee: formatKc(towerAdmissionFee(petrin)) })).toContain(formatKc(250));
  expect(towerAdmissionFee(LANDMARKS.find(l => l.id === 'stm-vez')!)).toBe(120);
});
