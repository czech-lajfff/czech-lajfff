// Společný výstup všech zvuků: skupiny → dozvuk podle místa → omezovač → reproduktory.
import { SPACES, type SpaceKind } from './space';

export type SoundGroup = 'city' | 'vehicles' | 'people' | 'ui' | 'music';

/** Kolik signálu skupiny jde do dozvuku. Nahrávky ruchu města ozvěnu už obsahují, rozhraní a hudba ji mít nemají. */
const SEND: Record<SoundGroup, number> = { city: 0, vehicles: 0.7, people: 1, ui: 0, music: 0 };
export const LIMIT_DB = -6;
/** strop výstupu (−0,45 dBFS); tvarovač zachytí náběhy, které omezovač nestihne */
export const CEILING = 0.95;
const KNEE = 0.72;

/**
 * DynamicsCompressor sám dorovnává hlasitost (Web Audio API: (1 / zesílení v plné úrovni)^0,6). Tady má jen krotit
 * špičky, proto se dorovnání odečte a tichý zvuk projde beze změny.
 */
export function makeupCompensation(thresholdDb: number, ratio: number): number {
  const reduction = -thresholdDb * (1 - 1 / ratio);
  return Math.pow(10, -0.6 * reduction / 20);
}

/** Do KNEE přímka, výš se křivka hladce ohne ke stropu CEILING. */
export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const room = CEILING - KNEE;
  return Math.sign(x) * (KNEE + room * Math.tanh((a - KNEE) / room));
}

function clipCurve(points = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) curve[i] = softClip(i / (points - 1) * 2 - 1);
  return curve;
}

/** Odezva prostoru: řídké první odrazy a hustý doznívající šum, pro každý kanál jiný. */
export function impulseResponse(rate: number, kind: SpaceKind, random: () => number = Math.random): Float32Array<ArrayBuffer>[] {
  const { decay, cutoff } = SPACES[kind], length = Math.max(1, Math.floor(rate * decay));
  const smooth = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
  const channels = [new Float32Array(length), new Float32Array(length)];
  for (const data of channels) {
    let low = 0, energy = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate, build = Math.min(1, t / 0.012);
      low += (random() * 2 - 1 - low) * smooth;
      data[i] = low * build * Math.pow(10, -3 * t / decay);
    }
    for (let k = 0; k < 6; k++) {
      const at = Math.floor((0.002 + random() * 0.05 * Math.min(1, decay)) * rate);
      if (at < length) data[at] += (random() < 0.5 ? -1 : 1) * 0.5 * (1 - k / 8);
    }
    for (const v of data) energy += v * v;
    // Stejná energie pro každý prostor, hlasitost dozvuku určuje jen `wet`.
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0;
    for (let i = 0; i < length; i++) data[i] *= scale;
  }
  return channels;
}

interface Room { kind: SpaceKind; delay: DelayNode; convolver: ConvolverNode; wet: GainNode }

const mixers = new WeakMap<BaseAudioContext, SoundMixer>();

/** Vstup skupiny pro daný kontext. Bez mixeru (testy, starý prohlížeč) hraje zvuk rovnou na výstup. */
export function soundOut(ctx: BaseAudioContext, group: SoundGroup): AudioNode {
  return mixers.get(ctx)?.input(group) ?? ctx.destination;
}

export class SoundMixer {
  private groups = {} as Record<SoundGroup, GainNode>;
  private master: GainNode;
  private send: GainNode;
  private room: Room | null = null;
  private impulses = new Map<SpaceKind, AudioBuffer>();
  private predelay = NaN;
  private closing = new Set<ReturnType<typeof setTimeout>>();

  constructor(private ctx: BaseAudioContext) {
    const c = ctx, ratio = 20;
    this.master = c.createGain();
    this.send = c.createGain();
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = LIMIT_DB;
    limiter.knee.value = 0;
    limiter.ratio.value = ratio;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.18;
    const makeup = c.createGain();
    makeup.gain.value = makeupCompensation(LIMIT_DB, ratio);
    const clip = c.createWaveShaper();
    clip.curve = clipCurve();
    this.master.connect(limiter).connect(makeup).connect(clip).connect(c.destination);
    for (const name of Object.keys(SEND) as SoundGroup[]) {
      const g = this.groups[name] = c.createGain();
      g.connect(this.master);
      if (SEND[name] > 0) {
        const s = c.createGain();
        s.gain.value = SEND[name];
        g.connect(s).connect(this.send);
      }
    }
    mixers.set(ctx, this);
  }

  input(group: SoundGroup): AudioNode { return this.groups[group]; }

  /** hlasitost celé skupiny 0–1 (např. zeslabení města při hudbě nebo hlášení) */
  setGroup(group: SoundGroup, gain: number, seconds = 0.2): void {
    this.groups[group].gain.setTargetAtTime(gain, this.ctx.currentTime, seconds);
  }

  get space(): SpaceKind | null { return this.room?.kind ?? null; }

  /** Vymění dozvuk prolnutím; stejný prostor jen doladí zpoždění prvního odrazu. */
  setSpace(kind: SpaceKind, predelay = SPACES[kind].predelay): void {
    const now = this.ctx.currentTime;
    if (this.room?.kind === kind) {
      if (Math.abs(predelay - this.predelay) > 0.004) {
        this.predelay = predelay;
        this.room.delay.delayTime.setTargetAtTime(predelay, now, 0.6);
      }
      return;
    }
    const old = this.room;
    if (old) {
      old.wet.gain.setTargetAtTime(0, now, 0.25);
      const timer = setTimeout(() => {
        this.closing.delete(timer);
        old.delay.disconnect(); old.convolver.disconnect(); old.wet.disconnect();
        try { this.send.disconnect(old.delay); } catch { /* už odpojený */ }
      }, 1500);
      this.closing.add(timer);
    }
    const delay = this.ctx.createDelay(0.25), convolver = this.ctx.createConvolver(), wet = this.ctx.createGain();
    delay.delayTime.value = predelay;
    convolver.normalize = false;
    convolver.buffer = this.impulse(kind);
    wet.gain.value = 0;
    wet.gain.setTargetAtTime(SPACES[kind].wet, now, 0.3);
    this.send.connect(delay).connect(convolver).connect(wet).connect(this.master);
    this.predelay = predelay;
    this.room = { kind, delay, convolver, wet };
  }

  private impulse(kind: SpaceKind): AudioBuffer {
    let buffer = this.impulses.get(kind);
    if (!buffer) {
      const channels = impulseResponse(this.ctx.sampleRate, kind);
      buffer = this.ctx.createBuffer(2, channels[0].length, this.ctx.sampleRate);
      channels.forEach((data, i) => buffer!.copyToChannel(data, i));
      this.impulses.set(kind, buffer);
    }
    return buffer;
  }
}
