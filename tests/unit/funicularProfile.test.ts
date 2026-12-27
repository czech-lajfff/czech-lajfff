// Podélný profil trati lanovky na Petřín: sklon nejvýš skutečných 296 ‰ bez skoků, stanice ve výšce podle DMR, trať nikde pod terénem
// ani ve vzduchu a most u Nebozízku, po kterém i pod kterým se dá projít.
import { expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { Player } from '../../src/player/Player';
import { PETRIN_LINE } from '../../src/data/petrinHeights';
import { petrinAt, petrinAxis, petrinPoint } from '../../src/world/petrinCut';
import { BRIDGE, DECK_TOP } from '../../src/transit/funicularProfile';
import { BRIDGE_PIERS, bridgeArea, HEADROOM } from '../../src/transit/funicularBridge';
import { SLAB_HALF, trackBed, type TrackPoint } from '../../src/transit/funicularTrack';
import { FUNICULAR_DOCK, FUNICULAR_ROUTE_METRES, funicularPassingOffset } from '../../src/transit/funicularDutyLogic';
import { at, bridge, drawn, ground, low, profile, stations, track, upper } from './lib/funicularSite';

const rail = (s: number) => ground(...at(s, 0));

it('sklon nikde nepřekročí skutečných 296 ‰ a lomy jsou zaoblené', () => {
  // za 483. metrem je zadní stěna haly
  for (let s = 6; s < 477; s += 1) {
    const [a, b, c] = [rail(s), rail(s + 3), rail(s + 6)];
    expect((b - a) / 3, `${s} m`).toBeLessThan(PETRIN_LINE.grade + 0.0005);
    expect(Math.abs((c - b) - (b - a)) / 3, `lom ${s + 3} m`).toBeLessThan(0.03);
  }
});

it('mez sklonu platí i na kratších úsecích, v ose po deseti centimetrech a na druhé koleji výhybny po půl metru', () => {
  const siding = (s: number) => ground(...at(s, funicularPassingOffset(s * FUNICULAR_ROUTE_METRES / track.length, FUNICULAR_ROUTE_METRES, 1)));
  let axis = 0, second = 0;
  for (let s = 6; s < 477; s += 0.1) { axis = Math.max(axis, (rail(s + 0.1) - rail(s)) * 10); second = Math.max(second, (siding(s + 0.5) - siding(s)) * 2); }
  expect(axis).toBeLessThan(PETRIN_LINE.grade + 0.0005); expect(second).toBeLessThan(PETRIN_LINE.grade + 0.0005);
});

it('stanice jsou ve výšce podle DMR a převýšení odpovídá údaji dopravce do metru', () => {
  const top = rail(track.length - FUNICULAR_DOCK['Petřín']), stop = petrinAt(stations.get('Nebozízek')!.pose.x, stations.get('Nebozízek')!.pose.z).s;
  expect(top).toBeCloseTo(137.3, 0); expect(rail(stop)).toBeCloseTo(85.1, 0);
  expect(Math.abs(top - rail(1.75) - 126.19)).toBeLessThan(1);
});

it('terén nikde neprorůstá deskou a bok desky mimo most vždy dosáhne na zem', () => {
  for (let s = 81; s < BRIDGE[1]; s += 0.8) for (let u = -SLAB_HALF; u <= SLAB_HALF; u += 0.46) { const [x, z] = at(s, u); expect(ground(x, z) - drawn(x, z), `${s.toFixed(1)} ${u.toFixed(1)}`).toBeGreaterThan(-0.02); }
  const pts: TrackPoint[] = Array.from({ length: Math.floor(track.length / 1.5) }, (_, i) => { const [x, z, h] = track.sample(i * 1.5); return { x, z, nx: Math.cos(h), nz: -Math.sin(h), s: i * 1.5 }; });
  let sides = 0;
  trackBed(pts, ground, (_x, _z, p, _c, n) => {
    if (n[1] || Math.abs(n[0]) > 0.9) return;
    for (let i = 0; i < p.length; i += 3) {
      const { s } = petrinAt(p[i], p[i + 2]), y = p[i + 1];
      if (s < 84 || s > BRIDGE[0] - 1.5 || y > ground(p[i], p[i + 2]) - 0.1) continue;
      sides++; expect(y, `bok ${s.toFixed(1)}`).toBeLessThan(drawn(p[i], p[i + 2]));
    }
  }, undefined, (x, z, y) => profile.foot(x, z, y));
  expect(sides).toBeGreaterThan(400);
});

it('pod mostem i plošinou projde na obou cestách dospělý a pilíře v cestách nestojí', () => {
  // osy cest z OSM přes trať: 1234073358 a 8111324
  for (const [a, b] of [[[303, -3.2], [301, 6.6]], [[313, -5.8], [312, 7]]]) for (let t = 0; t <= 1; t += 0.05) for (const w of [-0.8, 0, 0.8]) {
    const s = a[0] + (b[0] - a[0]) * t + w, u = a[1] + (b[1] - a[1]) * t, [x, z] = petrinPoint(s, u), over = [profile.deck(x, z), stations.get('Nebozízek')!.sides[0].deck(x, z)];
    for (const d of over) if (d) { expect(d.soffit, `plné těleso v cestě ${s.toFixed(1)}`).toBeDefined(); expect(d.soffit! - drawn(x, z), `${s.toFixed(1)} ${u.toFixed(1)}`).toBeGreaterThan(HEADROOM); }
  }
  for (const p of BRIDGE_PIERS) for (const path of [302, 312.5]) expect(Math.abs(p - path)).toBeGreaterThan(2);
});

it('most drží rozpočet, má zábradlí po obou stranách a celý leží u trati', () => {
  // proti stavu před profilem (zářez 3 280, nástupiště Nebozízek 646 a Petřín 394) nejvýš 2 000 trojúhelníků navíc
  const now = [bridge, upper, ...['Nebozízek', 'Petřín'].flatMap((n) => stations.get(n)!.sides)].reduce((n, g) => n + g.position.length / 9, 0);
  expect(now - 3280 - 646 - 394).toBeLessThan(2000);
  for (let i = 0; i < bridge.position.length; i += 3) { const { s, u } = petrinAt(bridge.position[i], bridge.position[i + 2]); expect(Math.abs(u - petrinAxis(s))).toBeLessThan(SLAB_HALF + 0.05); expect(s).toBeGreaterThan(285); expect(s).toBeLessThan(BRIDGE[1] + 0.1); }
});

const world = (): Collision => {
  const bbox = { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, col = new Collision({ bbox, heightAt: drawn, water: { pool: () => 0 } } as never, { walls: [], parapets: [], deckAt: () => null } as never);
  col.trenchFloor = (x, z) => low.height(x, z) ?? upper.height(x, z);
  const [side] = stations.get('Nebozízek')!.sides;
  col.railDecks.push((x, z) => profile.deck(x, z), (x, z) => side.deck(x, z)); col.railDeckBounds = profile.deckArea(); col.railDeckArea = bridgeArea();
  col.addSegs('most', bridge.segs); col.addSegs('nástupiště', side.segs); col.addSegs('zářez', upper.segs);
  return col;
};
const input = { uiOpen: false, axis: (_n: string, p: string) => Number(p === 'KeyW'), isDown: () => false, pressed: () => false };
const walker = (col: Collision, from: readonly [number, number], y?: number) => { const p = new Player(input as never, col); p.spawn(from[0], from[1], 0, y); return p; };
const go = (p: Player, to: readonly [number, number], each: () => void = () => {}): boolean => {
  for (let n = 0; n < 900 && Math.hypot(to[0] - p.pos.x, to[1] - p.pos.z) > 0.6; n++) { p.update(1 / 60, Math.atan2(to[0] - p.pos.x, to[1] - p.pos.z)); each(); }
  return Math.hypot(to[0] - p.pos.x, to[1] - p.pos.z) <= 0.6;
};

it('hráč projde pod mostem i pod nástupištěm po zemi a na mostě stojí na desce', () => {
  const col = world(), low1 = petrinPoint(303, -6), low2 = petrinPoint(301, 7), p = walker(col, low1, drawn(...low1));
  for (const to of [low2, low1]) expect(go(p, to, () => expect(p.pos.y - drawn(p.pos.x, p.pos.z), 'noha na zemi').toBeLessThan(0.4)), 'pod mostem').toBe(true);
  const deck = petrinPoint(330, petrinAxis(330)), up = petrinPoint(355, petrinAxis(355)), q = walker(col, deck, profile.axis(330) + DECK_TOP);
  expect(go(q, up, () => expect(q.pos.y - profile.axis(petrinAt(q.pos.x, q.pos.z).s)).toBeCloseTo(DECK_TOP, 0))).toBe(true);
  // zábradlí nepustí přes okraj a výskok pod deskou skončí u podhledu
  expect(go(q, petrinPoint(355, -9))).toBe(false); expect(q.pos.y).toBeGreaterThan(profile.axis(350));
  const [x, z] = petrinPoint(302, 0), y = drawn(x, z), soffit = profile.deck(x, z)!.soffit!;
  expect(col.limitAscent(x, z, y, y + 1.2)).toBeCloseTo(Math.max(y, soffit - 1.8), 3);
});

it('pod nízký okraj mostu se nikde nevejde hlavou do betonu, obě cesty zůstávají volné v celé šířce', () => {
  const col = world(), across = (s: number, u: number) => petrinPoint(s, petrinAxis(s) + u);
  let least = Infinity;
  const clear = (p: Player) => { const d = profile.deck(p.pos.x, p.pos.z); if (d?.soffit !== undefined && p.pos.y < d.soffit) least = Math.min(least, d.soffit - p.pos.y); };
  for (let s = 300; s < 363; s += 4.5) for (const side of [-1, 1]) { const from = across(s, 4 * side), p = walker(col, from, drawn(...from)); go(p, across(s, -4 * side), () => clear(p)); }
  // z cesty podél mostu dolů k opěře i nahoru do nízkého místa
  for (const to of [across(296, 1), across(366, 0), across(328, 1.8)]) { const from = across(314, 0), p = walker(col, from, drawn(...from)); go(p, to, () => clear(p)); expect(p.pos.y).toBeLessThan(profile.axis(petrinAt(p.pos.x, p.pos.z).s)); }
  expect(least).toBeGreaterThan(HEADROOM - 0.1);
  for (const [a, b] of [[[303, -3.4], [301, 6.6]], [[313, -5.8], [312, 7]]]) for (const w of [-0.6, 0, 0.6]) {
    const from = petrinPoint(a[0] + w, a[1]), to = petrinPoint(b[0] + w, b[1]), p = walker(col, from, drawn(...from));
    expect(go(p, to) && go(p, from), `cesta ${a[0]} ${w}`).toBe(true);
  }
});

it('deska nesahá za svůj viditelný okraj a vrstvy leží celé v okolí pro rychlé odmítnutí', () => {
  const col = world(), [side] = stations.get('Nebozízek')!.sides, d = side.treads[0].a + 0.15, [x, z] = side.world(2.5, d), step = side.heightAt(x, z)!;
  expect(col.groundAt(x, z).y).toBeCloseTo(step, 3); expect(col.rayDistance3d(x, step + 1.6, z, x, step + 3, z)).toBeNull();
  const box = profile.deckArea();
  for (let s = 60; s < 370; s += 1.3) for (let u = -10; u < 14; u += 0.4) {
    const [px, pz] = petrinPoint(s, petrinAxis(s) + u);
    if (profile.deck(px, pz) || side.deck(px, pz)) expect(px > box[0] && px < box[2] && pz > box[1] && pz < box[3], `${s} ${u}`).toBe(true);
  }
});

it('z nástupiště Nebozízek se po schodech dojde na cestu a zpátky a dolní konec je zavřený', () => {
  const col = world(), [side] = stations.get('Nebozízek')!.sides, doors = side.treads.filter((t) => t.door), mid = 2.1, last = doors[3], from = side.world(mid, (last.a + last.b) / 2);
  const p = walker(col, from, last.y), plate = side.world(3.3, last.a - 9.7), head = side.world(3.3, side.treads[0].a - 0.8), path = petrinPoint(312.3, 5);
  expect(Math.abs(p.pos.y - last.y)).toBeLessThan(0.06);
  expect(go(p, side.world(mid, -5.7)) && go(p, plate) && go(p, head) && go(p, path), 'na cestu').toBe(true);
  expect(Math.abs(p.pos.y - drawn(p.pos.x, p.pos.z))).toBeLessThan(0.2);
  expect(go(p, head) && go(p, plate) && go(p, side.world(mid, -5.2)) && go(p, from), 'zpátky').toBe(true);
  expect(p.pos.y).toBeCloseTo(last.y, 1);
  expect(go(p, side.world(mid, last.b + 3)), 'přes dolní konec').toBe(false); expect(p.pos.y).toBeCloseTo(last.y, 1);
});

it('paprsek kamery se zastaví o podhled mostu a na desku ji zespodu nic nezvedne', () => {
  const col = world(), [x, z] = petrinPoint(302, 0), y = drawn(x, z), { soffit, y: top } = profile.deck(x, z)!;
  const hit = col.rayDistance3d(x, y + 1.6, z, x, top + 1, z)!;
  expect(hit).toBeGreaterThan(0.2); expect(y + 1.6 + hit).toBeLessThanOrEqual(soffit! + 1e-6);
  expect(col.rayDistance3d(x, y + 1.6, z, ...((): [number, number, number] => { const [a, b] = petrinPoint(303, -5); return [a, drawn(a, b) + 1.7, b]; })())).toBeNull();
  expect(col.groundAt(x, z, soffit! - 0.12).y).toBeCloseTo(y, 2); expect(col.groundAt(x, z, top).y).toBeCloseTo(top, 3);
});
