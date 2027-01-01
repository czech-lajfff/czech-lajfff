import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { keepPart, packCoach, packFleet } from '../../src/vehicles/ultra/shellPack';
import { LAMPS_OFF, UltraCars } from '../../src/vehicles/ultra/UltraCars';

const BODY = 'modern-0';

describe('podrobný vůz MHD: skla zůstávají v základní dávce', () => {
  const base = new UltraCars(packFleet([packCoach(BODY, 'mid'), keepPart(packCoach(BODY, 'near'), 'glass')]));
  const fine = new UltraCars(packFleet([keepPart(packCoach(BODY, 'near'), 'solid')]), 'fine', false, 2);
  const [solid, glass] = base.group.children as THREE.BatchedMesh[], [fineSolid, fineGlass] = fine.group.children as THREE.BatchedMesh[];
  const source = base.source(), detail = fine.source();
  const add = (d2: number, to?: typeof detail) => {
    base.frame(); fine.frame(); source.begin(); detail.begin();
    source.add(BODY, new THREE.Matrix4(), new THREE.Color(), d2, 0, 0, 0, undefined, LAMPS_OFF, true, 0, to);
    source.end(); detail.end();
    return source.slots[0];
  };

  it('než je dávka hotová, kreslí se střední model celý', () => {
    const id = add(4);
    expect([solid.getVisibleAt(id), glass.getVisibleAt(id)]).toEqual([true, true]);
    expect([solid.getGeometryIdAt(id), glass.getGeometryIdAt(id)]).toEqual([0, 0]);
  });

  it('zblízka jsou skla podrobná v základní dávce a díly v dávce po druzích', () => {
    const id = add(4, detail), near = detail.slots[0];
    expect([solid.getVisibleAt(id), glass.getVisibleAt(id), glass.getGeometryIdAt(id)]).toEqual([false, true, 1]);
    expect([fineSolid.getVisibleAt(near), fineGlass.getVisibleAt(near)]).toEqual([true, false]);
  });

  it('po oddálení se vrátí střední model', () => {
    const id = add(20 * 20, detail);
    expect([solid.getVisibleAt(id), solid.getGeometryIdAt(id), glass.getGeometryIdAt(id)]).toEqual([true, 0, 0]);
    expect(detail.count).toBe(0);
  });
});
