import { describe, expect, it, vi } from 'vitest';
import { SAMPLES } from '../../src/audio/sampleList';
import { SampleBank } from '../../src/audio/sampleBank';
import { SoundCaptions } from '../../src/audio/soundCaptions';
import { MAX_SHOTS, WorldSounds } from '../../src/audio/WorldSounds';
import { airCutoff, WORLD_SOUNDS, worldGain, type WorldSound } from '../../src/audio/worldSoundList';
import { DroneSound, rotorRate, stepSpin } from '../../src/audio/DroneSound';
import type { DroneFlightState } from '../../src/vehicles/droneFlightLogic';
import { BIRDS, birdRates, noBirds, type BirdName } from '../../src/city/birdChoir';
import { ambienceMix, type AmbientCtx, type AmbientEnv } from '../../src/city/ambienceMix';
import { foliage, hasRoof, silentLoops, soundscape } from '../../src/city/soundscape';

const param = () => ({ value: 0, setTargetAtTime: vi.fn() });
const node = () => ({ gain: param(), pan: param(), frequency: param(), Q: param(), playbackRate: param(), type: '', connect: vi.fn((n: unknown) => n), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null as (() => void) | null });
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

function setup() {
  const sources: ReturnType<typeof node>[] = [];
  const context = { currentTime: 1, destination: {}, createBufferSource: () => { const n = node(); sources.push(n); return n; }, createGain: node, createBiquadFilter: node, createStereoPanner: node };
  const samples = new SampleBank(async () => new ArrayBuffer(1), async () => ({ length: 1000, numberOfChannels: 1, duration: 20 }) as AudioBuffer, () => 0);
  samples.enabled = true;
  const audio = { context: context as unknown as AudioContext, samples, captions: new SoundCaptions(), muted: false, volumes: { effects: 1, ambient: 1 }, yaw: 0, ear: { x: 0, y: 1.6, z: 0 } };
  return { audio, context, sources, world: new WorldSounds(audio) };
}

describe('zvuky na místě', () => {
  it('každý zvuk má v souboru své úseky, smyčka svůj rozsah', () => {
    for (const s of Object.values(WORLD_SOUNDS) as WorldSound[]) {
      if (s.mark) expect(SAMPLES[s.sample].marks?.[s.mark]?.length, s.mark).toBeGreaterThan(0);
      else expect(SAMPLES[s.sample].loop).toBeDefined();
      expect(worldGain(s, s.far)).toBe(0);
      expect(worldGain(s, s.near)).toBeCloseTo(s.gain / 2);
    }
    expect(airCutoff(100)).toBeLessThan(airCutoff(10) / 1.8);
  });

  it('první volání stáhne nahrávku, další hraje; daleko, uvnitř a ztlumený mlčí', async () => {
    const { audio, world, sources } = setup();
    expect(world.play('kick', 3, 0, 0)).toBe(false);
    await flush();
    expect(world.play('kick', 3, 0, 0)).toBe(true);
    expect(sources).toHaveLength(1);
    sources[0].onended!();
    expect(sources[0].disconnect).toHaveBeenCalledOnce();
    expect(world.playing).toBe(0);
    expect(world.play('kick', 500, 0, 0)).toBe(false);
    world.outdoors = false;
    expect(world.play('bounce', 3, 0, 0)).toBe(false);
    world.outdoors = true; audio.muted = true;
    expect(world.play('bounce', 3, 0, 0)).toBe(false);
  });

  it('hlasů je nejvýš osm a důležitější nahradí méně důležitý', async () => {
    const { world, context } = setup();
    world.play('metal', 1, 0, 0); await flush();
    for (let i = 0; i < 20; i++) { context.currentTime += 1; world.play('metal', 1, 0, 0); }
    expect(world.playing).toBe(MAX_SHOTS);
    expect(world.play('whistleShort', 1, 0, 0)).toBe(true);
    expect(world.playing).toBe(MAX_SHOTS);
  });

  it('smyčka bez obnovení sama skončí a pustí nahrávku z paměti', async () => {
    const { world, context, audio, sources } = setup();
    const pin = vi.spyOn(audio.samples, 'pin');
    world.loop('d', 'drone', 5, 5, 0); await flush();
    expect(world.loop('d', 'drone', 5, 5, 0)).toBe(true);
    world.update(); expect(world.playing).toBe(1);
    // jeden dlouhý snímek ji nepřeruší
    context.currentTime += 1; world.update(); expect(world.playing).toBe(1);
    // pauza: běží jen update() bez loop()
    world.update();
    expect(world.playing).toBe(0);
    expect(sources[0].stop).toHaveBeenCalledOnce();
    sources[0].onended!();
    expect(pin.mock.calls).toEqual([['drone', true], ['drone', false]]);
  });

  it('štěkot má titulek i při vypnutém zvuku, ale neopakuje se každou vteřinu', () => {
    const { audio, world } = setup();
    audio.captions.enabled = true; audio.muted = true;
    const emit = vi.spyOn(audio.captions, 'emit');
    world.play('dogLarge', 5, 0, 0); world.play('dogSmall', 5, 0, 0);
    expect(emit).toHaveBeenCalledOnce();
  });
});

