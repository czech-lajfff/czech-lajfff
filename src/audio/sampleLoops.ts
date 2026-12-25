// Přehrávač smyček: nahrávku si vyžádá, až když má být slyšet, a po ztišení ji pustí z paměti.
import type { SampleBank } from './sampleBank';
import { SAMPLES, type SampleId } from './sampleList';

const START = 0.015;
const SILENT = 0.004;
/** sekundy ticha, po kterých se zdroj zastaví (krátké vybočení z ulice ho nevypíná) */
const HOLD = 6;

interface Voice { source: AudioBufferSourceNode; gain: GainNode; level: number; quietSince: number }

export class SampleLoops {
  private voices = new Map<SampleId, Voice>();
  constructor(private bank: SampleBank) {}

  /** počet právě hrajících smyček */
  get playing(): number { return this.voices.size; }

  /** Nastaví hlasitost smyčky. Vrací true, když nahrávka hraje a syntéza ji nemusí zastupovat. */
  set(ctx: BaseAudioContext, out: AudioNode, id: SampleId, level: number, seconds = 1.2): boolean {
    let v = this.voices.get(id);
    const now = ctx.currentTime;
    if (!v) {
      if (level < START) return false;
      const buffer = this.bank.get(id);
      if (!buffer) return false;
      const source = ctx.createBufferSource(), gain = ctx.createGain(), [start, end] = SAMPLES[id].loop ?? [0, buffer.duration];
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = start;
      source.loopEnd = end;
      gain.gain.value = 0;
      source.connect(gain).connect(out);
      source.start(now, start + Math.random() * (end - start));
      this.bank.pin(id, true);
      this.voices.set(id, v = { source, gain, level: 0, quietSince: Infinity });
    }
    if (Math.abs(level - v.level) > 0.002 || (level === 0 && v.level !== 0)) {
      v.level = level;
      v.gain.gain.setTargetAtTime(level, now, seconds);
    }
    if (level >= SILENT) v.quietSince = Infinity;
    else if (v.quietSince === Infinity) v.quietSince = now;
    else if (now - v.quietSince > HOLD) this.stop(id, v);
    return true;
  }

  private stop(id: SampleId, v: Voice): void {
    v.source.stop();
    v.source.disconnect();
    v.gain.disconnect();
    this.voices.delete(id);
    this.bank.pin(id, false);
  }
}
