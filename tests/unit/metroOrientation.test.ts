import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { MetroStation } from '../../src/data/types';
import { METRO_SIGN, Metro } from '../../src/transit/Metro';
import { t } from '../../src/i18n';
import { Maps } from '../../src/ui/Maps';

const station: MetroStation = {
  id: 'm', name: 'Můstek', lines: ['A', 'B'], x: 10, z: 30, order: { A: 1, B: 3 },
  entrances: [{ x: 5, z: 25 }, { x: 50, z: 5 }],
};

it('nástup do stanice splní i cíl na jiném vstupu a zachová služební cíl', () => {
  const map: Maps = Object.create(Maps.prototype);
  const job = { x: 3, z: 7, label: 'Práce' };
  map.setMissionPoint('job', job);
  map.waypoint = { ...station.entrances[1], label: station.name };
  map.enteredMetro(station);
  expect(map.waypoint).toBe(job);
  map.setMissionPoint('job', null);
  expect(map.waypoint).toBeNull();
});

it('nástup ponechá další cestu a cíle Výletu', () => {
  const map: Maps = Object.create(Maps.prototype);
  const point = { ...station.entrances[0], label: station.name };
  map.waypoint = point;
  map.enteredMetro({ ...station, name: 'Florenc' });
  expect(map.waypoint).toBe(point);
  map.setTripWaypoint(point);
  map.enteredMetro(station);
  expect(map.waypoint).toBe(point);
});

it.each([-8, 8])('z obou stran je kotouč kruhový, tyč sahá jen na okraj (z = %i)', z => {
  const mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(METRO_SIGN.radius), new THREE.MeshBasicMaterial(), 1);
  const mark = { x: 0, y: 0, z: 0, line: 'B' };
  const metro = Object.assign(Object.create(Metro.prototype), {
    ctx: { camera: { position: new THREE.Vector3(0, 2, z) }, player: { mode: 'car' } },
    marks: [{ mesh, list: [mark], face: true, dy: METRO_SIGN.center }], near: [], signTimer: 0, waiting: new Set(),
  });
  metro.update(.3);
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(0, matrix);
  expect(new THREE.Vector3().setFromMatrixScale(matrix).toArray()).toEqual([1, 1, 1]);
  expect(new THREE.Vector3(0, 0, 1).transformDirection(matrix).z).toBeCloseTo(Math.sign(z));
  // Barevný kotouč v textuře 64 × 64 má poloměr 30 px.
  const bottom = matrix.elements[13] - METRO_SIGN.radius * 30 / 32;
  expect(METRO_SIGN.pole).toBeCloseTo(bottom, 2);
});

it('volný bod v okolí středu nebo jiného vchodu se po nástupu smaže, vzdálenější a pojmenované cíle zůstanou', () => {
  const map: Maps = Object.create(Maps.prototype);
  const label = t('map.customTarget');
  for (const point of [{ x: 10, z: 59, label }, { x: 79, z: 5, label }, { x: 10, z: 30, label: '' }]) {
    map.waypoint = point;
    map.enteredMetro(station);
    expect(map.waypoint).toBeNull();
  }
  for (const point of [{ x: 80, z: 5, label }, { x: 50, z: 5, label, keep: true },
    { x: 5, z: 25, label: 'Restaurace' }, { x: 10, z: 30, label, ownMission: true }]) {
    map.waypoint = point;
    map.enteredMetro(station);
    expect(map.waypoint).toBe(point);
  }
  const trip = { x: 10, z: 30, label };
  map.setTripWaypoint(trip);
  map.enteredMetro(station);
  expect(map.waypoint).toBe(trip);
});
