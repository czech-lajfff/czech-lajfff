// Úklid za běhu hráče a postav (#1214): 100 postav, 100 posádek aut a opakované převlékání nesmí nechat
// neuvolněné geometrie, materiály ani textury (sdílené zdroje se smějí vytvořit jednou).
import { describe, expect, it, vi } from 'vitest';

type ResourceKind = 'geometry' | 'material' | 'texture';
const tracker = vi.hoisted(() => {
  const live = new Map<object, 'geometry' | 'material' | 'texture'>();
  const track = (resource: unknown, kind: 'geometry' | 'material' | 'texture') => {
    if (!resource || typeof resource !== 'object' || live.has(resource)) return;
    live.set(resource, kind);
    const target = resource as { addEventListener?: (type: string, fn: () => void) => void };
    target.addEventListener?.('dispose', () => live.delete(resource));
  };
  const snapshot = () => new Set(live.keys());
  const leakedSince = (before: Set<object>) => [...live.keys()].filter((resource) => !before.has(resource));
  const summary = (before: Set<object>) => {
    const out: Record<'geometry' | 'material' | 'texture', number> = { geometry: 0, material: 0, texture: 0 };
    for (const resource of leakedSince(before)) out[live.get(resource)!]++;
    return out;
  };
  return { live, track, snapshot, leakedSince, summary };
});

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  const kindOf = (value: unknown): ResourceKind | null => {
    if (typeof value !== 'function' || !value.prototype) return null;
    const proto = value.prototype;
    if (value === actual.BufferGeometry || proto instanceof actual.BufferGeometry) return 'geometry';
    if (value === actual.Material || proto instanceof actual.Material) return 'material';
    if (value === actual.Texture || proto instanceof actual.Texture) return 'texture';
    return null;
  };
  const wrap = (Base: new (...args: never[]) => object, kind: ResourceKind) => {
    const Wrapped = class extends Base {
      constructor(...args: never[]) {
        super(...args);
        tracker.track(this, kind);
      }
    };
    for (const key of Reflect.ownKeys(Base)) {
      const name = String(key);
      if (name === 'prototype' || name === 'name' || name === 'length') continue;
      const desc = Object.getOwnPropertyDescriptor(Base, key);
      if (desc) try { Object.defineProperty(Wrapped, key, desc); } catch { /* neměnné statické pole */ }
    }
    return Wrapped;
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(actual)) {
    const kind = typeof value === 'function' && value.prototype ? kindOf(value) : null;
    if (kind) {
      out[key] = wrap(value as unknown as new (...args: never[]) => object, kind);
    } else if (key === 'Skeleton' && typeof value === 'function') {
      const Base = value as unknown as new (...args: never[]) => {
        boneTexture: unknown;
        computeBoneTexture(): unknown;
      };
      out[key] = class extends Base {
        override computeBoneTexture() {
          const result = super.computeBoneTexture();
          tracker.track(this.boneTexture, 'texture');
          return result;
        }
      };
    } else if (key === 'BatchedMesh' && typeof value === 'function') {
      interface BatchedFields {
        geometry: unknown;
        _matricesTexture: unknown;
        _indirectTexture: unknown;
        _colorsTexture: unknown;
        setInstanceCount(count: number): void;
      }
      const Base = value as unknown as new (...args: never[]) => BatchedFields;
      const trackBatch = (mesh: BatchedFields) => {
        tracker.track(mesh.geometry, 'geometry');
        for (const texture of [mesh._matricesTexture, mesh._indirectTexture, mesh._colorsTexture]) tracker.track(texture, 'texture');
      };
      out[key] = class extends Base {
        constructor(...args: never[]) {
          super(...args);
          trackBatch(this);
        }
        override setInstanceCount(count: number) {
          super.setInstanceCount(count);
          trackBatch(this);
        }
      };
    } else out[key] = value;
  }
  return { ...actual, ...out };
});

