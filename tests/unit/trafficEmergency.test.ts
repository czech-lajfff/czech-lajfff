// Vozidla IZS se sirénou (F5 A3): čistá logika (src/roads/trafficLogic.ts, src/audio/siren.ts) a simulace dopravní AI
// (src/roads/Traffic.ts) na syntetických grafech bez prohlížeče: záchranářská ulička, jeden pruh, průjezd na červenou
// a vypnutí sirény při zániku vozidla.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { preparedTest } from '../lib/preparedTest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import {
  IZS, HOLD, emergencyInterval, emergencyRoad, emergencyRedSpeed, yieldRole, exitRole, EXIT, yieldShift, rescueRightShift, izsLat, crossThreat,
  transitThreat, laneOffset,
} from '../../src/roads/trafficLogic';
import { sirenFreq, dopplerFactor, sirenGain } from '../../src/audio/siren';
import { beaconOn } from '../../src/roads/TrafficRender';
import { readRoads } from '../../tools/lib/road-files.mjs';

const C = (name: string) => ROAD_CLASSES.indexOf(name);

describe('IZS: četnost a silnice', () => {
  it('náhodný výjezd jednou za 8–15 reálných minut', () => {
    expect(emergencyInterval(0)).toBe(480);
    expect(emergencyInterval(1)).toBe(900);
    expect(emergencyInterval(0.5)).toBe(690);
    expect(emergencyInterval(-1)).toBe(480);
    expect(emergencyInterval(2)).toBe(900);
  });

  it('jen silnice tertiary a širší (i nájezdy)', () => {
    for (const c of ['tertiary', 'secondary', 'primary', 'trunk', 'motorway', 'primary_link', 'tertiary_link']) expect(emergencyRoad(c)).toBe(true);
    for (const c of ['residential', 'unclassified', 'living_street', 'service']) expect(emergencyRoad(c)).toBe(false);
  });
});

describe('IZS: rychlost na červenou', () => {
  it('na stopčáře 15 km/h, dál plynulé brzdění, nejvýš přání', () => {
    expect(emergencyRedSpeed(0, 20)).toBeCloseTo(15 / 3.6);
    expect(emergencyRedSpeed(-3, 20)).toBeCloseTo(15 / 3.6);
    const a = emergencyRedSpeed(10, 30), b = emergencyRedSpeed(40, 30);
    expect(a).toBeGreaterThan(15 / 3.6);
    expect(b).toBeGreaterThan(a);
    expect(emergencyRedSpeed(1000, 14)).toBe(14);
    // dosažitelné brzděním IZS.brake: v² = v_s² + 2 b d
    expect(emergencyRedSpeed(25, 99) ** 2).toBeCloseTo((15 / 3.6) ** 2 + 2 * IZS.brake * 25);
  });

  it('příčný provoz: v křižovatce nebo nezastaví → čekat, stojící u stopčáry nevadí', () => {
    const half = 5;
    expect(crossThreat(4, 0, half)).toBe(true); // stojí v křižovatce
    expect(crossThreat(12, 0, half)).toBe(false); // stojí před ní
    expect(crossThreat(20, 14, half)).toBe(true); // 50 km/h, 15 m před okrajem: nezastaví
    expect(crossThreat(60, 14, half)).toBe(false); // dost daleko, zastaví
    expect(crossThreat(9, 2, half)).toBe(false); // dojíždí pomalu ke stopčáře
  });

  it('MHD: tramvaj v křižovatce nebo do 5 s brání, odjíždějící ne', () => {
    expect(transitThreat(6, 0, 5)).toBe(true);
    expect(transitThreat(40, 10, 5)).toBe(true);
    expect(transitThreat(40, -10, 5)).toBe(false);
    expect(transitThreat(120, 10, 5)).toBe(false);
  });
});

