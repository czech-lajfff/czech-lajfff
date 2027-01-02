// Zaparkovaná auta podél ulic (#213): strany podle tagů OSM a pravidla, místa podél ulice, vzhled a model na dálku.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
// @ts-expect-error pipeline je čisté JS bez typů
import { parkingSides, parkingSlots, PARK_STEP } from '../../tools/lib/parking.mjs';
import { decodeTile, encodeTile } from '../../src/data/worldCodec.mjs';
import { ultraMode } from '../../src/render/ultraMode';
import { parkedLook, parkedCarMesh, slotKey, slotsDiffer } from '../../src/vehicles/StreetParking';
import { CAR_BODIES, BODY_SPECS } from '../../src/vehicles/carSpecs';

describe('stání: strany podle tagů', () => {
  it('nové schéma parking:*, omezení a staré parking:lane:*', () => {
    expect(parkingSides({ 'parking:both': 'lane' }, 'residential')).toEqual({ left: true, right: true });
    expect(parkingSides({ 'parking:left': 'no', 'parking:right': 'half_on_kerb' }, 'tertiary')).toEqual({ left: false, right: true });
    expect(parkingSides({ 'parking:both': 'no' }, 'residential')).toEqual({ left: false, right: false });
    expect(parkingSides({ 'parking:both': 'lane', 'parking:both:restriction': 'no_stopping' }, 'secondary')).toEqual({ left: false, right: false });
    expect(parkingSides({ 'parking:both': 'separate' }, 'residential')).toEqual({ left: true, right: true });
    expect(parkingSides({ 'parking:lane:right': 'parallel', 'parking:lane:left': 'no_stopping' }, 'residential')).toEqual({ left: false, right: true });
    // jen jedna strana s tagem: druhá bez stání
    expect(parkingSides({ 'parking:right': 'lane' }, 'residential')).toEqual({ left: false, right: true });
  });
  it('omezení strany platí i při základu both, v novém i starém schématu (tagy z parking-orientation)', () => {
    const tags = JSON.parse(readFileSync(new URL('../fixtures/pipeline/parking-orientation.json', import.meta.url), 'utf8')).elements[0].tags;
    expect(tags).toMatchObject({ 'parking:both': 'street_side', 'parking:right:orientation': 'diagonal' });
    expect(parkingSides({ ...tags, 'parking:left:restriction': 'no_stopping' }, 'residential')).toEqual({ left: false, right: true });
    expect(parkingSides({ ...tags, 'parking:both:restriction': 'no_parking' }, 'residential')).toEqual({ left: false, right: false });
    // omezení strany má přednost před omezením both
    expect(parkingSides({ ...tags, 'parking:both:restriction': 'no_stopping', 'parking:right:restriction': 'loading_only' }, 'residential'))
      .toEqual({ left: false, right: true });
    expect(parkingSides({ 'parking:lane:both': 'parallel', 'parking:lane:left:restriction': 'no_stopping' }, 'residential'))
      .toEqual({ left: false, right: true });
    expect(parkingSides({ 'parking:lane:both': 'parallel', 'parking:lane:both:restriction': 'no_parking' }, 'residential'))
      .toEqual({ left: false, right: false });
  });
  it('pravidlo bez tagů: obytné ulice ano, hlavní a uzavřené ne', () => {
    expect(parkingSides({}, 'residential')).toEqual({ left: true, right: true });
    expect(parkingSides({ lanes: '1', oneway: 'yes' }, 'tertiary')).toEqual({ left: true, right: true });
    expect(parkingSides({ lanes: '4' }, 'tertiary')).toEqual({ left: false, right: false });
    expect(parkingSides({}, 'secondary')).toEqual({ left: false, right: false });
    expect(parkingSides({ motor_vehicle: 'delivery' }, 'residential')).toEqual({ left: false, right: false });
    expect(parkingSides({ service: 'driveway' }, 'residential')).toEqual({ left: false, right: false });
  });
});