describe('dron', () => {
  it('roztočí se asi za sekundu, doběhne i po sbalení a pípá jen s docházející baterií ve vzduchu', () => {
    let spin = 0;
    for (let i = 0; i < 60; i++) spin = stepSpin(spin, true, 1 / 60);
    expect(spin).toBeGreaterThan(0.85);
    const still = { x: 0, y: 0, z: 0 };
    expect(rotorRate(1, still)).toBe(1);
    expect(rotorRate(1, { x: 16, y: 0, z: 0 })).toBeGreaterThan(1.1);
    expect(rotorRate(0.2, still)).toBeLessThan(0.6);
    const loop = vi.fn(), droneBeep = vi.fn();
    const sound = new DroneSound({ world: { loop } as unknown as WorldSounds, droneBeep, captions: { enabled: false, emit: vi.fn() } });
    const flight = (phase: DroneFlightState['phase'], charge = 1, reason: DroneFlightState['reason'] = null) =>
      ({ mode: { phase, offerReturn: false, reason }, charge, home: still, state: { position: still, velocity: still } });
    sound.update(1.2, flight('flying')); sound.update(3, flight('returning'));
    expect(droneBeep, 'návrat na povel s nabitou baterií').not.toHaveBeenCalled();
    sound.update(1, flight('returning', 0.15)); sound.update(1, flight('returning', 0.15)); expect(droneBeep).toHaveBeenCalledOnce();
    sound.update(5, flight('landed', 0.04, 'battery')); sound.update(5, flight('landed', 0.04, 'battery'));
    expect(droneBeep, 'na zemi nepípá').toHaveBeenCalledOnce();
    sound.update(1.2, flight('flying'));
    sound.update(0.5, null); expect(sound.spin).toBeGreaterThan(0);
    loop.mockClear(); sound.update(1, null); sound.update(1, null);
    expect(sound.spin).toBe(0); expect(loop).not.toHaveBeenCalled();
  });
});

const spring: AmbientCtx = { month: 4, day: 5, hour: 5.6, elevation: 1, temp: 10, rain: 0, snow: 0, wind: 1 };
const none: AmbientEnv = { traffic: 0, crowd: 0, water: 0, park: 0, height: 0, tram: 0 };
const birds = (c: Partial<AmbientCtx>, e: Partial<AmbientEnv> = { park: 1 }, gulls = 0) => birdRates({ ...spring, ...c }, { ...none, ...e }, gulls, noBirds());
const sum = (r: Record<BirdName, number>) => BIRDS.reduce((s, b) => s + r[b], 0);