describe('IZS: uhýbání', () => {
  it('role: auto před IZS ve stejném směru uhýbá, protijedoucí k okraji, za IZS a na jiné silnici nic', () => {
    expect(yieldRole(40, 0, 0.1)).toBe(1);
    expect(yieldRole(-3, 2, 0)).toBe(1); // IZS ho právě míjí
    expect(yieldRole(-20, 0, 0)).toBe(0); // IZS už je před ním
    expect(yieldRole(IZS.look + 5, 0, 0)).toBe(0);
    expect(yieldRole(30, 0, Math.PI)).toBe(2);
    expect(yieldRole(-3, 3, Math.PI)).toBe(2); // vozy se ještě míjejí
    expect(yieldRole(-30, 0, Math.PI)).toBe(0);
    expect(yieldRole(30, 30, 0)).toBe(0); // souběžná ulice
    expect(yieldRole(30, 0, Math.PI / 2)).toBe(0); // příčná ulice
  });

  it('výjezd z vrat: zastaví auto, které před úsekem dobrzdí, ostatní projedou', () => {
    expect(exitRole(25, 13)).toBe(3);
    expect(exitRole(8, 13)).toBe(0); // už nedobrzdí
    expect(exitRole(1, 0)).toBe(3);
    expect(exitRole(-1, 0)).toBe(3); // stojí s předkem kousek v úseku
    expect(exitRole(-10, 0)).toBe(3); // stojí v něm ještě před vraty, dál nepopojede
    expect(exitRole(-10, 3)).toBe(0); // jede, úsek uvolní
    expect(exitRole(-14, 0)).toBe(0); // stojí přímo před vraty, musí odjet
    expect(exitRole(EXIT.look + 5, 13)).toBe(0);
    expect(yieldShift(3, 0, 1, 1.5, 4, false, 0.5)).toBe(0);
  });

  it('záchranářská ulička: levý pruh vlevo, ostatní vpravo, mezi nimi projede IZS', () => {
    // jednosměrka 7 m se dvěma pruhy (střed pruhů ±1,75 m)
    const w = 7, hw = w / 2, right = rescueRightShift(laneOffset(w, 2, true, 0), hw);
    const l1 = laneOffset(w, 2, true, 1), l0 = laneOffset(w, 2, true, 0);
    const s1 = yieldShift(1, 1, 2, l1, hw, true, right), s0 = yieldShift(1, 0, 2, l0, hw, true, right);
    expect(s1).toBeLessThan(0);
    expect(s0).toBeGreaterThan(0);
    expect(l0 + s0).toBeLessThanOrEqual(hw - 0.9 + 1e-9);
    expect(l1 + s1).toBeGreaterThanOrEqual(-(hw - 0.9) - 1e-9);
    const z = izsLat(1, 2, l1, l0, hw, true, right);
    expect(z - (l1 + s1)).toBeGreaterThanOrEqual(IZS.gapLat);
    expect(l0 + s0 - z).toBeGreaterThanOrEqual(IZS.gapLat);
    // IZS v jiném než levém pruhu jede ve středu pruhu
    expect(izsLat(0, 2, l0, 0, hw, true, right)).toBe(l0);
  });

  it('obousměrná silnice se dvěma pruhy ve směru: levý pruh nejdál kousek za osu, IZS projde', () => {
    const w = 14, hw = w / 2, right = rescueRightShift(laneOffset(w, 4, false, 0), hw);
    const l1 = laneOffset(w, 4, false, 1), l0 = laneOffset(w, 4, false, 0);
    const s1 = yieldShift(1, 1, 2, l1, hw, false, right), s0 = yieldShift(1, 0, 2, l0, hw, false, right);
    expect(l1 + s1).toBeGreaterThanOrEqual(0.5 - 1e-9);
    const z = izsLat(1, 2, l1, l0, hw, false, right);
    expect(z - (l1 + s1)).toBeGreaterThanOrEqual(IZS.gapLat);
    expect(l0 + s0 - z).toBeGreaterThanOrEqual(IZS.gapLat);
  });

  it('jeden pruh: k pravému okraji (nejvýš hw − 0,9), posun se sčítá s posunem k okraji z A2b', () => {
    const w = 8, hw = 4, lat = laneOffset(w, 2, false, 0);
    expect(lat + yieldShift(1, 0, 1, lat, hw, false, 0)).toBeCloseTo(hw - 0.9);
    // vůz už stojí u okraje (latOffset z A2b 0,95 m): posun uhýbání jen do hw − 0,9
    expect(lat + 0.95 + yieldShift(1, 0, 1, lat + 0.95, hw, false, 0)).toBeCloseTo(hw - 0.9);
    // ještě dál vpravo nic nepřidá (nikdy vlevo)
    expect(yieldShift(1, 0, 1, hw, hw, false, 0)).toBe(0);
    // protijedoucí také k pravému okraji
    expect(lat + yieldShift(2, 0, 1, lat, hw, false, 0)).toBeCloseTo(hw - 0.9);
    // IZS vlevo od uhnutých aut s odstupem IZS.pass, u obousměrné silnice nejdál 0,3 m za osou
    const z = izsLat(0, 1, lat, 0, hw, false, 0);
    expect(hw - 0.9 - z).toBeGreaterThanOrEqual(IZS.gapLat);
    expect(z).toBeGreaterThanOrEqual(-0.3 - 1e-9);
    expect(yieldShift(0, 0, 1, lat, hw, false, 0)).toBe(0);
  });
});

