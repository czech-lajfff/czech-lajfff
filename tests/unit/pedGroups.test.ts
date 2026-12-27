import { preparedTest } from '../lib/preparedTest';
// Skupinky chodců (#1108): velikosti podle studie, složení podle generátoru, místa vedle sebe, děti jen s dospělým.
import { describe, expect, it } from 'vitest';
import { chatSpeakers } from '../../src/city/NpcChat';
import {
  columnSlot, ROW_GAP, squareSlot, groupReach,
  ABREAST, canHold, childrenOut, clearOfBand, followStep, gatherGroup, GROUP_SHARE, groupShare, groupSize, familySlot, groupSlot, groupSpeed,
  MAX_GROUP, PLAY_RADIUS, playTarget, SeedPool, SIDEWALK_LAT,
} from '../../src/city/pedGroupLogic';
import { groupTogether, leaveGroup, type PedGroup } from '../../src/city/pedGroups';
import type { Ped } from '../../src/city/Pedestrians';
import { BODIES, type BodyKind } from '../../src/people/archetypes';
import { bodyOf } from '../../src/people/generator';
import { mulberry32 } from '../../src/core/util';

describe('míjení na náměstí', () => {
  it('protijdoucí dvojice se minou, přitom na sebe dosáhnou a nejdou v zákrytu', () => {
    const offsets = new Set<number>(), gaps = new Set<number>();
    for (let seed = -128; seed < 128; seed++) {
      const a = squareSlot(seed, 0), b = squareSlot(seed, 1), opposite = squareSlot(~seed, 0);
      expect(a.lat + opposite.lat).toBeGreaterThanOrEqual(0.6);
      expect(b.lat - a.lat).toBeGreaterThanOrEqual(ABREAST - 1e-9);
      expect(b.lat).toBeLessThanOrEqual(1.22);
      expect(b.back).toBeLessThan(0.2);
      expect(Math.hypot(b.lat - a.lat, b.back)).toBeLessThanOrEqual(groupReach(2) + 1e-9);
      expect(canHold(b.lat - a.lat, b.back, 0, false)).toBe(true);
      expect(squareSlot(seed).back).toBe(0);
      offsets.add(squareSlot(seed).lat);
      gaps.add(b.back);
    }
    expect(offsets.size).toBeGreaterThan(100);
    expect(gaps.size).toBeGreaterThan(100);
  });
});

describe('velikost skupin', () => {
  it.each(Object.entries(GROUP_SHARE))('podíl lidí ve skupinách odpovídá zadanému podílu, %s', (_, share) => {
    const rnd = mulberry32(9);
    let people = 0, together = 0;
    for (let i = 0; i < 40_000; i++) { const n = groupSize(rnd(), share); people += n; if (n > 1) together += n; expect(n).toBeLessThanOrEqual(MAX_GROUP); }
    expect(Math.abs(together / people - share), String(share)).toBeLessThan(0.025);
  });
  it('při nulovém podílu jde člověk sám', () => {
    expect(groupSize(0.99, 0)).toBe(1);
  });
  it('ráno se dojíždí spíš o samotě, v sobotu v centru se chodí ve skupinách', () => {
    expect(groupShare('core', 7, false)).toBe(GROUP_SHARE.commute);
    expect(groupShare('core', 14, true)).toBe(GROUP_SHARE.busy);
    expect(groupShare('open', 14, false)).toBe(GROUP_SHARE.square);
    expect(groupShare('residential', 14, true)).toBe(GROUP_SHARE.residential);
  });
  it('větší skupina jde pomaleji, ale nestojí', () => {
    expect(groupSpeed(1.2, 1)).toBe(1.2);
    expect(groupSpeed(1.2, 3)).toBeCloseTo(1.12, 6);
    expect(groupSpeed(0.7, 4)).toBeGreaterThanOrEqual(0.75);
  });
});

