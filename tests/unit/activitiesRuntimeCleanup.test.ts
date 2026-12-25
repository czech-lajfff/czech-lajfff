import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { disposeObject } from '../../src/attractions/common';
import { Bungee } from '../../src/attractions/Bungee';
import { BoatRace } from '../../src/attractions/BoatRace';
import { KALAMAJKA, Synth, boom } from '../../src/attractions/music';
import { TrojaSlalom } from '../../src/attractions/TrojaSlalom';
import { SwimRacers } from '../../src/sports/SwimRacers';
import { WaterSports } from '../../src/sports/WaterSports';
import type { Attractions } from '../../src/attractions/Attractions';
import type { GameCtx } from '../../src/core/ctx';

function bungeeFixture() {
  const scene = new THREE.Scene();
  const ctx = {
    scene,
    gameMode: 'sports',
    outdoors: true,
    canTravel: true,
    camera: new THREE.PerspectiveCamera(),
    collision: {
      groundAt: () => ({ x: 0, y: 0, z: 0, water: false, level: 0 }),
      resolve: (x: number, z: number) => ({ x, z, hit: false }),
      addSegs: () => {},
      removeTile: () => {},
    },
  } as unknown as Attractions['ctx'];
  const attraction = {
    ctx,
    deps: { people: null },
    ready: () => true,
    crowdOpts: (opts: Record<string, unknown> = {}) => ({
      weather: { temp: 15 }, people: null, fewerVariants: true, ...opts,
    }),
  } as unknown as Attractions;
  return { scene, attraction };
}