describe('stání: místa podél ulice', () => {
  it('ulice na východ: vlevo = sever (−z), auta po směru své strany, rozestup PARK_STEP', () => {
    const left = parkingSlots([0, 0, 60, 0], 1, 4, () => false), right = parkingSlots([0, 0, 60, 0], -1, 4, () => false);
    expect(left.length / 3).toBe(Math.floor((60 - PARK_STEP / 2) / PARK_STEP) + 1);
    for (let i = 0; i < left.length; i += 3) expect(left[i + 1]).toBe(-4);
    for (let i = 0; i < right.length; i += 3) expect(right[i + 1]).toBe(4);
    // vpravo jede (a stojí) po směru cesty = na východ (+x), vlevo proti
    expect(Math.sin(right[2])).toBeCloseTo(1, 5);
    expect(Math.sin(left[2])).toBeCloseTo(-1, 5);
    expect(left[3] - left[0]).toBeCloseTo(PARK_STEP, 1);
  });
  it('rozestup pokračuje přes zalomení a zablokovaná místa se vynechají', () => {
    const all = parkingSlots([0, 0, 10, 0, 10, 30], -1, 4, () => false);
    const some = parkingSlots([0, 0, 10, 0, 10, 30], -1, 4, (_x: number, _z: number, cx: number) => cx < 5);
    expect(some.length).toBeLessThan(all.length);
    expect(all.length / 3).toBe(Math.floor((40 - PARK_STEP / 2) / PARK_STEP) + 1);
  });
});

