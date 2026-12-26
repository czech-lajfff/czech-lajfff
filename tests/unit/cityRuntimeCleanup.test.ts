import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Ambience, AmbientProbe } from '../../src/city/Ambience';
import { StreetLamps } from '../../src/city/StreetLamps';
import { StreetFurniture } from '../../src/city/StreetFurniture';
import { RainCover } from '../../src/city/rainCover';
import { StreetPerformers } from '../../src/city/StreetPerformers';
import { GridIndex } from '../../src/city/spatial';
import { FURN } from '../../src/city/furnitureModels';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import type { AudioFx } from '../../src/audio/AudioFx';
import type { GameCtx } from '../../src/core/ctx';
import type { AreaRec, PoiRec, RoadRec } from '../../src/data/types';
import type { LoadedTile } from '../../src/world/WorldStream';
import type { Collision } from '../../src/world/Collision';
import type { Terrain } from '../../src/world/Terrain';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import type { Weather } from '../../src/city/Weather';

class FakeParam {
  value = 0;
  setValueAtTime(): this { return this; }
  exponentialRampToValueAtTime(): this { return this; }
  linearRampToValueAtTime(): this { return this; }
  setTargetAtTime(): this { return this; }
}

class FakeNode {
  disconnected = false;
  outputs: FakeNode[] = [];
  constructor(readonly kind: string) {}
  connect<T extends FakeNode>(target: T): T { this.outputs.push(target); return target; }
  disconnect(): void { this.disconnected = true; this.outputs.length = 0; }
}

class FakeSource extends FakeNode {
  onended: (() => void) | null = null;
  buffer: unknown = null;
  loop = false;
  start(): void {}
  stop(): void {}
}

class FakeOscillator extends FakeSource {
  type = 'sine';
  frequency = new FakeParam();
}

class FakeBufferSource extends FakeSource {
  playbackRate = new FakeParam();
}

class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeFilter extends FakeNode { type = 'lowpass'; frequency = new FakeParam(); Q = new FakeParam(); }
class FakePanner extends FakeNode { pan = new FakeParam(); }

class FakeAudioContext {
  sampleRate = 8000;
  currentTime = 0;
  state = 'running';
  destination = new FakeNode('destination');
  readonly nodes: FakeNode[] = [];
  readonly sources: FakeSource[] = [];
  private track<T extends FakeNode>(node: T): T { this.nodes.push(node); return node; }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { sampleRate, duration: length / sampleRate, getChannelData: (n: number) => data[n] };
  }
  createGain() { return this.track(new FakeGain('gain')); }
  createBiquadFilter() { return this.track(new FakeFilter('filter')); }
  createStereoPanner() { return this.track(new FakePanner('panner')); }
  createOscillator() {
    const node = this.track(new FakeOscillator('oscillator'));
    this.sources.push(node);
    return node;
  }
  createBufferSource() {
    const node = this.track(new FakeBufferSource('buffer-source'));
    this.sources.push(node);
    return node;
  }
  /** ukončí všechny spuštěné zdroje jako WebAudio po jejich stop čase */
  finish(): void {
    for (const source of [...this.sources]) {
      const ended = source.onended;
      source.onended = null;
      ended?.call(source);
    }
  }
}

function fakeAudio(ac: FakeAudioContext): AudioFx {
  return {
    context: ac as unknown as AudioContext,
    muted: false,
    ambientVolume: 1,
    captions: { enabled: false, emit() {} },
    tramBell() {},
    world: { outdoors: true, ray: null, earY: 1.6, update() {}, play: () => false },
  } as unknown as AudioFx;
}

