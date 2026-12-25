// Zvuky na místě ve světě. Jednorázové play() a smyčky loop() s útlumem, stranou, pohlcením ve vzduchu a zakrytím zdmi.
import { soundOut } from './mixer';
import type { SampleBank } from './sampleBank';
import { SAMPLES } from './sampleList';
import type { SoundCaptions } from './soundCaptions';
import { occlusion, occlusionFilter, type RayDistance } from './space';
import { airCutoff, worldGain, WORLD_SOUNDS, type LoopName, type ShotName, type WorldSound } from './worldSoundList';

export const MAX_SHOTS = 8;
export const MAX_LOOPS = 4;
/** sekundy bez obnovení, po kterých smyčka dozní: volající ji nemusí ukončovat */
const STALE = 0.4;
/** a tolik snímků bez obnovení: jediný dlouhý snímek smyčku nepřeruší */
const STALE_FRAMES = 3;
/** sekundy mezi přepočty hlasitosti a strany smyčky */
const REFRESH = 0.08;
const FADE = 0.12;
const CAPTION_EVERY = 20_000;

export interface WorldAudio {
  readonly context: AudioContext | null;
  readonly samples: SampleBank;
  readonly captions: SoundCaptions;
  readonly muted: boolean;
  readonly volumes: { effects: number; ambient: number };
  readonly yaw: number;
  readonly ear: { readonly x: number; readonly y: number; readonly z: number };
}

interface Chain { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; rank: number }
interface Loop extends Chain { sound: WorldSound; seen: number; missed: number; next: number }
interface Heard { gain: number; pan: number; cutoff: number }

export class WorldSounds {
  /** paprsek proti zdem; nastaví ho ambient */
  ray: RayDistance | null = null;
  /** mimo budovu a metro; uvnitř venkovní zvuky na místě nehrají */
  outdoors = true;
  private shots = new Set<Chain>();
  private loops = new Map<string, Loop>();
  private last = new Map<string, number>();
  private noted = new Map<string, number>();
  private heard: Heard = { gain: 0, pan: 0, cutoff: 0 };

  constructor(private audio: WorldAudio) {}

  /** výška uší posluchače */
  get earY(): number { return this.audio.ear.y; }
  get playing(): number { return this.shots.size + this.loops.size; }

  /**
   * Zahraje náhodnou variantu zvuku na místě. Vrátí false, když nehraje: je daleko, zvuk je vypnutý, hlasy jsou plné
   * nebo se nahrávka teprve stahuje (volání stažení vyžádá).
   */
  play(name: ShotName, x: number, y: number, z: number, level = 1): boolean {
    const a = this.audio, c = a.context, s: WorldSound = WORLD_SOUNDS[name];
    if (!c || !this.outdoors || !(level > 0)) return false;
    const h = this.hear(s, x, y, z);
    if (h.gain * level < 0.0015) return false;
    this.note(s, x, z);
    if (a.muted) return false;
    const buffer = a.samples.get(s.sample), now = c.currentTime;
    if (!buffer || now - (this.last.get(name) ?? -Infinity) < (s.every ?? 0) || !this.room(s.rank ?? 0)) return false;
    this.last.set(name, now);
    const list = SAMPLES[s.sample].marks![s.mark!], [start, length] = list[Math.floor(Math.random() * list.length)];
    const v = this.chain(c, s, buffer, h);
    v.source.playbackRate.value = 0.95 + Math.random() * 0.1;
    v.gain.gain.value = h.gain * level;
    v.source.onended = () => { this.shots.delete(v); disconnect(v); };
    this.shots.add(v);
    v.source.start(now, start, length);
    return true;
  }