import * as THREE from 'three';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { PARK } from '../../src/roads/trafficLogic';
import { Avatar } from '../../src/player/Avatar';
import { avatarGeometryCount } from '../../src/player/avatarRig';
import { avatarOpts } from '../../src/player/Player';
import { DEFAULT_LOOK, sanitizeLook } from '../../src/player/playerLook';
import { generatePerson } from '../../src/people/generator';
import { figureGeometries, PeopleRenderer } from '../../src/people/PeopleRenderer';
import { VehiclePeople, type TrafficOccupantSource, type VehicleOccupantSource } from '../../src/people/VehiclePeople';

const camera = new THREE.PerspectiveCamera();
const dress = { temp: 15, month: 5 };
const emptyCounts = { geometry: 0, material: 0, texture: 0 };

function car(id: number, x = 0, z = 0): VehicleOccupantSource {
  return { carSpec: BODY_SPECS.sedan, pos: { x, y: 0, z }, heading: 0, parked: false, id, home: { x, z } };
}

function trafficCar(id: number, x = 0, z = 0): TrafficOccupantSource {
  return { id, spec: BODY_SPECS.sedan, x, y: 0, z, h: 0, park: PARK.none, izs: null };
}

function prewarmAvatarShares(): void {
  const warm = new Avatar();
  warm.setBoxingGloves('#a83d36');
  warm.setBoxingGloves('#244f79');
  warm.setBoxingHeadguard('#244f79');
  warm.setFocusMitts('#252b30');
  warm.dispose();
}

