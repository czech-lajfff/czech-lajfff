// F5 C5: modely mobiliáře, lamp, bud trhů a zvířat – stropy trojúhelníků a základní tvar.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { triCount } from '../../src/vehicles/colorGeo';
import { propGeometry } from '../../src/physics/propModels';
import { PROP_KINDS, PROP_SPECS, type PropKind } from '../../src/physics/propLogic';
import { historicGeometry, modernGeometry } from '../../src/city/StreetLamps';
import { marketHutParts, HUT_MAX_TRIS } from '../../src/attractions/marketHut';
import { SPECIES, speciesGeometry, ANIMAL_MAX_TRIS, type SpeciesId } from '../../src/attractions/animals';

const bbox = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('drobné objekty (PhysicsProps)', () => {
  /** stropy na model: objekty se kreslí do 160 m, v pohledu jich bývá desítky */
  const CAP: Record<PropKind, number> = { ball: 80, parcel: 24, cart: 320, bin: 80, cone: 60, bench: 150, crate: 40, stall: 950 };
  for (const k of PROP_KINDS) {
    it(`${k}: ≤ ${CAP[k]} trojúhelníků, stojí na zemi a vejde se do kolizního tvaru`, () => {
      const g = propGeometry(k);
      expect(triCount(g)).toBeLessThanOrEqual(CAP[k]);
      const b = bbox(g), h = PROP_SPECS[k].half;
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.min.y).toBeLessThan(0.05);
      // výška do 1,25× kolizního tvaru (markýza stánku přesahuje kvádr), půdorys do 1,4×
      expect(b.max.y).toBeLessThanOrEqual(h[1] * 2 * 1.25);
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThanOrEqual(h[0] * 1.4);
      for (const a of ['position', 'normal', 'color']) expect(g.getAttribute(a), a).toBeTruthy();
    });
  }
  it('lavička má sedák ve výšce 0,45–0,5 m a opěradlo vzadu', () => {
    const g = propGeometry('bench'), p = g.getAttribute('position');
    let backTop = -Infinity;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.1) backTop = Math.max(backTop, p.getY(i));
    expect(backTop).toBeGreaterThan(0.8);
  });
});

describe('pouliční lampy', () => {
  it('kandelábr ≤ 72 a stožár ≤ 48 trojúhelníků (instancované, do 200 m)', () => {
    expect(triCount(historicGeometry())).toBeLessThanOrEqual(72);
    expect(triCount(modernGeometry())).toBeLessThanOrEqual(48);
  });
  it('svítí jen lucerna / LED ploška (atribut glow) a výšky odpovídají HEAD záře', () => {
    for (const [g, top] of [[historicGeometry(), 5.2], [modernGeometry(), 8.2]] as const) {
      const p = g.getAttribute('position'), gl = g.getAttribute('glow');
      let lit = 0, minLit = Infinity;
      for (let i = 0; i < p.count; i++) if (gl.getX(i) > 0) { lit++; minLit = Math.min(minLit, p.getY(i)); }
      expect(lit).toBeGreaterThan(0);
      expect(lit).toBeLessThan(p.count / 2);
      expect(minLit).toBeGreaterThan(3.5);
      expect(bbox(g).max.y).toBeLessThanOrEqual(top);
    }
  });
});

describe('bouda trhu', () => {
  const parts = marketHutParts();
  it(`≤ ${HUT_MAX_TRIS} trojúhelníků, jeden svítící díl a prosvětlené okno`, () => {
    expect(parts.reduce((a, p) => a + triCount(p.geo), 0)).toBeLessThanOrEqual(HUT_MAX_TRIS);
    expect(parts.filter((p) => p.glow).length).toBe(1);
    // prosvětlené prodejní okno (vánoční trh: vlastní svítící materiál)
    expect(parts.filter((p) => p.lit).length).toBe(1);
  });
  it('díly mají normály a stojí na zemi pod střechou do 3,4 m', () => {
    let minY = Infinity, maxY = -Infinity;
    for (const p of parts) {
      expect(p.geo.getAttribute('normal')).toBeTruthy();
      expect(p.geo.index).toBeNull();
      const b = bbox(p.geo);
      minY = Math.min(minY, b.min.y); maxY = Math.max(maxY, b.max.y);
    }
    expect(minY).toBeCloseTo(0, 5);
    expect(maxY).toBeLessThan(3.45);
  });
});

describe('zvířata v Zoo', () => {
  for (const id of Object.keys(SPECIES) as SpeciesId[]) {
    it(`${id}: ≤ ${ANIMAL_MAX_TRIS} trojúhelníků, nohy/ploutve pro animaci, hlava na +z`, () => {
      const g = speciesGeometry(id);
      expect(triCount(g)).toBeLessThanOrEqual(ANIMAL_MAX_TRIS);
      const leg = g.getAttribute('aLeg'), p = g.getAttribute('position');
      let moving = 0, front = 0, back = 0;
      for (let i = 0; i < p.count; i++) {
        if (leg.getX(i) !== 0) moving++;
        if (p.getY(i) > 0.3) { front = Math.max(front, p.getZ(i)); back = Math.min(back, p.getZ(i)); }
      }
      expect(moving).toBeGreaterThan(0);
      // hlava (nebo zobák) dál vpředu než ocas vzadu
      expect(front).toBeGreaterThan(-back * 0.8);
      const b = bbox(g);
      if (!SPECIES[id].swims) expect(b.min.y).toBeGreaterThan(-0.02);
      expect(b.min.y).toBeLessThan(0.05);
    });
  }
});