  /** Smyčka na místě; volá se každý snímek, dokud má hrát, a po posledním volání sama dozní. */
  loop(id: string, name: LoopName, x: number, y: number, z: number, level = 1, rate = 1): boolean {
    const a = this.audio, c = a.context, s: WorldSound = WORLD_SOUNDS[name];
    if (!c) return false;
    const now = c.currentTime;
    let v = this.loops.get(id);
    if (v && now < v.next) { v.seen = now; v.missed = 0; return true; }
    const h = this.hear(s, x, y, z), gain = this.outdoors && !a.muted ? h.gain * level : 0;
    if (!v) {
      if (gain < 0.003 || this.loops.size >= MAX_LOOPS) return false;
      const buffer = a.samples.get(s.sample);
      if (!buffer) return false;
      const [start, end] = SAMPLES[s.sample].loop!, node = this.chain(c, s, buffer, h);
      node.source.loop = true; node.source.loopStart = start; node.source.loopEnd = end;
      node.source.playbackRate.value = rate;
      node.gain.gain.value = 0;
      node.source.start(now, start + Math.random() * (end - start));
      a.samples.pin(s.sample, true);
      this.loops.set(id, v = { ...node, sound: s, seen: now, missed: 0, next: 0 });
    }
    v.seen = now; v.missed = 0; v.next = now + REFRESH;
    v.gain.gain.setTargetAtTime(gain, now, FADE);
    v.pan.pan.setTargetAtTime(h.pan, now, FADE);
    v.filter.frequency.setTargetAtTime(h.cutoff, now, FADE);
    v.source.playbackRate.setTargetAtTime(rate, now, FADE);
    return true;
  }

  /** Jednou za snímek: ukončí smyčky, které nikdo neobnovil. */
  update(): void {
    const c = this.audio.context;
    if (!c) return;
    for (const [id, v] of this.loops) {
      if (++v.missed < STALE_FRAMES || c.currentTime - v.seen < STALE) continue;
      this.loops.delete(id);
      const end = c.currentTime + FADE * 5;
      v.gain.gain.setTargetAtTime(0, c.currentTime, FADE);
      v.source.onended = () => { disconnect(v); this.audio.samples.pin(v.sound.sample, false); };
      v.source.stop(end);
    }
  }

  private hear(s: WorldSound, x: number, y: number, z: number): Heard {
    const { ear, yaw, volumes } = this.audio, dx = x - ear.x, dz = z - ear.z, flat = Math.hypot(dx, dz), d = Math.hypot(flat, y - ear.y);
    const h = this.heard;
    h.gain = worldGain(s, d) * (s.group === 'city' ? volumes.ambient : volumes.effects);
    h.cutoff = airCutoff(d);
    // Blízký zdroj nebo zdroj nad hlavou je uprostřed.
    h.pan = d < 0.01 ? 0 : 0.9 * (-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / Math.max(d, 1.5);
    if (h.gain > 0 && this.ray && !s.high && flat > 3) {
      // Nad střechou dron zdi nezakryjí: paprsek jde ve výšce zdroje, nejníž u uší.
      const f = occlusionFilter(occlusion(this.ray, ear, { x, z }, Math.max(ear.y, y), 2));
      h.gain *= f.gain; h.cutoff = Math.min(h.cutoff, f.cutoff);
    }
    return h;
  }

  private chain(c: AudioContext, s: WorldSound, buffer: AudioBuffer, h: Heard): Chain {
    const source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(), pan = c.createStereoPanner();
    source.buffer = buffer;
    filter.type = 'lowpass'; filter.Q.value = 0.4; filter.frequency.value = h.cutoff;
    pan.pan.value = h.pan;
    source.connect(filter).connect(gain).connect(pan).connect(soundOut(c, s.group));
    return { source, filter, gain, pan, rank: s.rank ?? 0 };
  }

  /** Uvolní místo pro důležitější zvuk; stejně důležité nebo důležitější nechá dohrát. */
  private room(rank: number): boolean {
    if (this.shots.size < MAX_SHOTS) return true;
    for (const v of this.shots) if (v.rank < rank) { this.shots.delete(v); v.source.stop(); return true; }
    return false;
  }

  private note(s: WorldSound, x: number, z: number): void {
    const { captions } = this.audio;
    if (!captions.enabled || !s.caption) return;
    const now = performance.now(), { kind, key } = s.caption;
    if (now - (this.noted.get(key) ?? -Infinity) < CAPTION_EVERY) return;
    this.noted.set(key, now);
    captions.emit(kind, key, now, { source: { x, z } });
  }
}

function disconnect(v: Chain): void {
  v.source.disconnect(); v.filter.disconnect(); v.gain.disconnect(); v.pan.disconnect();
}