describe('úklid postav a posádek (#1214)', () => {
  it('100 postav Avatar vznikne, vytvoří texturu kostry a po dispose nic nezůstane', () => {
    prewarmAvatarShares();
    const before = tracker.snapshot();
    const cacheBefore = avatarGeometryCount();
    const avatars: Avatar[] = [];
    for (let i = 0; i < 100; i++) {
      const avatar = Avatar.fromLook(generatePerson(2000 + i, { temp: 8, month: 5 }));
      avatar.mesh.skeleton.computeBoneTexture();
      avatars.push(avatar);
    }
    expect(avatarGeometryCount()).toBeGreaterThan(cacheBefore);
    expect(avatarGeometryCount()).toBeLessThan(cacheBefore + 100);
    for (const avatar of avatars) avatar.dispose();
    expect(avatarGeometryCount()).toBe(cacheBefore);
    expect(tracker.summary(before)).toEqual(emptyCounts);
  });

  it('100 změn vzhledu, stejnokroje, kostýmu a vybavení Avataru nezanechá zdroje', () => {
    prewarmAvatarShares();
    const before = tracker.snapshot();
    const cacheBefore = avatarGeometryCount();
    const bodies = ['man', 'man-broad', 'woman', 'woman-bob', 'senior-man', 'senior-woman'] as const;
    const cuts = ['casual', 'jacket', 'coat', 'skirt'] as const;
    const hairs = ['short', 'crop', 'long', 'bob', 'ponytail', 'bun'] as const;
    const avatar = new Avatar(avatarOpts(sanitizeLook({ ...DEFAULT_LOOK, body: 'man', hair: 'short' }), { tram: 1, ambulance: 1, police: 1 }));
    for (let i = 1; i <= 100; i++) {
      const uniform = i % 4 === 0 ? 'ems-duty' as const : i % 4 === 1 ? 'police-duty' as const : undefined;
      const look = sanitizeLook({
        body: bodies[i % bodies.length], cut: cuts[i % cuts.length], hair: hairs[i % hairs.length],
        top: (i * 0x12345) & 0xffffff, bottom: (i * 0x23456) & 0xffffff,
        sleeves: i % 2 ? 'long' : 'short', legs: i % 3 ? 'covered' : 'bare',
        ...(uniform ? { uniform } : {}),
      });
      if (i % 5 === 0) avatar.setHeroCostume(true);
      if (i % 7 === 0) avatar.setTrafficUniform(true);
      if (i % 11 === 0) avatar.animate(0.016, 0, 'kayak');
      avatar.setLook(avatarOpts(look, { tram: 1, ambulance: 1 + (i % 3), police: 1 + (i % 3) }));
      avatar.mesh.skeleton.computeBoneTexture();
      if (i % 5 === 0) avatar.setHeroCostume(false);
      if (i % 7 === 0) avatar.setTrafficUniform(false);
      avatar.setBoxingGloves(i % 2 ? '#a83d36' : '#244f79');
      avatar.setBoxingHeadguard('#244f79');
      avatar.setFocusMitts('#252b30');
    }
    avatar.dispose();
    expect(avatarGeometryCount()).toBe(cacheBefore);
    expect(tracker.summary(before)).toEqual(emptyCounts);
  });

  it('100 postav v PeopleRenderer (se zvětšením kapacity) po odebrání a dispose nic nezanechá', () => {
    const shared = figureGeometries().flat();
    const before = tracker.snapshot();
    const people = new PeopleRenderer({ capacity: 64 });
    const looks = Array.from({ length: 100 }, (_, i) => generatePerson(3000 + i, { temp: 18, month: 5 }));
    const ids = looks.map((look, i) => people.add(look, (i % 10) * 2, 0, Math.floor(i / 10) * 2));
    people.update(0, camera);
    expect(people.count).toBe(100);
    for (const id of ids) people.remove(id);
    people.update(0, camera);
    expect(people.count).toBe(0);
    people.dispose();
    expect(tracker.summary(before)).toEqual(emptyCounts);
    // sdílené geometrie archetypů vytvořené jednou zůstávají vlastníkům, nikoli úklidu vykreslovače
    expect(shared.every((geometry) => tracker.live.has(geometry))).toBe(true);
  });

  it('100 posádek aut odejde z PeopleRenderer a zůstane nula neuvolněných zdrojů', () => {
    figureGeometries();
    const before = tracker.snapshot();
    const people = new PeopleRenderer({ capacity: 64 });
    const vehiclePeople = new VehiclePeople(people);
    for (let batch = 0; batch < 5; batch++) {
      const cars = Array.from({ length: 20 }, (_, i) => car(batch * 20 + i, (i % 5) * 6 - 12, Math.floor(i / 5) * 6 - 12));
      vehiclePeople.update(cars, [], { x: 0, y: 0, z: 0 }, dress, null);
      expect(vehiclePeople.count).toBe(20);
      expect(people.count).toBeGreaterThanOrEqual(20);
      vehiclePeople.update([], [], { x: 0, y: 0, z: 0 }, dress, null);
      expect(vehiclePeople.count).toBe(0);
      expect(people.count).toBe(0);
    }
    people.dispose();
    expect(tracker.summary(before)).toEqual(emptyCounts);
  });

  it('VehiclePeople vyčistí posádky i při chybějícím oblečení', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const vehiclePeople = new VehiclePeople(people);
    const state = vehiclePeople as unknown as { records: Map<object, unknown> };
    const carHere = car(901, 1, 0);
    vehiclePeople.update([carHere], [], { x: 0, y: 0, z: 0 }, dress, null);
    expect(people.count).toBeGreaterThan(0);
    vehiclePeople.update([], [], { x: 0, y: 0, z: 0 }, null, null);
    expect(vehiclePeople.count).toBe(0);
    expect(people.count).toBe(0);
    expect(state.records.size).toBe(0);
    people.dispose();
  });

  it('odjeté auto a auto odstraněné z provozu po dalším snímku nezůstanou v pomocném fondu', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const vehiclePeople = new VehiclePeople(people);
    const state = vehiclePeople as unknown as { pool: { source: object }[] };
    const driven = car(900, 0, 0);
    const inTraffic = trafficCar(7, 2, 0);
    vehiclePeople.update([driven], [inTraffic], { x: 0, y: 0, z: 0 }, dress, null);
    expect(vehiclePeople.count).toBe(2);
    expect(people.count).toBeGreaterThanOrEqual(2);

    // Další snímek: auto odjelo mimo dosah a auto v provozu bylo odstraněno ze seznamu.
    driven.pos.x = 100;
    vehiclePeople.update([driven], [], { x: 0, y: 0, z: 0 }, dress, null);
    expect(vehiclePeople.count).toBe(0);
    expect(people.count).toBe(0);
    expect(state.pool.some((candidate) => candidate.source === driven)).toBe(false);
    expect(state.pool.some((candidate) => candidate.source === inTraffic)).toBe(false);
    people.dispose();
  });
});
