// Fyzika předmětů (#220): výpadek načtení Rapieru nesmí nechat loading zaseknuté; opakování jde přes
// retryDelay z tileRetry, souběžná volání sdílejí jeden běh a ruční volání (start basketbalu) zkusí načtení hned.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { loadLate } from '../../src/core/loadLate';
import { PhysicsProps } from '../../src/physics/PhysicsProps';
import { retryDelay } from '../../src/world/tileRetry';

const rapier = vi.hoisted(() => ({
  initCalls: 0,
  freeCalls: 0,
  failInit: false,
  failStaticBody: false,
  gate: null as Promise<void> | null,
  release: null as (() => void) | null,
}));

vi.mock('@dimforge/rapier3d-compat', () => {
  class World {
    gravity = { x: 0, y: 0, z: 0 };
    timestep = 0;
    createRigidBody() {
      if (rapier.failStaticBody) throw new Error('statické těleso se nevytvořilo');
      return {};
    }
    createCollider() { return {}; }
    removeRigidBody() {}
    removeCollider() {}
    free() { rapier.freeCalls++; }
  }
  return {
    default: {
      init: async () => {
        rapier.initCalls++;
        if (rapier.gate) await rapier.gate;
        if (rapier.failInit) throw new Error('Rapier se nepodařilo inicializovat');
      },
      World,
      RigidBodyDesc: { fixed: () => ({}) },
      ColliderDesc: {},
    },
  };
});

function makePhysics() {
  const scene = new THREE.Scene();
  const world = {
    onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {},
    manifest: { tileSize: 500 },
  };
  const player = {
    pos: new THREE.Vector3(), ragdollActive: false, mode: 'foot', fallVelocity: null,
    moveState: 'idle', avatar: { firstPerson: false },
  };
  const ctx = {
    scene, world, player,
    camera: new THREE.PerspectiveCamera(),
  } as unknown as GameCtx;
  return new PhysicsProps(ctx, { current: null } as never);
}