describe('složení skupin', () => {
  const kindOf = (seed: number): BodyKind => (seed % 100 < 15 ? 'child' : seed % 100 < 35 ? 'senior' : 'adult');
  preparedTest('nemění podíly věku z generátoru a dítě nikdy nejde samo', 4, function* () {
    const rnd = mulberry32(4), count: Record<string, number> = { child: 0, senior: 0, adult: 0 };
    const pool = new SeedPool(() => Math.floor(rnd() * 1e9), kindOf);
    let total = 0;
    for (let i = 0; i < 20_000; i++) {
      if (i % 5000 === 0) yield;
      const party = gatherGroup(pool, groupSize(rnd(), 0.55), 10, true);
      expect(party.length).toBeGreaterThan(0);
      expect(party[0].kind).not.toBe('child');
      const kids = party.filter((p) => p.kind === 'child').length;
      expect(kids).toBeLessThanOrEqual((party.length - kids) * 2);
      for (const p of party) { count[p.kind]++; total++; }
    }
    expect(Math.abs(count.child / total - 0.15)).toBeLessThan(0.01);
    expect(Math.abs(count.senior / total - 0.2)).toBeLessThan(0.01);
  });
  it('děti nezvyšují podíl lidí ve skupinách nad studii', () => {
    // ráno při dojíždění (20 %) se děti s dospělými do podílu nevejdou, tam má přednost, aby nikdo nezmizel
    for (const share of [GROUP_SHARE.residential, GROUP_SHARE.square, GROUP_SHARE.busy]) {
      const rnd = mulberry32(12), pool = new SeedPool(() => Math.floor(rnd() * 1e9), (seed) => (seed % 100 < 10 ? 'child' : seed % 100 < 30 ? 'senior' : 'adult'));
      let people = 0, together = 0;
      for (let i = 0; i < 20_000; i++) { const n = gatherGroup(pool, groupSize(rnd(), share), 10, true).length; people += n; if (n > 1) together += n; }
      expect(Math.abs(together / people - share), String(share)).toBeLessThan(0.04);
    }
  });
  it('v noci jsou venku jen dospělí a poslední volné místo dítě nedostane', () => {
    const rnd = mulberry32(6), pool = new SeedPool(() => Math.floor(rnd() * 1e9), kindOf);
    for (let i = 0; i < 2000; i++) {
      expect(gatherGroup(pool, 3, 10, false).some((p) => p.kind === 'child')).toBe(false);
      const last = gatherGroup(pool, 4, 1, true);
      expect(last).toHaveLength(1); expect(last[0].kind).not.toBe('child');
    }
    expect(gatherGroup(pool, 2, 0, true)).toEqual([]);
    expect([6, 7, 20, 21].map(childrenOut)).toEqual([false, true, true, false]);
  });

  it('vrstevníci mají různá těla, dvojice jsou převážně smíšené a složení davu se nemění', () => {
    const count = (varied: boolean) => {
      const rnd = mulberry32(21), all = new Array(BODIES.length).fill(0);
      const pool = new SeedPool(() => Math.floor(rnd() * 1e9), (seed) => BODIES[bodyOf(seed)].kind);
      let pairs = 0, mixed = 0, twins = 0;
      for (let i = 0; i < 8000; i++) {
        const party = gatherGroup(pool, 2 + (i % 3), 10, true, varied ? bodyOf : undefined), bodies = party.map((p) => bodyOf(p.seed));
        for (const b of bodies) all[b]++;
        if (party.length !== 2 || party.some((p) => p.kind === 'child')) continue;
        pairs++;
        mixed += Number(BODIES[bodies[0]].female !== BODIES[bodies[1]].female);
        twins += Number(bodies[0] === bodies[1]);
      }
      const people = all.reduce((a, b) => a + b, 0);
      return { mixed: mixed / pairs, twins: twins / pairs, shares: all.map((n) => n / people) };
    };
    const plain = count(false), varied = count(true);
    expect(plain.twins).toBeGreaterThan(0.25);
    expect(varied.twins).toBeLessThan(0.08);
    expect(varied.mixed).toBeGreaterThan(plain.mixed + 0.08);
    expect(varied.mixed).toBeLessThan(0.85);
    varied.shares.forEach((x, i) => expect(Math.abs(x - plain.shares[i])).toBeLessThan(0.01));
  });
});

describe('místa ve skupině', () => {
  it('nikdo nestojí v druhém a na chodníku nikdo nevyčnívá do vozovky', () => {
    for (const open of [true, false]) for (const standing of [true, false]) for (const mirror of [true, false]) for (let n = 2; n <= MAX_GROUP; n++) {
      const slots = Array.from({ length: n }, (_, i) => groupSlot(i, n, open, standing, mirror));
      for (let i = 0; i < n; i++) {
        if (!open) expect(Math.abs(slots[i].lat)).toBeLessThanOrEqual(SIDEWALK_LAT + 1e-9);
        for (let j = 0; j < i; j++) expect(Math.hypot(slots[i].lat - slots[j].lat, slots[i].back - slots[j].back), `${open} ${standing} ${n}`).toBeGreaterThanOrEqual(ABREAST - 1e-9);
      }
    }
    // dítě na druhém místě se zrcadlením přesune na opačnou stranu dospělého
    expect(groupSlot(1, 2, false, false).lat).toBeGreaterThan(groupSlot(0, 2, false, false).lat);
    expect(groupSlot(1, 2, false, false, true).lat).toBeLessThan(groupSlot(0, 2, false, false, true).lat);
  });
  it('za ruce se drží jen ti, kdo jdou vedle sebe stejným směrem, a na hranici neblikají', () => {
    expect(canHold(0.7, 0, 0, false)).toBe(true);
    expect(canHold(0.95, 0, 0, false)).toBe(false); expect(canHold(0.95, 0, 0, true)).toBe(true);
    expect(canHold(0.7, 0, Math.PI, true)).toBe(false); expect(canHold(0.2, 0, 0, true)).toBe(false);
  });
  it('opozdilec přidá do kroku, ale neskočí', () => {
    expect(followStep(0.01, 1, 0.1)).toBeCloseTo(0.01, 9);
    expect(followStep(8, 1, 0.1)).toBeCloseTo(0.185, 9);
    expect(followStep(-8, 0, 0.1)).toBeCloseTo(-0.035, 9);
  });
});