describe('stání: data a modely', () => {
  it('kodek: auta a strany se stáním u silnice', () => {
    const t = decodeTile(encodeTile({
      tx: 0, tz: 0, buildings: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [], furn: [],
      roads: [{ id: 1, p: [0, 0, 50, 0], w: 6.5, t: 'residential', pkL: 1, pkT: 1 }],
      cars: [10, -3.6, 3.1, 16, -3.6, 3.1],
    }));
    expect(t.roads[0].pkL).toBe(1);
    expect(t.roads[0].pkR).toBeUndefined();
    expect(t.roads[0].pkT).toBe(1);
    expect(t.cars!.length).toBe(6);
    expect(t.cars![1]).toBeCloseTo(-3.6, 4);
    expect(t.cars![2]).toBeCloseTo(3.1, 1);
  });
  it('vzhled podle polohy je stálý a pestrý', () => {
    expect(parkedLook(12.3, -45.6)).toEqual(parkedLook(12.3, -45.6));
    const bodies = new Set<string>(), colors = new Set<string>();
    for (let i = 0; i < 200; i++) { const l = parkedLook(i * 5.9, 3.6); bodies.add(l.body); colors.add(l.color); }
    expect(bodies.size).toBeGreaterThanOrEqual(4);
    expect(colors.size).toBeGreaterThanOrEqual(8);
  });
  it('auto těsně u kamery: hrubá karoserie, kola o 12 dílech a disky, jinak nic navíc', () => {
    for (const b of ['hatchback', 'sedan', 'suv', 'estate', 'mpv', 'coupe', 'liftback'] as const) {
      const wheels = parkedCarMesh(b, 0), near = parkedCarMesh(b, 1);
      expect((wheels.verts - near.verts) / 3, b).toBe(180);
      // pneumatika má stejný poloměr i spodek jako kola řízeného auta
      const low = (m: typeof near) => { let y = Infinity; for (let i = 1; i < m.pos.length; i += 3) y = Math.min(y, m.pos[i]); return y; };
      expect(low(wheels), b).toBeCloseTo(low(near), 4);
    }
  });
  it('model na dálku v Ultra: profil auta s nejvýš 32 trojúhelníky, plošky ven, tmavý spodek až na zem', () => {
    vi.spyOn(ultraMode, 'active', 'get').mockReturnValue(true);
    try {
      for (const b of CAR_BODIES) {
        const far = parkedCarMesh(b, 2), s = BODY_SPECS[b];
        expect(far.verts / 3, b).toBeLessThanOrEqual(32);
        let minY = Infinity, maxY = 0, maxX = 0, maxZ = 0, painted = 0;
        for (let v = 0; v < far.verts; v++) {
          const [x, y, z] = [far.pos[v * 3], far.pos[v * 3 + 1], far.pos[v * 3 + 2]];
          minY = Math.min(minY, y); maxY = Math.max(maxY, y); maxX = Math.max(maxX, Math.abs(x)); maxZ = Math.max(maxZ, Math.abs(z));
          painted += far.paint[v];
          // normála míří od osy auta: bok do strany, čelo a záď podél osy, vršek nahoru
          const out = far.nrm[v * 3] * x + far.nrm[v * 3 + 1] * (y - s.shape.sill / 2) + far.nrm[v * 3 + 2] * z;
          expect(out, `${b} vrchol ${v}`).toBeGreaterThan(0);
        }
        expect(minY, b).toBeCloseTo(0, 3);
        expect(maxY, b).toBeCloseTo(s.shape.roof, 3);
        expect(maxX, b).toBeCloseTo(s.width / 2, 3);
        expect(maxZ, b).toBeCloseTo(s.length / 2, 3);
        expect(painted, b).toBeGreaterThan(0);
      }
    } finally { vi.restoreAllMocks(); }
  });
  it('model na dálku: 40 trojúhelníků, rozměry karoserie, lak jen na spodku, tmavá kola na zemi', () => {
    for (const b of CAR_BODIES) {
      const far = parkedCarMesh(b, 2), near = parkedCarMesh(b, 1), s = BODY_SPECS[b];
      expect(far.verts / 3, b).toBe(40);
      let maxX = 0;
      for (let v = 0; v < far.verts; v++) {
        const [x, y, z] = [far.pos[v * 3], far.pos[v * 3 + 1], far.pos[v * 3 + 2]];
        maxX = Math.max(maxX, Math.abs(x));
        if (y > s.shape.sill - 1e-4) continue;
        // pod prahem je jen tmavé kolo u nápravy
        expect(far.paint[v], `${b} vrchol ${v}`).toBe(0);
        expect(Math.abs(Math.abs(z) - s.axleZ), `${b} vrchol ${v}`).toBeLessThanOrEqual(s.wheelRadius * 1.1 + 1e-4);
        // plošky kol míří ven od středu svého bloku
        const out = far.nrm[v * 3] * x + far.nrm[v * 3 + 2] * (z - Math.sign(z) * s.axleZ);
        expect(out, `${b} vrchol ${v}`).toBeGreaterThan(0);
      }
      expect(maxX, b).toBeCloseTo(s.width / 2, 3);
      expect(near.verts / 3, b).toBeLessThanOrEqual(150);
      let maxZ = 0, maxY = 0, minY = Infinity;
      for (let i = 0; i < far.pos.length; i += 3) {
        maxZ = Math.max(maxZ, far.pos[i + 2]);
        maxY = Math.max(maxY, far.pos[i + 1]);
        minY = Math.min(minY, far.pos[i + 1]);
      }
      expect(maxZ * 2, b).toBeCloseTo(s.length * 0.98, 1);
      expect(maxY, b).toBeLessThanOrEqual(s.height + 0.05);
      expect(minY, `${b} LOD2 se nesmí vznášet nad vozovkou`).toBeCloseTo(0, 3);
      expect(far.paint.some((p) => p === 1) && far.paint.some((p) => p === 0), b).toBe(true);
    }
  });
});

describe('uvolněná místa', () => {
  it('přestavbu vyvolá jen rozdíl v dosahu', () => {
    const near = slotKey(-12.34, 5), far = slotKey(400, -20), both = slotKey(1, 1);
    expect(slotsDiffer(new Set([both]), new Set([both, far]), 0, 0, 190)).toBe(false);
    expect(slotsDiffer(new Set([both]), new Set([both, near]), 0, 0, 190)).toBe(true);
    expect(slotsDiffer(new Set([both, near]), new Set([both]), 0, 0, 190)).toBe(true);
    expect(slotsDiffer(new Set([far]), new Set([far]), 400, 0, 190)).toBe(false);
  });
});