describe('siréna a majáky', () => {
  it('sanitka dvoutónová, hasiči a policie plynulé tóny v rozsahu', () => {
    expect(sirenFreq('ambulance', 0.1)).not.toBe(sirenFreq('ambulance', 0.7));
    expect(sirenFreq('ambulance', 0.1)).toBe(sirenFreq('ambulance', 1.3));
    for (const k of ['ambulance', 'fire', 'police'] as const) for (let t = 0; t < 8; t += 0.07) {
      const f = sirenFreq(k, t);
      expect(f).toBeGreaterThanOrEqual(400);
      expect(f).toBeLessThanOrEqual(1500);
    }
  });

  it('Doppler: blížící se vozidlo výš, vzdalující níž, rozumný rozsah', () => {
    expect(dopplerFactor(0, 0)).toBe(1);
    expect(dopplerFactor(15, 0)).toBeGreaterThan(1);
    expect(dopplerFactor(-15, 0)).toBeLessThan(1);
    expect(dopplerFactor(0, 10)).toBeGreaterThan(1);
    expect(dopplerFactor(15, 0)).toBeCloseTo(343 / 328);
    expect(dopplerFactor(1e4, 0)).toBeLessThan(1.4);
  });

  it('útlum vzdáleností, za 450 m ticho', () => {
    expect(sirenGain(0)).toBeGreaterThan(sirenGain(50));
    expect(sirenGain(50)).toBeGreaterThan(sirenGain(300));
    expect(sirenGain(400)).toBeGreaterThan(0);
    expect(sirenGain(450)).toBe(0);
    expect(sirenGain(1000)).toBe(0);
  });

  it('majáky blikají střídavě vlevo a vpravo', () => {
    let left = 0, right = 0, both = 0;
    for (let t = 0; t < 4; t += 0.01) {
      const l = beaconOn(t, -1), r = beaconOn(t, 1);
      if (l) left++; if (r) right++; if (l && r) both++;
    }
    expect(left).toBeGreaterThan(50);
    expect(right).toBeGreaterThan(50);
    expect(both).toBe(0);
  });
});

// ---------- simulace ----------

interface Audio { level: number; calls: number; stops: number }
interface Sim { traffic: Traffic; g: RoadGraph; edge: (a: number, b: number) => number; audio: Audio; player: THREE.Vector3; notes: string[] }