describe('úklid dočasných objektů aktivit, sportů a atrakcí', () => {
  it('Bungee po zrušení odebere jeřáb i diváky ze scény', () => {
    const { scene, attraction } = bungeeFixture();
    const bungee = new Bungee(attraction);
    const internal = bungee as unknown as { build(): void; disposeCrane(): void };
    internal.build();
    expect(scene.getObjectByName('bungee-crane')).toBeDefined();
    expect(scene.getObjectByName('bungee-spectators')).toBeDefined();
    internal.disposeCrane();
    expect(scene.getObjectByName('bungee-crane')).toBeUndefined();
    expect(scene.getObjectByName('bungee-spectators')).toBeUndefined();
    expect(scene.children).toHaveLength(0);
  });

  it('BoatRace při úklidu uvolní bojky včetně materiálu a instancovaných bufferů', () => {
    const scene = new THREE.Scene();
    const onImpact: unknown[] = [];
    const attraction = {
      ctx: { scene },
      deps: { vehicles: { onImpact } },
    } as unknown as Attractions;
    const race = new BoatRace(attraction);
    const buoys = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.6, 1.6, 8),
      new THREE.MeshStandardMaterial({ color: '#ff6d00' }),
      2,
    );
    scene.add(buoys);
    const disposeMesh = vi.spyOn(buoys, 'dispose');
    const disposeMaterial = vi.spyOn(buoys.material, 'dispose');
    const internal = race as unknown as { buoys: THREE.InstancedMesh | null; cleanup(): void };
    internal.buoys = buoys;
    internal.cleanup();
    expect(scene.children).not.toContain(buoys);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    expect(disposeMesh).toHaveBeenCalledTimes(1);
    expect(internal.buoys).toBeNull();
  });

  it('WaterSports při uvolnění místa přenechá bojky úklidu scény a plavce odpojí', () => {
    const scene = new THREE.Scene();
    const ctx = {
      scene,
      player: { onBoardTakeoff: undefined, onWaterEntry: undefined },
      collision: { sportSurfaces: [] },
    } as unknown as GameCtx;
    const phone = { extraApps: [] as unknown[] };
    const water = new WaterSports(ctx, {} as never, phone as never);
    const buoys = { dispose: vi.fn() };
    const swimmers = { dispose: vi.fn() };
    (water as unknown as { visual: unknown }).visual = { buoys, swimmers };
    (water as unknown as { releaseBoardSurface(): void }).releaseBoardSurface();
    expect(buoys.dispose).not.toHaveBeenCalled();
    expect(swimmers.dispose).toHaveBeenCalledTimes(1);
    expect((water as unknown as { visual: unknown }).visual).toBeNull();
  });

  it('odnačtení plaveckého areálu uvolní každou geometrii, materiál, instanci i kostru právě jednou', () => {
    const scene = new THREE.Scene();
    const ctx = {
      scene,
      player: { onBoardTakeoff: undefined, onWaterEntry: undefined, avatar: { setSwimKit: vi.fn() } },
      collision: {
        sportSurfaces: [] as unknown[],
        groundAt: () => ({ x: 0, y: 2, z: 0, water: true, level: 5 }),
      },
      terrain: { heightAt: () => 3 },
    } as unknown as GameCtx;
    const water = new WaterSports(ctx, {} as never, { extraApps: [] } as never);
    const internal = water as unknown as { buildSite(): THREE.Group; site: { obj: THREE.Object3D | null; dispose(): void } };
    const group = internal.buildSite();
    scene.add(group);
    internal.site.obj = group;
    const mesh = group.getObjectByName('stvanice-swim-racers') as THREE.SkinnedMesh;
    const wakes = group.getObjectByName('stvanice-swimmer-wakes') as THREE.InstancedMesh;
    const buoys = group.getObjectByName('stvanice-swim-course-buoys') as THREE.InstancedMesh;
    expect(mesh).toBeDefined();
    expect(wakes).toBeDefined();
    expect(buoys).toBeDefined();
    const spies = {
      meshGeometry: vi.spyOn(mesh.geometry, 'dispose'),
      meshMaterial: vi.spyOn(mesh.material as THREE.Material, 'dispose'),
      skeleton: vi.spyOn(mesh.skeleton, 'dispose'),
      wakeGeometry: vi.spyOn(wakes.geometry, 'dispose'),
      wakeMaterial: vi.spyOn(wakes.material as THREE.Material, 'dispose'),
      wakes: vi.spyOn(wakes, 'dispose'),
      buoyGeometry: vi.spyOn(buoys.geometry, 'dispose'),
      buoyMaterial: vi.spyOn(buoys.material as THREE.Material, 'dispose'),
      buoys: vi.spyOn(buoys, 'dispose'),
    };
    internal.site.dispose();
    expect(scene.children).not.toContain(group);
    for (const [name, spy] of Object.entries(spies)) expect(spy, name).toHaveBeenCalledTimes(1);
    water.dispose();
    for (const [name, spy] of Object.entries(spies)) expect(spy, name).toHaveBeenCalledTimes(1);
  });

  it('TrojaSlalom při úklidu uvolní instancované geometrie branek', () => {
    const scene = new THREE.Scene();
    const rig: { waves?: () => number } = { waves: () => 0.2 }, ctx = { scene, rig } as unknown as GameCtx;
    const slalom = new TrojaSlalom(ctx, {} as never);
    const group = new THREE.Group();
    const batch = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.7, 6), new THREE.MeshStandardMaterial(), 4);
    group.add(batch);
    scene.add(group);
    const disposeBatch = vi.spyOn(batch, 'dispose');
    const disposeGeometry = vi.spyOn(batch.geometry, 'dispose');
    const disposeMaterial = vi.spyOn(batch.material as THREE.Material, 'dispose');
    const internal = slalom as unknown as {
      sceneGroup: THREE.Group | null; foamMaterial: null; gates: unknown[]; polePairs: unknown[];
      disposeVisuals(): void;
    };
    internal.sceneGroup = group;
    internal.foamMaterial = null;
    internal.gates = [];
    internal.polePairs = [];
    internal.disposeVisuals();
    expect(scene.children).not.toContain(group);
    expect(disposeBatch).toHaveBeenCalledTimes(1);
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    expect(rig.waves).toBeUndefined();
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
  });

  it('SwimRacers je jediný vlastník svých sítí, materiálů, pásů i kostry', () => {
    const scene = new THREE.Scene();
    const racers = new SwimRacers();
    scene.add(racers.group);
    const internal = racers as unknown as { mesh: THREE.SkinnedMesh; wakes: THREE.InstancedMesh };
    const { mesh, wakes } = internal;
    const geometry = vi.spyOn(mesh.geometry, 'dispose');
    const material = vi.spyOn(mesh.material as THREE.Material, 'dispose');
    const wakeGeometry = vi.spyOn(wakes.geometry, 'dispose');
    const wakeMaterial = vi.spyOn(wakes.material as THREE.Material, 'dispose');
    const wakeDispose = vi.spyOn(wakes, 'dispose');
    const skeleton = vi.spyOn(mesh.skeleton, 'dispose');
    disposeObject(racers.group);
    for (const spy of [geometry, material, wakeGeometry, wakeMaterial, wakeDispose, skeleton]) expect(spy).not.toHaveBeenCalled();
    racers.dispose();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
    expect(wakeGeometry).toHaveBeenCalledTimes(1);
    expect(wakeMaterial).toHaveBeenCalledTimes(1);
    expect(wakeDispose).toHaveBeenCalledTimes(1);
    expect(skeleton).toHaveBeenCalledTimes(1);
  });

  it('hudba atrakcí po skončení odpojí oscilátory, zesilovače i výbuch', () => {
    class FakeParam {
      value = 0;
      setValueAtTime(): this { return this; }
      exponentialRampToValueAtTime(): this { return this; }
      linearRampToValueAtTime(): this { return this; }
      setTargetAtTime(): this { return this; }
    }
    class FakeNode {
      disconnected = false;
      readonly outputs: FakeNode[] = [];
      connect<T extends FakeNode>(target: T): T { this.outputs.push(target); return target; }
      disconnect(): void { this.disconnected = true; this.outputs.length = 0; }
    }
    class FakeSource extends FakeNode {
      onended: (() => void) | null = null;
      buffer: unknown = null;
      loop = false;
      start(): void {}
      stop(): void { this.onended?.(); }
    }
    class FakeOscillator extends FakeSource {
      type = 'sine';
      frequency = new FakeParam();
    }
    class FakeBufferSource extends FakeSource {}
    class FakeGain extends FakeNode { gain = new FakeParam(); }
    class FakeFilter extends FakeNode { type = 'lowpass'; frequency = new FakeParam(); Q = new FakeParam(); }
    class FakeAudioContext {
      sampleRate = 8000;
      currentTime = 0;
      readonly destination = new FakeNode();
      readonly sources: FakeSource[] = [];
      readonly gains: FakeGain[] = [];
      readonly filters: FakeFilter[] = [];
      createBuffer(channels: number, length: number, _sampleRate: number) {
        return { getChannelData: () => new Float32Array(length), duration: length / this.sampleRate, channels };
      }
      createGain(): FakeGain { const g = new FakeGain(); this.gains.push(g); return g; }
      createOscillator(): FakeOscillator { const o = new FakeOscillator(); this.sources.push(o); return o; }
      createBufferSource(): FakeBufferSource { const s = new FakeBufferSource(); this.sources.push(s); return s; }
      createBiquadFilter(): FakeFilter { const f = new FakeFilter(); this.filters.push(f); return f; }
    }

    const synthContext = new FakeAudioContext() as unknown as AudioContext;
    const synth = new Synth(synthContext);
    synth.play(KALAMAJKA.slice(0, 2), 0, 0.2, 'square', 0.1);
    synth.stop();
    const rawSynth = synthContext as unknown as FakeAudioContext;
    expect(rawSynth.sources.length).toBeGreaterThan(0);
    for (const source of rawSynth.sources) expect(source.disconnected).toBe(true);
    // první zesilovač je výstup syntezátoru, ostatní jsou obálky jednotlivých not
    for (const gain of rawSynth.gains) expect(gain.disconnected).toBe(true);

    const boomContext = new FakeAudioContext() as unknown as AudioContext;
    boom(boomContext, 0.2);
    const rawBoom = boomContext as unknown as FakeAudioContext;
    expect(rawBoom.sources).toHaveLength(1);
    expect(rawBoom.filters).toHaveLength(1);
    expect(rawBoom.gains).toHaveLength(1);
    expect(typeof rawBoom.sources[0].onended).toBe('function');
    rawBoom.sources[0].onended?.();
    expect(rawBoom.sources[0].disconnected).toBe(true);
    expect(rawBoom.filters[0].disconnected).toBe(true);
    expect(rawBoom.gains[0].disconnected).toBe(true);
  });
});
