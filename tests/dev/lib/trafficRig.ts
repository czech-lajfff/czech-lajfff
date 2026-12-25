import * as THREE from 'three';
import { tileOf } from '../../../src/roads/crossings';
import { WAY } from '../../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../../src/roads/RoadGraph';
import { Traffic } from '../../../src/roads/Traffic';
import { mulberry32 } from '../../../src/core/util';
import type { GameCtx } from '../../../src/core/ctx';
import type { VehicleManager } from '../../../src/vehicles/Vehicles';

function trafficRig(g: RoadGraph, px: number, pz: number) {
  // všechny dlaždice „načtené“, bez přechodů (index přechodů se plní z načtených dlaždic)
  const tiles = { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) };
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    player: { pos: new THREE.Vector3(px, 0, pz), mode: 'none' },
    audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {} },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  ctx.camera.position.set(px, 2, pz);
  const vehicles = { current: null, vehicles: [] } as unknown as VehicleManager;
  const tr = new Traffic(ctx, vehicles, () => [], () => 'clear', () => 0, () => []);
  tr.maxCars = 0;
  tr.emergencyAt = Infinity;
  tr.setGraph(g);
  (tr as unknown as { rnd: () => number }).rnd = mulberry32(7);
  return { ctx, tr };
}

// Hráč sleduje auto ze 100 m; u koncového uzlu chybí sousední dlaždice.
// Po jejím návratu má pokračovat totéž auto, ne náhradník ze spawnu.
export function routeAfterStreaming(g: RoadGraph) {
  const edge = g.d.edges.len.findIndex((len, e) => {
    if (len < 40 || !g.allowed(e, true, 'car') || !g.allowed(e, false, 'car') ||
        !(g.d.ways.flags[g.d.edges.way[e]] & WAY.AI)) return false;
    const a = g.pointAt(e, len - 2), b = g.pointAt(e, len);
    return tileOf(a.x, a.z) !== tileOf(b.x, b.z);
  });
  if (edge < 0) throw new Error('Chybí hrana přes hranici dlaždic');
  const len = g.d.edges.len[edge], end = g.pointAt(edge, len);
  const key = tileOf(end.x, end.z);
  for (const unload of [false, true]) {
    const { ctx, tr } = trafficRig(g, end.x, end.z + 100);
    ctx.camera.lookAt(end.x, 0, end.z);
    let loaded = unload;
    ctx.world.tiles.has = k => k !== key || loaded;
    const c = tr.spawnAt(edge, true, len - 20, 4)!;
    if (unload) {
      if (!c.route.length) throw new Error('Před odpojením musí mít vůz trasu');
      loaded = false;
      for (const f of ctx.world.onTileUnloaded) f({ key } as Parameters<typeof f>[0]);
    }
    if (c.route.length) throw new Error('Trasa vede na nenahranou dlaždici');
    for (let i = 0; i < 30 * 60; i++) tr.update(1 / 60);
    if (!tr.cars.includes(c)) throw new Error('Auto čekající na dohled nesmí zmizet');
    if (c.edge !== edge || !c.forward || c.route.length || c.wait <= 10)
      throw new Error('Vůz musí čekat déle než limit pro slepou ulici, ale nesmí přejet na nenahranou dlaždici');
    loaded = true;
    // WorldStream může vyřídit posluchače až v některém dalším snímku.
    tr.update(1 / 60);
    if (!c.route.length) throw new Error('Na načtené dlaždici se trasa doplní i bez posluchače');
    for (const f of ctx.world.onTileLoaded) f({ key } as Parameters<typeof f>[0]);
    for (let i = 0; i < 30 * 60 && c.edge === edge && c.forward; i++) tr.update(1 / 60);
    if (!tr.cars.includes(c) || (c.edge === edge && c.forward))
      throw new Error('Po návratu dlaždice musí uzlem projet původní vůz');
  }
  return 'obnova trasy na dohled: původní vůz pokračoval po opožděném načtení i po odpojení dlaždice';
}