function sim(input: RoadGraphInput | RoadGraph, trams: () => { x: number; z: number; h: number; speed: number; length: number; kind: 'tram' }[] = () => []): Sim {
  const g = input instanceof RoadGraph ? input : new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) tiles.set(`${x},${z}`, {});
  const audio: Audio = { level: 0, calls: 0, stops: 0 };
  const notes: string[] = [];
  const player = new THREE.Vector3(150, 0, 250);
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0, streetAt: () => ({ y: 0, bridge: false }), bridges: { roadDeckAt: () => null, deckAt: () => null } },
    terrain: { isPortalCut: () => false, heightAt: () => 0 },
    player: { pos: player, mode: 'foot' },
    audio: {
      context: null, muted: false, volumes: { effects: 1 },
      siren: (_k: string, gain: number) => { audio.level = gain; audio.calls++; },
      stopSiren: () => { audio.level = 0; audio.stops++; },
    },
    hud: { notify: (s: string) => notes.push(s) },
  } as unknown as GameCtx;
  ctx.camera.position.set(150, 2, 250);
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, trams, () => 'clear', () => 0, () => []);
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge, audio, player, notes };
}

type Car = Traffic['cars'][number];
/** nejmenší vzdálenost kapslí dvou aut minus součet poloměrů (záporná = překrytí) */
function clearance(a: Car, b: Car): number {
  let best = Infinity;
  for (const ta of [-1, -0.5, 0, 0.5, 1]) for (const tb of [-1, -0.5, 0, 0.5, 1]) {
    const ax = a.x + Math.sin(a.h) * ta * a.spec.capsuleHalf, az = a.z + Math.cos(a.h) * ta * a.spec.capsuleHalf;
    const bx = b.x + Math.sin(b.h) * tb * b.spec.capsuleHalf, bz = b.z + Math.cos(b.h) * tb * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

/**
 * Křižovatka se semaforem v uzlu 1 (200, 0): jednosměrka na východ 0 → 1 → 2 (secondary, `lanes` pruhů, 3,5 m na pruh)
 * a obousměrná tertiary 3 ↔ 1 ↔ 4 ze severu na jih (8 m, pruh v každém směru).
 */
function junction(lanes: number): Sim {
  const ways = [
    { id: 1, cls: C('secondary'), lanes, speed: 50, w: 3.5 * lanes, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
    { id: 2, cls: C('tertiary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
  ];
  const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 200, z: 0, flags: 0 }, { x: 420, z: 0, flags: 0 }, { x: 200, z: -220, flags: 0 }, { x: 200, z: 220, flags: 0 }];
  const both = EDGE.CAR_F | EDGE.CAR_B;
  const edges = [
    { a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.SIG_B, shape: [] },
    { a: 1, b: 2, way: 0, flags: EDGE.CAR_F, shape: [] },
    { a: 1, b: 4, way: 1, flags: both | EDGE.SIG_A, shape: [] },
    { a: 3, b: 1, way: 1, flags: both | EDGE.SIG_B, shape: [] },
  ];
  return sim({ names: ['Východní', 'Příčná'], ways, nodes, edges });
}

/** čas semaforů, kdy je stopčára na hraně (forward) na začátku červené */
function redStart(traffic: Traffic, e: number, st = traffic.nearestStop(190, 0)!): number {
  expect(st.edge).toBe(e);
  // první okamžik červené po zelené nebo žluté
  let t = 0;
  traffic.t = 0;
  while (traffic.colorOf(st) === 'red') traffic.t = (t += 0.1);
  while (traffic.colorOf(st) !== 'red') traffic.t = (t += 0.1);
  return t;
}

describe('IZS v provozu (simulace)', () => {
  // Simulace 23 s běží po pětisekundových blocích, každý s vlastní mezí testu.
  preparedTest('sanitka projede kolonou (záchranářská ulička) a křižovatkou na červenou bez nehody; ostatní na červenou čekají', 5, function* () {
    const { traffic, edge, audio, notes } = junction(2);
    const e01 = edge(0, 1);
    traffic.t = redStart(traffic, e01) + 1;
    const stop = traffic.nearestStop(190, 0)!;
    // kolona v obou pruzích před stopčárou (s = 194,5)
    const queue: Car[] = [];
    for (let k = 0; k < 4; k++) for (const lane of [0, 1]) queue.push(traffic.spawnAt(e01, true, 190 - k * 7.5, 0, lane)!);
    for (let i = 0; i < 60 * 3; i++) traffic.update(1 / 60);
    // příčné auto se zelenou jede ze severu
    const cross = traffic.spawnAt(edge(3, 1), true, 60, 12, 0)!;
    const amb = traffic.spawnEmergency('ambulance', { edge: e01, forward: true, s: 70, v: 12 })!;
    expect(amb).toBeTruthy();
    expect(amb.izs).toBe('ambulance');
    expect(traffic.izsCar).toBe(amb);
    let minClear = Infinity, passedOnRed = false, crossHeld = false, leftShift = 0, rightShift = 0, ranRed = 0, maxSpeedAtLine = 0;
    let done = false;
    for (let i = 0; i < 60 * 20; i++) {
      if (i % 300 === 0) yield;
      if (done) continue;
      traffic.update(1 / 60);
      for (const o of traffic.cars) if (o !== amb) minClear = Math.min(minClear, clearance(amb, o));
      for (const q of queue) {
        if (q.lane === 1) leftShift = Math.min(leftShift, q.latYield);
        else rightShift = Math.max(rightShift, q.latYield);
        // ostatní na červenou čekají
        if (traffic.colorOf(stop) === 'red') expect(q.edge === e01 && q.s + q.len / 2 > stop.s + 1.5).toBe(false);
      }
      // příčné auto (má zelenou) před křižovatkou počká, dokud jí IZS neprojede
      if (cross.hold === HOLD.yield) crossHeld = true;
      if (amb.edge === e01 && amb.s > 150) expect(cross.edge === edge(3, 1) && cross.s > 220 - 4).toBe(false);
      if (amb.edge === e01 && Math.abs(amb.s + amb.len / 2 - stop.s) < 1) maxSpeedAtLine = Math.max(maxSpeedAtLine, amb.v);
      if (amb.edge === edge(1, 2) && traffic.colorOf(stop) === 'red') passedOnRed = true;
      if (passedOnRed && amb.edge === edge(1, 2) && amb.s > 30) { done = true; continue; }
      ranRed = traffic.stats.izsRedRuns;
    }
    yield;
    expect(passedOnRed).toBe(true);
    expect(ranRed).toBe(1);
    expect(minClear).toBeGreaterThan(0);
    expect(leftShift).toBeLessThan(-0.5);
    expect(rightShift).toBeGreaterThan(0.5);
    expect(crossHeld).toBe(true);
    expect(maxSpeedAtLine).toBeLessThan(15 / 3.6 + 0.6);
    expect(traffic.stats.crashes).toBe(0);
    // siréna hrála, HUD hláška jednou
    expect(audio.calls).toBeGreaterThan(0);
    expect(notes.length).toBeLessThanOrEqual(1);
  });

  it('na červenou čeká, dokud křižovatkou projíždí příčné auto', () => {
    const { traffic, edge } = junction(2);
    const e01 = edge(0, 1);
    traffic.t = redStart(traffic, e01) + 1;
    const stop = traffic.nearestStop(190, 0)!;
    const amb = traffic.spawnEmergency('fire', { edge: e01, forward: true, s: 150, v: 6 })!;
    // auto stojí uprostřed křižovatky (porucha): IZS nesmí vjet
    const blocker = traffic.spawnAt(edge(3, 1), true, 217, 0, 0)!;
    blocker.stunned = 1e9;
    for (let i = 0; i < 60 * 12; i++) traffic.update(1 / 60);
    expect(amb.edge).toBe(e01);
    expect(amb.s + amb.len / 2).toBeLessThan(stop.s + 1.6);
    expect(amb.v).toBeLessThan(0.5);
    expect(clearance(amb, blocker)).toBeGreaterThan(0);
    // auto zmizí → IZS projede (pořád červená)
    traffic.cars.splice(traffic.cars.indexOf(blocker), 1);
    let passed = false;
    for (let i = 0; i < 60 * 6 && !passed; i++) { traffic.update(1 / 60); if (amb.edge === edge(1, 2) && traffic.colorOf(stop) === 'red') passed = true; }
    expect(passed).toBe(true);
  });

  it('sanitka počká, až vůz na Svornosti uvolní výjezd z křižovatky', () => {
    const g = new RoadGraph(readRoads());
    const { traffic, player } = sim(g);
    const approach = 107019, crossing = 107006, exit = 107004;
    player.set(-925, 0, 1920);
    const stopPos = g.pointAt(approach, g.d.edges.len[approach] - 8);
    const stop = traffic.nearestStop(stopPos.x, stopPos.z)!;
    traffic.t = redStart(traffic, approach, stop) + 1;
    expect(traffic.colorOf(stop)).toBe('red');
    // Noční emergency hlásil dvojici 107006 / 107004. Sanitku pustíme už z příjezdu,
    // aby bylo možné ověřit zastavení před uzlem, ne až vzniklé překrytí.
    const blocker = traffic.spawnAt(exit, true, 0.1, 0, 0)!;
    blocker.stunned = 6;
    const amb = traffic.spawnEmergency('ambulance', { edge: approach, forward: true, s: g.d.edges.len[approach] - 14, v: 4 })!;
    amb.route.splice(0, amb.route.length,
      { edge: 107009, forward: true, turn: 0, len: g.d.edges.len[107009], lanes: 2, junction: false },
      { edge: crossing, forward: true, turn: 0, len: g.d.edges.len[crossing], lanes: 2, junction: false },
      { edge: 107003, forward: true, turn: 0, len: g.d.edges.len[107003], lanes: 2, junction: true });
    let closest = Infinity;
    for (let i = 0; i < 60 * 6; i++) {
      traffic.update(1 / 60);
      closest = Math.min(closest, clearance(amb, blocker));
    }
    expect(closest).toBeGreaterThan(0);
    expect(amb.v).toBeLessThan(0.5);

    let passed = false;
    for (let i = 0; i < 60 * 10 && !passed; i++) {
      traffic.update(1 / 60);
      expect(clearance(amb, blocker)).toBeGreaterThan(0);
      passed = amb.edge === 107003;
    }
    expect(passed).toBe(true);
    expect(traffic.cars).toContain(blocker);
    expect(blocker.s).toBeGreaterThan(10);
  });

  it('obsazený přechod respektuje vždy', () => {
    const { traffic, edge } = sim({
      names: ['Rovná'],
      ways: [{ id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }],
      nodes: [{ x: 0, z: 0, flags: 0 }, { x: 160, z: 0, flags: 2 /* NODE.CROSSING */ }, { x: 600, z: 0, flags: 0 }],
      edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F, shape: [] }, { a: 1, b: 2, way: 0, flags: EDGE.CAR_F, shape: [] }],
    });
    const xi = traffic.crossings!;
    const x = xi.byEdge.get(edge(0, 1))![0].c;
    const amb = traffic.spawnEmergency('police', { edge: edge(0, 1), forward: true, s: 60, v: 14 })!;
    for (let i = 0; i < 60 * 10; i++) {
      // chodec uprostřed vozovky (mezi pruhy, kudy jede IZS)
      x.peds.length = 0; x.peds.push({ x: 160, z: 0, vx: 0, vz: 0 }); x.pedStamp = xi.pedFrame;
      traffic.update(1 / 60);
    }
    expect(amb.edge).toBe(edge(0, 1));
    expect(amb.v).toBeLessThan(0.3);
    expect(amb.hold).toBe(HOLD.crossing);
  });

  it('jeden pruh ve směru: auto zpomalí a uhne k pravému okraji, IZS ho objede bez překrytí', () => {
    const { traffic, edge } = sim({
      names: ['Úzká'],
      ways: [{ id: 1, cls: C('tertiary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 }],
      nodes: [{ x: 0, z: 0, flags: 0 }, { x: 300, z: 0, flags: 0 }, { x: 700, z: 0, flags: 0 }],
      edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }, { a: 1, b: 2, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }],
    });
    const car = traffic.spawnAt(edge(0, 1), true, 120, 8, 0)!;
    const oncoming = traffic.spawnAt(edge(1, 2), false, 330, 10, 0)!; // jede na západ (x = 370)
    const amb = traffic.spawnEmergency('ambulance', { edge: edge(0, 1), forward: true, s: 40, v: 14 })!;
    const pos = (o: Car) => (o.edge === edge(1, 2) ? 300 : 0) + o.s;
    let minClear = Infinity, maxLat = -Infinity, passed = false, slowed = false, onMin = Infinity, oncomingShift = 0;
    for (let i = 0; i < 60 * 14; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(amb, car), clearance(amb, oncoming));
      onMin = Math.min(onMin, clearance(car, oncoming));
      maxLat = Math.max(maxLat, car.lat);
      if (car.yieldRole === 1 && car.v0 < 50 / 3.6 * car.drive * 0.6) slowed = true;
      oncomingShift = Math.max(oncomingShift, oncoming.latYield);
      if (pos(amb) > pos(car) + 8) passed = true;
    }
    expect(passed).toBe(true);
    expect(slowed).toBe(true);
    expect(minClear).toBeGreaterThan(0);
    expect(maxLat).toBeLessThanOrEqual(4 - 0.9 + 1e-6);
    expect(maxLat).toBeGreaterThan(laneOffset(8, 2, false, 0) + 0.5);
    expect(oncomingShift).toBeGreaterThan(0.3);
    // po průjezdu se auto vrátí do středu pruhu
    for (let i = 0; i < 60 * 6; i++) traffic.update(1 / 60);
    expect(car.latYield).toBe(0);
  });

  it('náhodný výjezd jen na silnici tertiary a širší, nejvýš jedno vozidlo; zánik vozidla vypne sirénu', () => {
    const res = sim({
      names: ['Obytná', 'Hlavní'],
      ways: [
        { id: 1, cls: C('residential'), lanes: 2, speed: 30, w: 7, flags: WAY.AI, surf: 0, name: 0 },
        { id: 2, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
      ],
      nodes: [{ x: -400, z: 600, flags: 0 }, { x: 600, z: 600, flags: 0 }, { x: -400, z: 0, flags: 0 }, { x: 600, z: 0, flags: 0 }],
      edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }, { a: 2, b: 3, way: 1, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }],
    });
    const { traffic, edge, audio, player } = res;
    player.set(100, 0, 250);
    traffic.emergencyAt = 5;
    for (let i = 0; i < 60 * 4; i++) traffic.update(1 / 60);
    expect(traffic.izsCar).toBe(null);
    for (let i = 0; i < 60 * 30 && !traffic.izsCar; i++) traffic.update(1 / 60);
    for (let i = 0; i < 60 * 3; i++) {
      traffic.update(1 / 60);
      expect(traffic.cars.filter((c) => c.izs).length).toBeLessThanOrEqual(1);
    }
    expect(traffic.stats.emergencies).toBe(1);
    const z = traffic.izsCar!;
    expect(z).toBeTruthy();
    expect(z.edge).toBe(edge(2, 3));
    expect(traffic.emergencyAt - traffic.t).toBeGreaterThan(400);
    expect(audio.level).toBeGreaterThan(0);
    // hráč daleko: vozidlo zanikne, siréna utichne
    player.set(100, 0, 1400);
    const stops = audio.stops;
    traffic.update(1 / 60);
    expect(traffic.izsCar).toBe(null);
    expect(audio.level).toBe(0);
    expect(audio.stops).toBe(stops + 1);
    // dál už se stopSiren nevolá (jen při změně)
    traffic.update(1 / 60);
    expect(audio.stops).toBe(stops + 1);
  });
});