describe('ptáci podle období a hodiny', () => {
  it('ranní sbor je hlasitější než poledne a jaro než prosinec', () => {
    const dawn = birds({}), noon = birds({ hour: 13, elevation: 56 }), winter = birds({ month: 11, day: 22, hour: 12, elevation: 16, temp: 2 });
    expect(sum(dawn)).toBeGreaterThan(sum(noon) * 1.5);
    expect(sum(noon)).toBeGreaterThan(sum(winter) * 2);
    for (const b of ['blackbird', 'chaffinch', 'nightingale', 'redstart'] as const) expect(winter[b], b).toBe(0);
    expect(winter.sparrow).toBeGreaterThan(0);
  });

  it('slavík a puštík zpívají v noci v parku, ostatní mlčí', () => {
    const night = birds({ hour: 1, elevation: -20 });
    expect(night.nightingale).toBeGreaterThan(0.05);
    expect(night.owl).toBeGreaterThan(0);
    expect(sum(night)).toBeCloseTo(night.nightingale + night.owl);
    expect(sum(birds({ hour: 1, elevation: -20 }, {}))).toBe(0);
    expect(birds({ month: 6, day: 15, hour: 1, elevation: -15 }).nightingale).toBe(0);
  });

  it('vrabec a rehek patří do ulic, racek k vodě, déšť ptáky umlčí', () => {
    const street = birds({ hour: 9, elevation: 30 }, {}), park = birds({ hour: 9, elevation: 30 });
    expect(street.sparrow).toBeGreaterThan(park.sparrow);
    expect(street.redstart).toBeGreaterThan(0); expect(park.redstart).toBe(0);
    expect(birds({ hour: 12, elevation: 15 }, { water: 1 }, 1).gull).toBeGreaterThan(0.05);
    expect(birds({ hour: 12, elevation: 15 }, {}, 1).gull).toBe(0);
    expect(sum(birds({ rain: 1 }))).toBeLessThan(sum(birds({})) * 0.2);
  });
});

const levels = (c: Partial<AmbientCtx>, e: Partial<AmbientEnv>, p = {}) => {
  const ctx = { ...spring, ...c }, env = { ...none, ...e };
  return soundscape(env, ctx, ambienceMix(env, ctx, 0), { enclosure: 0.5, covered: false, market: 0, ...p }, silentLoops());
};

describe('počasí na površích a lidé podle místa', () => {
  it('listí šumí jen olistěné, v zimě hučí holé větve', () => {
    expect(foliage(6, 1)).toBe(1); expect(foliage(0, 10)).toBe(0);
    const summer = levels({ month: 6, wind: 9 }, { park: 1 }), winter = levels({ month: 0, wind: 9 }, { park: 1 });
    expect(summer.leaves).toBeGreaterThan(0.2); expect(winter.leaves).toBe(0);
    expect(winter.windBare).toBeGreaterThan(summer.windBare);
    expect(levels({ month: 6, wind: 1 }, { park: 1 }).leaves).toBeLessThan(0.03);
  });

  it('v autě bubnuje déšť do střechy, mezi stánky do prken', () => {
    const street = levels({ rain: 0.8 }, {}), car = levels({ rain: 0.8 }, {}, { vehicle: true }), stalls = levels({ rain: 0.8 }, {}, { market: 1 });
    expect(street.rainMetal).toBe(0); expect(car.rainMetal).toBeGreaterThan(0.4);
    expect(car.rainHeavy).toBeLessThan(street.rainHeavy / 2);
    expect(stalls.rainWood).toBeGreaterThan(0.2); expect(street.rainWood).toBe(0);
    expect(hasRoof('taxi')).toBe(true); expect(hasRoof('ebike')).toBe(false); expect(hasRoof(undefined)).toBe(false);
  });

  it('pár lidí zní jako rozhovor, plné náměstí jako dav, noc bez lidí mlčí', () => {
    const few = levels({ hour: 14 }, { crowd: 0.2 }), many = levels({ hour: 14 }, { crowd: 1 });
    expect(few.chat).toBeGreaterThan(0.08); expect(many.chat).toBe(0); expect(many.crowd).toBeGreaterThan(0.4);
    expect(levels({ hour: 3 }, { crowd: 0.2 }).chat).toBe(0);
  });

  it('cvrčci hrají za teplé letní noci v zeleni, ne v zimě ani ve dne', () => {
    const warm = { month: 7, hour: 23, elevation: -20, temp: 20 };
    const night = levels(warm, { park: 1, crowd: 0.2 });
    expect(night.crickets).toBeGreaterThan(0.1); expect(night.crickets).toBeLessThan(0.2);
    expect(night.chat).toBeLessThan(levels(warm, { crowd: 0.2 }).chat);
    expect(levels(warm, {}).crickets).toBeLessThan(0.05);
    for (const c of [{ month: 0 }, { elevation: 30 }, { temp: 8 }, { rain: 0.5 }]) expect(levels({ ...warm, ...c }, { park: 1 }).crickets).toBe(0);
  });
});
