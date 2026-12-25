// Čistý výběr titulků. Čas v ms dodává volající, nezávisle na hodinách hry a hlasitosti.
import type { Params, TKey } from '../i18n';

export interface SoundPoint { x: number; z: number }
type SoundKind = 'siren' | 'speech' | 'thunder' | 'tram' | 'orloj' | 'fire' | 'water' | 'hydraulic' | 'dump' | 'market' | 'rain' | 'animal' | 'whistle' | 'drone';
type LoopKind = 'fire' | 'water' | 'hydraulic';
type EventKind = Exclude<SoundKind, 'siren' | LoopKind>;

export interface SoundCue {
  kind: SoundKind;
  key: TKey;
  params?: Params;
  source?: SoundPoint;
  from: number;
  until: number;
}

export const CAPTION_ROWS = 3;
const PRIORITY: Record<SoundKind, number> = {
  siren: 4, speech: 3, fire: 2, water: 2, hydraulic: 2, dump: 2, tram: 2, thunder: 1, orloj: 0, market: -1, rain: -1, animal: -1, whistle: 1, drone: 2,
};
const DURATION = { speech: 4600, tram: 2500, thunder: 3500, orloj: 3200, dump: 2400, market: 3500, rain: 3000, animal: 2200, whistle: 2200, drone: 3000 };
const EMPTY: readonly SoundCue[] = [];

function selectSoundCues(cues: readonly SoundCue[], now: number, outdoors: boolean): readonly SoundCue[] {
  const active = cues.filter(c => c.from <= now && now < c.until && (outdoors || !c.source));
  active.sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || b.from - a.from);
  const selected: SoundCue[] = [];
  for (const cue of active) {
    if (!selected.some(c => c.key === cue.key)) selected.push(cue);
    if (selected.length === CAPTION_ROWS) break;
  }
  return selected;
}

/** Osm směrů vůči pohledu kamery, po směru hodinových ručiček od přímého směru. */
export function soundSector(dx: number, dz: number, fx: number, fz: number): number | null {
  if (Math.hypot(dx, dz) < 0.5 || Math.hypot(fx, fz) < 1e-4) return null;
  const right = -fz * dx + fx * dz, forward = fx * dx + fz * dz;
  return (Math.round(Math.atan2(right, forward) * 4 / Math.PI) + 8) % 8;
}

export class SoundCaptions {
  private on = false;
  private siren: (SoundCue & { source: SoundPoint }) | null = null;
  private effects: SoundCue[] = [];
  private loops = new Map<string, SoundCue>();

  get enabled(): boolean { return this.on; }
  set enabled(value: boolean) {
    this.on = value;
    if (!value) {
      this.siren = null;
      this.effects.length = 0;
      this.loops.clear();
    }
  }

  setSiren(key: TKey, source: SoundPoint): void {
    if (!this.on) return;
    if (!this.siren || this.siren.key !== key) {
      this.siren = { key, kind: 'siren', source: { x: source.x, z: source.z }, from: -Infinity, until: Infinity };
    } else {
      this.siren.source.x = source.x;
      this.siren.source.z = source.z;
    }
  }
  stopSiren(): void { this.siren = null; }

  /** Trvalý titulek pro zvukovou smyčku; volání obnovuje polohu, nehlásí tutéž smyčku znovu. */
  setLoop(id: string, kind: LoopKind, key: TKey, source: SoundPoint): void {
    if (!this.on) return;
    let cue = this.loops.get(id);
    if (!cue || cue.key !== key) {
      cue = { key, kind, from: -Infinity, until: Infinity, source: { x: source.x, z: source.z } };
      this.loops.set(id, cue);
    } else if (cue.source) {
      cue.source.x = source.x;
      cue.source.z = source.z;
    } else cue.source = { x: source.x, z: source.z };
  }
  stopLoop(id: string): void { this.loops.delete(id); }

  emit(kind: EventKind, key: TKey, now: number, opts: {
    params?: Params; source?: SoundPoint; delay?: number; duration?: number;
  } = {}): void {
    if (!this.on) return;
    const from = now + (opts.delay ?? 0);
    const source = opts.source && { x: opts.source.x, z: opts.source.z };
    // Syntéza novým hlášením zruší předchozí. Hromy mohou dorazit v jiném pořadí než blesky.
    this.effects = this.effects.filter(c => now < c.until && (kind === 'thunder' ||
      (kind === 'speech' ? c.kind !== 'speech' : c.key !== key)));
    if (this.effects.length >= 16) this.effects.shift();
    this.effects.push({ key, kind, from, source, params: opts.params, until: from + (opts.duration ?? DURATION[kind]) });
  }

  current(now: number, outdoors: boolean): readonly SoundCue[] {
    if (!this.on || (!this.siren && !this.effects.length && !this.loops.size)) return EMPTY;
    if (this.effects.some(c => now >= c.until)) this.effects = this.effects.filter(c => now < c.until);
    return selectSoundCues(this.siren ? [this.siren, ...this.loops.values(), ...this.effects] : [...this.loops.values(), ...this.effects], now, outdoors);
  }
}