beforeEach(() => {
  rapier.initCalls = 0;
  rapier.freeCalls = 0;
  rapier.failInit = false;
  rapier.failStaticBody = false;
  rapier.gate = null;
  rapier.release = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PhysicsProps: načtení Rapieru a opakování', () => {
  it('loadLate zopakuje selhaný dynamický import s novým pokusem', async () => {
    let calls = 0;
    const value = await loadLate(async () => {
      calls++;
      if (calls === 1) throw new Error('HTTP 503');
      return 'rapier';
    });
    expect(value).toBe('rapier');
    expect(calls).toBe(2);
  });

  it('výpadek resetuje loading a nezkouší další pokus každý snímek', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const physics = makePhysics();
    rapier.failInit = true;
    await physics.loadAfterFrame();
    expect(physics.ready).toBe(false);
    expect(rapier.initCalls).toBe(1);
    expect((physics as unknown as { loading: boolean }).loading).toBe(false);
    expect(log).toHaveBeenCalledOnce();

    // retryDelay(1) = 2000 ms; 60 snímků po 1/60 s + 0,5 s je pořád pod ním
    for (let i = 0; i < 60; i++) physics.update(1 / 60);
    physics.update(0.5);
    expect(rapier.initCalls).toBe(1);

    // druhý neúspěch prodlouží prodlevu na retryDelay(2) = 4000 ms
    physics.update(0.6);
    await vi.waitFor(() => expect(rapier.initCalls).toBe(2));
    expect(physics.ready).toBe(false);
    physics.update(3.5);
    expect(rapier.initCalls).toBe(2);
    rapier.failInit = false;
    physics.update(0.6);
    await vi.waitFor(() => expect(physics.ready).toBe(true));
    expect(rapier.initCalls).toBe(3);
  });

  it('po uplynutí retryDelay se načtení obnoví a fyzika je použitelná', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const physics = makePhysics();
    rapier.failInit = true;
    await physics.loadAfterFrame();
    expect(rapier.initCalls).toBe(1);
    expect(physics.ready).toBe(false);

    rapier.failInit = false;
    physics.update(retryDelay(1) / 1000 - 0.05);
    expect(rapier.initCalls).toBe(1);
    expect(physics.ready).toBe(false);
    physics.update(0.06);
    await vi.waitFor(() => expect(physics.ready).toBe(true));
    expect(rapier.initCalls).toBe(2);
    expect(physics.stats.loadMs).toBeGreaterThanOrEqual(0);
    // hotová fyzika už neimportuje znovu
    await physics.loadAfterFrame();
    expect(rapier.initCalls).toBe(2);
  });

  it('nové zahájení basketbalu (přímé volání loadAfterFrame) zkusí načtení hned během prodlevy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const physics = makePhysics();
    rapier.failInit = true;
    await physics.loadAfterFrame();
    expect(rapier.initCalls).toBe(1);
    rapier.failInit = false;
    // Žádný update neuplynul, prodleva retryDelay(1) ještě běží.
    await physics.loadAfterFrame();
    expect(rapier.initCalls).toBe(2);
    expect(physics.ready).toBe(true);
  });

  it('souběžná volání sdílejí jeden import i inicializaci a obě čekají na výsledek', async () => {
    const physics = makePhysics();
    let release!: () => void;
    rapier.gate = new Promise<void>((resolve) => { release = resolve; });
    const first = physics.loadAfterFrame();
    const second = physics.loadAfterFrame();
    const third = physics.loadAfterFrame();
    expect(second).toBe(first);
    expect(third).toBe(first);
    await vi.waitFor(() => expect(rapier.initCalls).toBe(1));
    expect(physics.ready).toBe(false);
    release();
    await Promise.all([first, second, third]);
    expect(rapier.initCalls).toBe(1);
    expect(physics.ready).toBe(true);
  });

  it('vypnutí fyziky během inicializace nezveřejní svět', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const physics = makePhysics();
    let release!: () => void;
    rapier.gate = new Promise<void>((resolve) => { release = resolve; });
    const task = physics.loadAfterFrame();
    await vi.waitFor(() => expect(rapier.initCalls).toBe(1));
    physics.enabled = false;
    release();
    await task;
    expect(physics.ready).toBe(false);
    const internals = physics as unknown as {
      R: unknown; world: unknown; staticBody: unknown; loading: boolean; loadTask: unknown;
    };
    expect([internals.R, internals.world, internals.staticBody, internals.loadTask])
      .toEqual([null, null, null, null]);
    expect(internals.loading).toBe(false);
    expect(log).not.toHaveBeenCalled();
    // Po opětovném zapnutí se fyzika načte a svět se zveřejní.
    physics.enabled = true;
    await physics.loadAfterFrame();
    expect(physics.ready).toBe(true);
    expect(rapier.initCalls).toBe(2);
  });

  it('chyba při vytvoření statického tělesa zavolá world.free()', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const physics = makePhysics();
    rapier.failStaticBody = true;
    await physics.loadAfterFrame();
    expect(physics.ready).toBe(false);
    expect(rapier.freeCalls).toBe(1);
    const internals = physics as unknown as {
      R: unknown; world: unknown; staticBody: unknown; loading: boolean; loadTask: unknown;
    };
    expect([internals.R, internals.world, internals.staticBody, internals.loadTask])
      .toEqual([null, null, null, null]);
    expect(internals.loading).toBe(false);
    expect(log).toHaveBeenCalledOnce();
    // Další pokus po odeznění chyby už svět vytvoří bez úniku.
    rapier.failStaticBody = false;
    await physics.loadAfterFrame();
    expect(physics.ready).toBe(true);
    expect(rapier.freeCalls).toBe(1);
    expect(rapier.initCalls).toBe(2);
  });

  it('hra bez fyziky dál funguje: update ani dotazy na tělesa nespadnou', () => {
    const physics = makePhysics();
    expect(() => physics.update(1 / 60)).not.toThrow();
    expect(physics.ready).toBe(false);
    expect(physics.createBasketballBall(new THREE.Vector3(), 0.12, 0.6, 0.8)).toBeNull();
    expect(physics.addBasketballHoops([])).toBeNull();
    expect(physics.startPedestrianFall({} as never, 0, 0, 0, 0, { x: 0, y: 0, z: 0 })).toBeNull();
  });
});

describe('PhysicsProps: pád postavy při odchodu z ulice', () => {
  it('v interiéru a v metru pád skončí, jinak by se postava už nehnula', () => {
    const physics = makePhysics();
    const { player } = (physics as unknown as { ctx: { player: { ragdollActive: boolean; avatar: { beginStanding?: () => void } } } }).ctx;
    const dispose = vi.fn(), stand = vi.fn();
    player.avatar.beginStanding = stand;
    player.ragdollActive = true;
    (physics as unknown as { fall: { dispose(): void } }).fall = { dispose };
    physics.setVisible(true);
    expect(player.ragdollActive).toBe(true);
    physics.setVisible(false);
    physics.setVisible(false);
    expect(player.ragdollActive).toBe(false);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(stand).toHaveBeenCalledTimes(1);
  });
});
