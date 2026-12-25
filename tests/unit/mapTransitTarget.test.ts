import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { nearestMapHit, transitTarget as toWaypoint, type MapHit } from '../../src/ui/mapTransitTarget';

const transitTarget = (items: MapHit[], x: number, z: number, scale: number, from: typeof player) =>
  toWaypoint(nearestMapHit(items, x, z, scale).hit, from);

const stop = { x: 524, z: 182, name: 'Staroměstské náměstí' };
const bus = { stop, radius: 7 };
const monument = { landmark: [543, 206], radius: 8 };
const player = { x: 511, z: 320 };

it('klik na B vybere zastávku, i když je ve vzdálenosti pod 60 m památka', () => {
  const markers = [bus, monument];
  expect(transitTarget(markers, 524, 182, 1, player)).toEqual({ x: 524, z: 182, label: stop.name });
  expect(transitTarget(markers, 543, 206, 1, player)).toBeUndefined();
  expect(transitTarget([monument], 524, 182, 1, player)).toBeUndefined();
});

it('respektuje velikost čtverce v pixelech a značku nakreslenou navrchu', () => {
  expect(transitTarget([bus], 527, 185, 2, player)?.label).toBe(stop.name);
  expect(transitTarget([bus], 528, 182, 2, player)).toBeUndefined();
  const near = { landmark: [526, 182], radius: 8 };
  expect(transitTarget([bus, near], 524, 182, 1, player)?.label).toBe(stop.name);
  expect(transitTarget([bus, near], 525, 182, 1, player)).toBeUndefined();
  expect(transitTarget([near, bus], 525, 182, 1, player)?.label).toBe(stop.name);
  expect(nearestMapHit([near, bus], 526, 182, 1).hit).toBe(near);
});

it('na Můstek navede k bližšímu vstupu, u stanice bez vstupů na její značku', () => {
  const station = { x: 534, z: 376, name: 'Můstek', entrances: [{ x: 530, z: 400 }, { x: 514, z: 345 }] };
  const markers: MapHit[] = [{ stop: station, radius: 6 }];
  expect(transitTarget(markers, 534, 376, .25, player)).toEqual({ x: 514, z: 345, label: 'Můstek' });
  station.entrances = [];
  expect(transitTarget(markers, 534, 376, .25, player)).toEqual({ x: 534, z: 376, label: 'Můstek' });
});

it('z konce roznosu letáků míří na použitelný vstup do metra v datech Prahy', () => {
  const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
  const stop = transit.metroStations.find(st => st.name === 'Můstek')!;
  const from = { x: 118.3, z: 185 };
  const target = transitTarget([{ stop, radius: 6 }], stop.x, stop.z, .25, from)!;
  expect(target.label).toBe(stop.name);
  expect(stop.entrances).toContainEqual(expect.objectContaining({ x: target.x, z: target.z }));
  const distance = (p: typeof from) => Math.hypot(p.x - from.x, p.z - from.z);
  expect(distance(target)).toBe(Math.min(...stop.entrances.map(distance)));
});