describe('dětská hra', () => {
  it('cíl je nedaleko dospělého', () => {
    const rnd = mulberry32(3);
    for (let i = 0; i < 500; i++) { const p = playTarget(10, 20, rnd(), rnd()); expect(Math.hypot(p.x - 10, p.z - 20)).toBeLessThanOrEqual(PLAY_RADIUS + 1e-9); }
  });
  it('cesta přes vozovku nebo podél ní není volná', () => {
    const road = { ax: 0, az: -50, bx: 0, bz: 50 };
    expect(clearOfBand(-6, 0, 6, 0, road, 4)).toBe(false);
    expect(clearOfBand(6, 0, 3, 0, road, 4)).toBe(false);
    expect(clearOfBand(6, 0, 5, 3, road, 4)).toBe(true);
  });
});

describe('mluvčí a členství', () => {
  const people = (...kinds: BodyKind[]) => kinds.map((kind, id) => ({ id, kind }));
  it('rodinnou výměnu začíná dítě, výměnu seniorů říkají jen senioři', () => {
    expect(chatSpeakers(people('adult', 'child'), 'family')!.map((p) => p.kind)).toEqual(['child', 'adult']);
    expect(chatSpeakers(people('adult', 'adult'), 'family')).toBeNull();
    expect(chatSpeakers(people('adult', 'child'), 'adults')).toBeNull();
    expect(chatSpeakers(people('senior', 'adult'), 'seniors')).toBeNull();
    expect(chatSpeakers(people('senior', 'senior'), 'seniors')).toHaveLength(2);
  });
  it('z dvojice po odchodu jednoho skupina nezbude a skupina vyrazí jen celá', () => {
    const make = (n: number) => {
      const members = Array.from({ length: n }, (_, i) => ({ x: i, z: 0, xing: null, hazard: { active: false } }) as unknown as Ped);
      const group: PedGroup = { members, origin: 'local', language: 'cs', place: { kind: 'street' }, standUntil: 0, speaker: members[0], quietUntil: 0 };
      for (const p of members) p.group = group;
      return { group, members };
    };
    const pair = make(2); leaveGroup(pair.members[0]);
    expect(pair.members.map((p) => p.group)).toEqual([undefined, undefined]);
    const three = make(3);
    expect(groupTogether(three.group)).toBe(true);
    three.members[2].x = 9; expect(groupTogether(three.group)).toBe(false);
    leaveGroup(three.members[0]);
    expect(three.group.members).toHaveLength(2); expect(three.group.speaker).toBeNull();
  });
});

describe('dvojstup za vedoucím', () => {
  it('dvojice vedle sebe v rozestupu řad, lichý uprostřed, v úzkém místě zástup', () => {
    const five = [0, 1, 2, 3, 4].map((i) => columnSlot(i, 5));
    for (const row of [0, 2]) {
      expect(five[row + 1].lat - five[row].lat).toBeCloseTo(ABREAST);
      expect(five[row + 1].back).toBe(five[row].back);
    }
    expect(five[2].back).toBeCloseTo(ROW_GAP);
    expect(five[4]).toEqual({ lat: 0, back: 2 * ROW_GAP });
    expect([0, 1, 2].map((i) => columnSlot(i, 3, true).lat)).toEqual([0, 0, 0]);
  });

  it('v rodině jde každé dítě vedle dospělého, ne za ním, a nikdo nestojí na druhém ani mimo chodník', () => {
    const parties = ['acc', 'aac', 'aca', 'aacc', 'acac', 'acca', 'aaac'];
    for (const party of parties) for (const open of [true, false]) for (const mirror of [true, false]) {
      const kinds = [...party].map((k) => ({ kind: k === 'c' ? 'child' as const : 'adult' as const })), at = kinds.map((_, i) => familySlot(i, kinds, open, false, mirror));
      at.forEach((s, i) => {
        if (!open) expect(Math.abs(s.lat)).toBeLessThanOrEqual(SIDEWALK_LAT + 1e-9);
        at.forEach((o, k) => { if (k > i) expect(Math.hypot(s.lat - o.lat, s.back - o.back), party).toBeGreaterThan(0.5); });
        if (kinds[i].kind === 'child') expect(at.some((o, k) => kinds[k].kind === 'adult' && Math.abs(s.back - o.back) < 0.35 && Math.abs(s.lat - o.lat) < 0.8), `${party} ${open}`).toBe(true);
      });
      expect(at[0].back).toBe(0);
    }
  });
  it('skupina bez dětí a hovor na místě se nemění', () => {
    for (const kinds of [[{ kind: 'adult' as const }, { kind: 'adult' as const }, { kind: 'senior' as const }]]) kinds.forEach((_, i) => expect(familySlot(i, kinds, true, false)).toEqual(groupSlot(i, 3, true, false)));
    const kinds = [{ kind: 'adult' as const }, { kind: 'child' as const }, { kind: 'child' as const }];
    kinds.forEach((_, i) => expect(familySlot(i, kinds, true, true)).toEqual(groupSlot(i, 3, true, true)));
  });
});