function gridSize(grid: GridIndex<unknown>): number {
  const inner = grid as unknown as { cells: Map<number, unknown>; byChunk: Map<string, unknown> };
  return inner.cells.size + inner.byChunk.size;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('úklid za běhu města', () => {
  it('ambientní události po skončení odpojí své uzly z WebAudio grafu (100 opakování)', () => {
    const ac = new FakeAudioContext();
    const ambience = new Ambience(fakeAudio(ac), { isWater: () => false } as unknown as Terrain);
    const conditions = { month: 5, day: 15, hour: 12, elevation: 40, temp: 18, rain: 0.7, snow: 0, wind: 3 };
    // první snímek uvnitř vytvoří trvalé vrstvy, ale nezvukové události
    ambience.update(0.016, true, conditions, 0, 0, [], 0, 0);
    const persistent = ac.nodes.length;
    const events = ambience as unknown as {
      chirp(c: AudioContext, now: number): void;
      step(c: AudioContext, now: number, lv: number): void;
      carPass(c: AudioContext, now: number, near: number): void;
      drip(c: AudioContext, now: number): void;
      caw(c: AudioContext, t: number, level: number): void;
    };
    const ctx = ac as unknown as AudioContext;
    for (let i = 0; i < 100; i++) {
      const now = i * 3;
      events.chirp(ctx, now);
      events.step(ctx, now, 1);
      events.carPass(ctx, now, 1);
      events.drip(ctx, now);
      events.caw(ctx, now, 1);
      ambience.thunder(200);
      ac.currentTime += 5;
    }
    const eventNodes = ac.nodes.slice(persistent);
    expect(eventNodes.length).toBeGreaterThan(500);
    ac.finish();
    expect(eventNodes.filter((node) => !node.disconnected).length).toBe(0);
  });

  it('společný filtr města má pevně dva kanály, i když se k mono vrstvám přidá stereo nahrávka', () => {
    const ambience = new Ambience(fakeAudio(new FakeAudioContext()), { isWater: () => false } as unknown as Terrain);
    const conditions = { month: 5, day: 15, hour: 12, elevation: 40, temp: 18, rain: 0, snow: 0, wind: 3 };
    ambience.update(0.016, true, conditions, 0, 0, [], 0, 0);
    const { wall } = ambience as unknown as { wall: BiquadFilterNode };
    expect([wall.channelCount, wall.channelCountMode]).toEqual([2, 'explicit']);
  });

  it('tón pouličního muzikanta po skončení odpojí oscilátor i obálku (100 opakování)', () => {
    const ac = new FakeAudioContext();
    const audio = fakeAudio(ac);
    const ctx = { audio, time: { date: new Date(2026, 5, 15, 15), hours: 15 } } as unknown as GameCtx;
    const performers = new StreetPerformers(ctx, {} as unknown as PeopleRenderer, { temp: 20 } as unknown as Weather, false);
    const play = (performers as unknown as { playNote(act: 'jazz' | 'guitar', distance: number): void }).playNote.bind(performers);
    for (let i = 0; i < 100; i++) {
      ac.currentTime += 0.5;
      play('jazz', 2);
    }
    expect(ac.nodes.length).toBeGreaterThan(0);
    ac.finish();
    expect(ac.nodes.filter((node) => !node.disconnected).length).toBe(0);
  });

  it('sonda okolí po 100 načteních a odebrání stejné dlaždice nezanechá položky v indexech', () => {
    const probe = new AmbientProbe({ isWater: () => false } as unknown as Terrain);
    const grids = (probe as unknown as {
      traffic: GridIndex<unknown>;
      crowdSegs: GridIndex<unknown>;
      crowdPts: GridIndex<unknown>;
      green: GridIndex<unknown>;
      squares: GridIndex<unknown>;
    });
    const roads = [
      { id: 1, t: 'residential', w: 8, p: Float32Array.of(0, 0, 120, 0) },
      { id: 2, t: 'footway', w: 3, p: Float32Array.of(0, 10, 120, 10) },
    ] as unknown as RoadRec[];
    const pois = [{ id: 3, k: 'cafe', x: 4, z: 4 }] as unknown as PoiRec[];
    const areas = [
      { id: 4, k: 'park', p: Float32Array.of(-20, -20, 20, -20, 20, 20, -20, 20) },
      { id: 5, k: 'square', p: Float32Array.of(0, 0, 100, 0, 100, 100, 0, 100) },
    ] as unknown as AreaRec[];
    for (let i = 0; i < 100; i++) {
      probe.addChunk('0,0', roads, pois, areas);
      expect([grids.traffic, grids.crowdSegs, grids.crowdPts, grids.green, grids.squares]
        .every((grid) => gridSize(grid) > 0)).toBe(true);
      probe.removeChunk('0,0');
      expect([grids.traffic, grids.crowdSegs, grids.crowdPts, grids.green, grids.squares]
        .map(gridSize)).toEqual([0, 0, 0, 0, 0]);
    }
  });

  it('lampy po 100 načteních a odebrání stejné dlaždice vyprázdní indexy, fronty i výluky', () => {
    const obstacles = new Map<string, unknown>();
    const collision = {
      terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
      rayDistance: () => Infinity,
      resolve: () => ({ hit: false }),
      standAt: () => 0, groundAt: () => ({ y: 0 }),
      addVehicleObstacles: (key: string, poles: unknown) => { obstacles.set(key, poles); },
      removeVehicleObstacles: (key: string) => { obstacles.delete(key); },
    } as unknown as Collision;
    const parking = Float32Array.of(16, 3.6, 0);
    const exclusions = new Map<string, Set<string>>();
    const lamps = new StreetLamps(collision, (key) => key === '0,0' ? parking : undefined, (key, slots) => {
      if (slots.size) exclusions.set(key, new Set(slots)); else exclusions.delete(key);
    });
    const roads = [
      { id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 80, 0) },
      { id: 3, t: 'primary', w: 12, p: Float32Array.of(0, 40, 80, 40) },
    ] as unknown as RoadRec[];
    const areas = [{ id: 4, k: 'square', p: Float32Array.of(-30, -30, 110, -30, 110, 110, -30, 110) }] as unknown as AreaRec[];
    const shops = [{ ax: 4, az: -6, bx: 12, bz: -6, nx: 0, nz: -1 }];
    const priv = lamps as unknown as {
      chunks: Map<string, unknown>;
      lampsById: Map<string, unknown>;
      parkingIndexes: Map<string, unknown>;
      parkingQueue: Set<string>;
      queue: Set<string>;
      initialQueue: Set<string>;
      deferredNeighbours: unknown[];
      job: unknown;
      shops: GridIndex<unknown>;
      index: GridIndex<unknown>;
      baseIndex: GridIndex<unknown>;
      riverLights: GridIndex<unknown>;
    };
    const assertEmpty = () => {
      expect(priv.chunks.size).toBe(0);
      expect(priv.lampsById.size).toBe(0);
      expect(priv.parkingIndexes.size).toBe(0);
      expect(priv.parkingQueue.size).toBe(0);
      expect(priv.queue.size).toBe(0);
      expect(priv.initialQueue.size).toBe(0);
      expect(priv.deferredNeighbours).toHaveLength(0);
      expect(priv.job).toBeNull();
      expect([priv.shops, priv.index, priv.baseIndex, priv.riverLights].map(gridSize)).toEqual([0, 0, 0, 0]);
      expect(exclusions.size).toBe(0);
      expect(obstacles.size).toBe(0);
    };
    for (let i = 0; i < 100; i++) {
      lamps.addChunk('0,0', roads, areas, shops);
      lamps.pump(Infinity);
      expect(lamps.pending).toBe(0);
      expect(priv.index.query(40, 40, 80).length).toBeGreaterThan(0);
      expect(gridSize(priv.shops)).toBeGreaterThan(0);
      lamps.removeChunk('0,0');
      lamps.pump(Infinity);
      expect(lamps.pending).toBe(0);
      assertEmpty();
    }
  });

  it('úkryty před deštěm po 100 načteních a odebrání dlaždice uvolní své body i kolize se seznamem posluchačů', () => {
    const loaded = new Set<LoadedTile>();
    const ctx = {
      world: {
        onTileLoaded: [] as ((t: LoadedTile) => void)[],
        onTileUnloaded: [] as ((t: LoadedTile) => void)[],
        forEachTile: (fn: (t: LoadedTile) => void) => { for (const t of loaded) fn(t); },
      },
    } as unknown as GameCtx;
    const cover = new RainCover(ctx);
    const moved: ((from: { x: number; z: number }, to: { x: number; z: number; tile: string }) => void)[] = [];
    cover.connect([{ x: 5, z: 2, tile: '0,0' }], moved);
    const tile = {
      key: '0,0',
      infos: [{
        rec: { p: Float32Array.of(0, 0, 10, 0, 10, 10, 0, 10) },
        arcades: [{ edge: 0, t0: 0, t1: 10, depth: 3 }],
      }],
      data: { furn: Float32Array.of(20, 1, FURN_KINDS.indexOf('shelter'), 0) },
    } as unknown as LoadedTile;
    const grid = (cover as unknown as { grid: GridIndex<unknown> }).grid;
    for (let i = 0; i < 100; i++) {
      loaded.add(tile);
      for (const fn of ctx.world.onTileLoaded) fn(tile);
      expect(gridSize(grid)).toBeGreaterThan(0);
      // přesunuté dveře: starý bod přestane platit, nový zmizí s dlaždicí
      for (const fn of moved) fn({ x: 5, z: 2 }, { x: 7, z: 2, tile: '0,0' });
      const doors = (grid.query(6, 2, 2, [], false) as { kind: string; x: number; valid: boolean }[]).filter(s => s.kind === 'door' && s.valid);
      expect(doors.map(s => s.x)).toEqual([7]);
      for (const fn of ctx.world.onTileUnloaded) fn(tile);
      loaded.delete(tile);
      expect(gridSize(grid)).toBe(0);
    }
  });

  it('mobiliář po 100 načteních a odebrání dlaždice vrátí počty, kolize i vazby na sloupky na počáteční stav', () => {
    const canvas = () => {
      const context = {
        clearRect() {}, fillRect() {}, strokeRect() {}, fillText() {},
        measureText: (text: string) => ({ width: text.length * 10 }),
      };
      return { width: 0, height: 0, getContext: () => context };
    };
    vi.stubGlobal('document', {
      createElement: (tag: string) => tag === 'canvas' ? canvas() : {},
      fonts: { add() {} },
    });
    vi.stubGlobal('FontFace', class {
      load() { return Promise.resolve(this); }
    });
    const collisionKeys = new Map<string, unknown>();
    const collision = {
      addSegs: (key: string, segs: unknown) => { collisionKeys.set(key, segs); },
      removeTile: (key: string) => { collisionKeys.delete(key); },
      footLift: () => 0, standAt: () => 0,
    } as unknown as Collision;
    const ctx = {
      scene: new THREE.Scene(),
      collision,
      terrain: { isPortalCut: () => false, heightAt: () => 0, isWater: () => false },
      camera: { position: new THREE.Vector3() },
      time: { date: new Date(2026, 6, 15), onDay: [] as (() => void)[] },
      world: {
        base: { passages: [] as { id: number }[] },
        onTileLoaded: [] as ((t: LoadedTile) => void)[],
        onTileUnloaded: [] as ((t: LoadedTile) => void)[],
        forEachTile: (_fn: (t: LoadedTile) => void) => {},
      },
    } as unknown as GameCtx;
    const furniture = new StreetFurniture(ctx);
    const furn = Float32Array.of(
      1, 2, FURN.indexOf('bench'), 0,
      5, 6, FURN.indexOf('bollard'), 0,
      10, 10, FURN.indexOf('cafe_table'), 0,
    );
    const tile = { key: '0,0', data: { furn } } as unknown as LoadedTile;
    const priv = furniture as unknown as {
      tiles: Map<string, unknown>;
      deviceCollision: Map<string, unknown>;
      deviceEffects: Map<string, unknown>;
      lastDeviceSteps: Map<string, unknown>;
    };
    for (let i = 0; i < 100; i++) {
      for (const fn of ctx.world.onTileLoaded) fn(tile);
      expect(furniture.stats.tiles).toBe(1);
      expect(furniture.stats.total).toBe(3);
      expect(priv.tiles.size).toBe(1);
      expect(priv.deviceCollision.size).toBe(1);
      expect(collisionKeys.size).toBe(3);
      for (const fn of ctx.world.onTileUnloaded) fn(tile);
      expect(furniture.stats.tiles).toBe(0);
      expect(furniture.stats.total).toBe(0);
      expect(priv.tiles.size).toBe(0);
      expect(priv.deviceCollision.size).toBe(0);
      expect(priv.deviceEffects.size).toBe(0);
      expect(priv.lastDeviceSteps.size).toBe(0);
      expect(collisionKeys.size).toBe(0);
    }
  });
});
