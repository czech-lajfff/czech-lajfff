import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { ArrestPatrolScene, joinRoute } from '../../src/law/ArrestPatrolScene';
import { evadeIncident, WantedSystem } from '../../src/law/wanted';

vi.mock('../../src/player/Avatar', () => ({
  Avatar: class {
    root = new THREE.Group();
    animate(): void {}
    attachPoliceCap(): void {}
    dispose(): void { this.root.removeFromParent(); }
  },
}));

function world() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.lookAt(1, 0, 0);
  camera.updateMatrixWorld();
  const wanted = { level: 4, incidentRole: 'initiator', incidentIds: ['one'] };
  const ctx = {
    scene, camera, player: { pos: { x: 0, y: 0, z: 0 } },
    wanted: { state: wanted }, settings: { streetFights: true }, canTravel: true,
    hud: { notify: vi.fn() }, input: { uiOpen: false }, offerInteraction: vi.fn(),
    world: { version: 1 },
    peds: {
      walkVersion: 1, walkPathsNear: (_x: number, _z: number, _radius: number) => [{ id: 1, t: 'footway', p: [-60, 0, 0, 0] }],
      *walkPathsNearSteps(x: number, z: number, radius: number) { yield; return this.walkPathsNear(x, z, radius); },
    },
    collision: {
      rayDistance: () => Infinity, groundAt: () => ({ y: 0, water: false }),
      inside: (_x: number, _z: number, _y: number) => false,
      resolve: (_x: number, _z: number, _r: number, _y: number) => ({ hit: false }),
      *walkClearSteps(x: number, z: number, r: number, y: number) { yield; return !this.inside(x, z, y + 0.45) && !this.resolve(x, z, r, y).hit; },
    },
  } as unknown as GameCtx;
  const caught = vi.fn(() => true);
  return { ctx, scene, wanted, caught, patrol: new ArrestPatrolScene(ctx, caught) };
}
function waitForSpawn(w: ReturnType<typeof world>): void {
  for (let i = 0; i < 1000 && !w.scene.getObjectByName('arrest-patrol'); i++) w.patrol.update(0);
}

