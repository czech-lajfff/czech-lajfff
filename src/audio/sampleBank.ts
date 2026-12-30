// Nahrávky z public/data/audio: stahují se až po startu a jen když je místo potřebuje, dekódované mají strop paměti.
import { retryDelay } from '../world/tileRetry';
import { dataPath } from '../data/dataPath';
import { fetchIdleBytes } from '../data/idleFetch';
import { SAMPLES, type SampleId } from './sampleList';

const SAMPLE_IDLE_MS = 10_000;

/** vzorkovací kmitočet souborů; dekóduje se na něj, protože 48 kHz by jen zvětšilo paměť */
export const SAMPLE_RATE = 32_000;
export const MEMORY_LIMIT = 40 * 1024 * 1024;
const RELEASE_AFTER_MS = 45_000;
const MAX_LOADING = 2;

interface Entry { buffer: AudioBuffer | null; bytes: number; used: number; loading: boolean; fails: number; retryAt: number; pins: number }

const bytesOf = (b: AudioBuffer): number => b.length * b.numberOfChannels * 4;

async function fetchBytes(file: string): Promise<ArrayBuffer> {
  const r = await fetchIdleBytes(`${dataPath}audio/${file}`, { idleMs: SAMPLE_IDLE_MS, label: `zvuk ${file}` });
  if (!r.ok || !r.bytes) throw new Error(`HTTP ${r.status}`);
  return r.bytes;
}

function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  return new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(data);
}

export class SampleBank {
  /** stahování povolí až start hry; do té doby hraje syntéza */
  enabled = false;
  private entries = new Map<SampleId, Entry>();
  private loading = 0;

  constructor(
    private load: (file: string) => Promise<ArrayBuffer> = fetchBytes,
    private decodeAudio: (data: ArrayBuffer) => Promise<AudioBuffer> = decode,
    private now: () => number = () => performance.now(),
    private limit = MEMORY_LIMIT,
  ) {}

  /** Dekódovaný zvuk, nebo null, dokud není stažený. Volání zároveň stažení vyžádá a prodlouží život v paměti. */
  get(id: SampleId): AudioBuffer | null {
    const now = this.now();
    let e = this.entries.get(id);
    if (e) e.used = now;
    if (e?.buffer) return e.buffer;
    if (!this.enabled || e?.loading || (e && now < e.retryAt) || this.loading >= MAX_LOADING) return null;
    if (!e) this.entries.set(id, e = { buffer: null, bytes: 0, used: now, loading: false, fails: 0, retryAt: 0, pins: 0 });
    void this.start(id, e);
    return null;
  }

  private async start(id: SampleId, e: Entry): Promise<void> {
    e.loading = true;
    this.loading++;
    try {
      e.buffer = await this.decodeAudio(await this.load(SAMPLES[id].file));
      e.bytes = bytesOf(e.buffer);
      e.fails = 0;
      this.trim();
    } catch (error) {
      e.retryAt = this.now() + retryDelay(++e.fails);
      if (e.fails === 1) console.warn(`Zvuk ${id} se nenačetl, hraje náhradní syntéza`, error);
    } finally {
      e.loading = false;
      this.loading--;
    }
  }

  /** hrající smyčku nelze z paměti uvolnit, dokud ji přehrávač nepustí */
  pin(id: SampleId, on: boolean): void {
    const e = this.entries.get(id);
    if (e) e.pins = Math.max(0, e.pins + (on ? 1 : -1));
  }

  get bytes(): number { let n = 0; for (const e of this.entries.values()) n += e.bytes; return n; }
  get loaded(): SampleId[] { return [...this.entries].filter(([, e]) => e.buffer).map(([id]) => id); }

  /** Uvolní dlouho nepoužité zvuky a nad stropem paměti i nejdéle nepoužité. */
  trim(): void {
    const now = this.now();
    const idle = [...this.entries].filter(([, e]) => e.buffer && !e.pins).sort((a, b) => a[1].used - b[1].used);
    let total = this.bytes;
    for (const [id, e] of idle) {
      if (total <= this.limit && now - e.used < RELEASE_AFTER_MS) continue;
      // čerstvě použitý zvuk se v tomtéž okamžiku nezahazuje, jinak by se stahoval dokola
      if (now - e.used < 1000) continue;
      total -= e.bytes;
      this.entries.delete(id);
    }
  }
}