describe('arrest patrol scene', () => {
  it('spawns, approaches, catches once, leaves and does not repeat after loading', () => {
    const w = world();
    waitForSpawn(w);
    expect(w.patrol.serialize().phase).toBe('approaching');
    expect(w.scene.getObjectByName('arrest-patrol')).toBeDefined();
    for (let i = 0; i < 250 && !w.caught.mock.calls.length; i++) w.patrol.update(0.1);
    expect(w.caught).toHaveBeenCalledOnce();
    const officer = w.scene.getObjectByName('arrest-patrol');
    expect(officer).toBeDefined();
    expect(Math.hypot(officer!.position.x, officer!.position.z)).toBeCloseTo(1, 2);
    expect(w.caught).toHaveBeenCalledWith('one');
    const saved = w.patrol.serialize();
    w.ctx.camera.position.x = 10;
    w.ctx.camera.updateMatrixWorld();
    w.patrol.update(0.1);
    expect(w.patrol.serialize().phase).toBe('none');
    expect(w.scene.getObjectByName('arrest-patrol')).toBeUndefined();
    w.patrol.load(saved);
    for (let i = 0; i < 30; i++) w.patrol.update(0.1);
    expect(w.caught).toHaveBeenCalledOnce();
    expect(w.scene.getObjectByName('arrest-patrol')).toBeUndefined();
  });

  it('retries a rejected handoff and preserves it when accepted', () => {
    const w = world(); waitForSpawn(w);
    w.caught.mockReturnValueOnce(false);
    for (let i = 0; i < 250 && !w.caught.mock.calls.length; i++) w.patrol.update(0.1);
    expect(w.patrol.serialize().handedOffIncident).toBeNull();
    for (let i = 0; i < 30 && w.caught.mock.calls.length < 2; i++) w.patrol.update(0.1);
    expect(w.caught).toHaveBeenCalledTimes(2);
    expect(w.patrol.serialize().handedOffIncident).toBe('one');
  });

  it('walks away while visible and disappears after leaving view', () => {
    const w = world();
    w.ctx.peds.walkPathsNear = () => [
      { id: 1, t: 'footway', p: [-60, 0, 0, 0] },
      { id: 2, t: 'footway', p: [-40, 0, -40, 70] },
    ];
    waitForSpawn(w);
    const officer = w.scene.getObjectByName('arrest-patrol')!;
    w.ctx.camera.lookAt(-1, 0, 0);
    w.ctx.camera.updateMatrixWorld();
    w.wanted.level = 0;
    const before = officer.position.clone();
    w.patrol.update(1);
    // Trasu odchodu plánuje nejdřív pár snímků.
    for (let i = 0; i < 20; i++) w.patrol.update(0.02);
    expect(w.patrol.serialize().phase).toBe('leaving');
    expect(w.scene.getObjectByName('arrest-patrol')).toBe(officer);
    expect(officer.position.distanceTo(before)).toBeGreaterThan(0);
    w.ctx.camera.lookAt(1, 0, 0);
    w.ctx.camera.updateMatrixWorld();
    w.patrol.update(0.1);
    expect(w.patrol.serialize().phase).toBe('none');
    expect(w.scene.getObjectByName('arrest-patrol')).toBeUndefined();
  });

  it('výzva hlídky má přednost před „Zrušit běh“, takže se jde vzdát i při vlastním běhu', () => {
    const w = world(); waitForSpawn(w);
    const offer = vi.mocked(w.ctx.offerInteraction);
    for (let i = 0; i < 250 && !offer.mock.calls.length; i++) w.patrol.update(0.1);
    expect(offer.mock.calls[0]?.[0]).toMatchObject({ key: 'KeyE', priority: true });
  });

  it('dojde k hráči na obecných souřadnicích bez zacyklení', () => {
    const w = world(); waitForSpawn(w);
    const position = Reflect.get(w.patrol, 'position') as { x: number; y: number; z: number };
    w.caught.mockReturnValue(false);
    const player = w.ctx.player.pos, groundAt = vi.spyOn(w.ctx.collision, 'groundAt');
    for (let k = 0; k < 200; k++) {
      player.x = Math.sin(k * 12.9898) * 1973.3; player.z = Math.cos(k * 78.233) * 1541.7;
      position.x = player.x + Math.cos(k) * 1.05; position.z = player.z + Math.sin(k) * 1.05;
      // Zacyklený pohyb by ověřoval cestu pořád dokola; strop ho ukončí chybou místo zamrznutí testu.
      let calls = 0;
      groundAt.mockImplementation(() => { if (++calls > 500) throw new Error('hlídka se zacyklila'); return { y: 0, water: false } as never; });
      Reflect.set(w.patrol, 'replanIn', 100);
      // Ve snímku předání případu strážník stojí, tady jde jen o příchod.
      Reflect.set(w.patrol, 'state', { ...w.patrol.serialize(), contactSeconds: 0 });
      w.patrol.update(0.05);
      expect(Math.hypot(position.x - player.x, position.z - player.z)).toBeCloseTo(1, 6);
    }
  });

  it('útěk ohlásí jednou i se skutečnou hledaností a po převlečení', () => {
    const w = world(); waitForSpawn(w);
    const wanted = new WantedSystem();
    wanted.report({ id: 'one', role: 'initiator', kind: 'brawl', called: true, observers: [{ id: 'a', kind: 'witness' }] }, 1000);
    const evaded = vi.fn((id: string) => { wanted.report(evadeIncident(id), 1200); });
    const ctx = { ...w.ctx, wanted, time: { abs: 1200 } } as unknown as GameCtx;
    const patrol = new ArrestPatrolScene(ctx, w.caught, () => false, evaded);
    w.scene.clear();
    for (let i = 0; i < 1000 && !w.scene.getObjectByName('arrest-patrol'); i++) patrol.update(0);
    Reflect.set(patrol, 'state', { ...patrol.serialize(), ordered: true });
    for (let i = 0; i < 60; i++) patrol.update(0.016);
    expect(evaded).toHaveBeenCalledOnce();
    expect(wanted.state.level).toBe(3);
    expect(patrol.fled).toBe(true);
    wanted.update(1201, false); expect(wanted.disguise(1202)).toBe(true);
    for (let i = 0; i < 10; i++) patrol.update(0.016);
    expect(evaded).toHaveBeenCalledOnce();
  });

  it('při plánování jde dál a běžícího hráče neztratí na dlouhé stání', () => {
    const w = world();
    w.ctx.peds.walkPathsNear = () => [{ id: 1, t: 'footway', p: [-60, 0, 0, 0, 300, 0] }] as never;
    waitForSpawn(w);
    const officer = w.scene.getObjectByName('arrest-patrol')!, player = w.ctx.player.pos;
    let still = 0, longest = 0;
    // Hodiny plánovače stojí za rozpočtem každý druhý dotaz: plán trvá mnoho snímků jako ve městě.
    let clock = 0; const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 0.12));
    try {
      for (let i = 0; i < 600; i++) {
        player.x += 5 / 60;
        const before = officer.position.x;
        w.patrol.update(1 / 60);
        if (Math.abs(officer.position.x - before) < 1e-6) longest = Math.max(longest, ++still); else still = 0;
      }
    } finally { now.mockRestore(); }
    expect(longest).toBeLessThan(15);
  });

  it('přijde i za člověkem, který celou dobu běží', () => {
    const w = world(), player = w.ctx.player.pos;
    w.ctx.peds.walkPathsNear = () => [{ id: 1, t: 'footway', p: [-60, 0, 0, 0, 300, 0] }] as never;
    let clock = 0, frames = 0; const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 0.12));
    try {
      for (; frames < 1200 && !w.scene.getObjectByName('arrest-patrol'); frames++) { player.x += 5 / 60; w.ctx.camera.position.x = player.x; w.ctx.camera.updateMatrixWorld(); w.patrol.update(1 / 60); }
    } finally { now.mockRestore(); }
    expect(frames).toBeLessThan(900);
    const officer = w.scene.getObjectByName('arrest-patrol')!;
    expect(Math.hypot(officer.position.x - player.x, officer.position.z - player.z)).toBeGreaterThanOrEqual(30);
  });

  it.each([3, 5])('za rohem jde po stopě a nečeká na novou síť chodníků (%s m/s)', speed => {
    const w = world(), player = w.ctx.player.pos;
    w.caught.mockReturnValue(false); waitForSpawn(w);
    for (let i = 0; i < 1500 && !w.caught.mock.calls.length && w.patrol.serialize().phase !== 'near'; i++) w.patrol.update(1 / 60);
    // Od teď se žádná síť nedostaví a za rohem domu není na hráče vidět.
    w.ctx.peds.walkPathsNearSteps = function* () { for (;;) yield; } as never;
    const inHouse = (x: number, z: number) => x > 2 && x < 40 && z > 1 && z < 40;
    w.ctx.collision.inside = inHouse;
    // Zkratka těsně kolem rohu neprojde, stejně jako u skutečné zdi.
    w.ctx.collision.resolve = ((x: number, z: number) => ({ hit: inHouse(x - 0.9, z + 0.9) || inHouse(x + 0.9, z + 0.9) })) as never;
    w.ctx.collision.rayDistance = (ax, az, bx, bz) => {
      const d = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= d; s += 0.1) if (inHouse(ax + (bx - ax) * s / d, az + (bz - az) * s / d)) return s;
      return Infinity;
    };
    const officer = w.scene.getObjectByName('arrest-patrol')!;
    let still = 0, longest = 0;
    for (let i = 0; i < 60 * 16; i++) {
      if (player.x < 41) player.x += speed / 60; else player.z += speed / 60;
      const before = officer.position.clone();
      Object.defineProperty(w.ctx.player, 'speed', { configurable: true, value: speed });
      w.patrol.update(1 / 60);
      expect(inHouse(officer.position.x, officer.position.z)).toBe(false);
      const gap = Math.hypot(player.x - officer.position.x, player.z - officer.position.z);
      still = gap > 2 && officer.position.distanceTo(before) < 1e-4 ? still + 1 : 0; longest = Math.max(longest, still);
    }
    expect(longest).toBeLessThan(10);
    expect(officer.position.z).toBeGreaterThan(5);
  });

  it('na novou trasu naváže tam, kam mezitím došla', () => {
    const line = [0, 2, 4, 6].map(x => ({ x, z: 0 }));
    expect(joinRoute(line, { x: 3.2, z: 0.1 })).toBe(2);
    expect(joinRoute(line, { x: 0, z: 0 })).toBe(0);
    expect(joinRoute(line, { x: 9, z: 0 })).toBe(3);
    expect(joinRoute([], { x: 0, z: 0 })).toBe(0);
  });

  it('does not relocate a stuck officer while the camera sees them', () => {
    const w = world(); waitForSpawn(w);
    const officer = w.scene.getObjectByName('arrest-patrol')!;
    w.ctx.camera.lookAt(-1, 0, 0); w.ctx.camera.updateMatrixWorld();
    Reflect.set(w.patrol, 'route', []); Reflect.set(w.patrol, 'cursor', 0); Reflect.set(w.patrol, 'replanIn', 100);
    Reflect.set(w.patrol, 'localRoute', []); Reflect.set(w.patrol, 'localCursor', 0); Reflect.set(w.patrol, 'trail', []);
    const before = officer.position.clone();
    for (let i = 0; i < 10; i++) w.patrol.update(1);
    expect(officer.position.distanceTo(before)).toBeLessThan(0.01);
  });
  it('naplánuje nový příchod, když se hlídka zasekne mimo záběr', () => {
    const w = world(); waitForSpawn(w);
    Reflect.set(w.patrol, 'route', []); Reflect.set(w.patrol, 'cursor', 0); Reflect.set(w.patrol, 'replanIn', 100);
    Reflect.set(w.patrol, 'localRoute', []); Reflect.set(w.patrol, 'localCursor', 0); Reflect.set(w.patrol, 'trail', []);
    for (let i = 0; i < 80 && (Reflect.get(w.patrol, 'route') as number[]).length === 0; i++) w.patrol.update(1);
    expect((Reflect.get(w.patrol, 'route') as number[]).length).toBeGreaterThan(0);
  });

  it('retries an unavailable spawn after two seconds', () => {
    const w = world();
    const paths = vi.fn().mockReturnValue([]);
    w.ctx.peds.walkPathsNear = paths;
    for (let i = 0; i < 1000 && Reflect.get(w.patrol, 'spawnRetry') === 0; i++) w.patrol.update(0);
    expect(Reflect.get(w.patrol, 'spawnRetry')).toBeGreaterThan(0);
    expect(w.patrol.serialize().phase).toBe('none');
    paths.mockReturnValue([{ id: 1, t: 'footway', p: [-60, 0, 0, 0] }]);
    w.ctx.world.version++;
    w.patrol.update(1);
    expect(w.scene.children).toHaveLength(0);
    w.patrol.update(1);
    waitForSpawn(w);
    expect(w.patrol.serialize().phase).toBe('approaching');
  });

  it('po neúspěšném hledání zkusí zásah znovu po pohybu hráče', () => {
    const w = world();
    const paths = vi.fn().mockReturnValue([]);
    w.ctx.peds.walkPathsNear = paths;
    for (let i = 0; i < 1000 && Reflect.get(w.patrol, 'spawnRetry') === 0; i++) w.patrol.update(0);
    expect(Reflect.get(w.patrol, 'spawnRetry')).toBeGreaterThan(0);
    paths.mockReturnValue([{ id: 1, t: 'footway', p: [-60, 0, 0, 0] }]);
    w.ctx.player.pos.x = 2;
    waitForSpawn(w);
    expect(w.patrol.serialize().phase).toBe('approaching');
    expect(w.scene.getObjectByName('arrest-patrol')).toBeDefined();
  });

  it('přijde k hráči místní cestou kolem překážky', () => {
    const w = world(); w.ctx.player.pos.z = 8;
    const blocked = (x: number, z: number) => x > -4 && z > 3 && z < 5;
    w.ctx.collision.inside = (x, z) => blocked(x, z);
    w.ctx.collision.resolve = (x, z) => ({ x, z, hit: blocked(x, z), nx: 0, nz: 0 });
    waitForSpawn(w);
    expect(w.scene.getObjectByName('arrest-patrol')).toBeDefined();
    for (let i = 0; i < 500 && !w.caught.mock.calls.length; i++) w.patrol.update(0.1);
    expect(w.caught).toHaveBeenCalledOnce();
  });
  it('přeplánuje příchod po přesunu hráče', () => {
    const w = world(); waitForSpawn(w);
    for (let i = 0; i < 20; i++) w.patrol.update(0.1);
    w.ctx.player.pos.z = 8;
    for (let i = 0; i < 600 && !w.caught.mock.calls.length; i++) w.patrol.update(0.1);
    expect(w.caught).toHaveBeenCalledOnce();
  });
  it('při neúspěchu rozšíří prohledávanou síť pro vzdálenější příchod', () => {
    const w = world();
    const paths = vi.fn((_x: number, _z: number, radius: number) => [
      { id: 1, t: 'footway' as const, p: radius < 180 ? [-20, 0, 0, 0] : [-90, 0, 0, 0] },
    ]);
    w.ctx.peds.walkPathsNear = paths;
    for (let i = 0; i < 10000 && !w.scene.getObjectByName('arrest-patrol'); i++) w.patrol.update(0);
    expect(paths.mock.calls.some(([, , radius]) => radius === 180)).toBe(true);
    expect(w.scene.getObjectByName('arrest-patrol')).toBeDefined();
  });
});

it('povodeň skryje oba členy přicházející hlídky a po návratu zůstane případ stejný', () => {
  const w = world();
  waitForSpawn(w);
  w.patrol.update(0.1);
  const saved = w.patrol.serialize();
  for (const visible of [false, true]) {
    w.patrol.setVisible(visible);
    expect(w.scene.getObjectByName('arrest-patrol')?.visible).toBe(visible);
    expect(w.scene.getObjectByName('arrest-patrol-partner')?.visible).toBe(visible);
    expect(w.patrol.serialize()).toEqual(saved);
  }
});
