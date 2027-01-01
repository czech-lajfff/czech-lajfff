// Vítr v uších ptáka: filtrovaný šum, sílí se vzdušnou rychlostí (#1806).
import { soundOut } from '../audio/mixer';

export class BirdWind {
  private nodes: { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;

  update(ctx: AudioContext | null, speed: number): void {
    if (!ctx) return;
    if (!this.nodes) {
      if (speed <= 0) return;
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = buffer; source.loop = true;
      filter.type = 'lowpass'; gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(soundOut(ctx, 'city'));
      source.start();
      this.nodes = { source, filter, gain };
    }
    const k = Math.min(1, speed / 60);
    this.nodes.gain.gain.setTargetAtTime(speed > 0 ? 0.02 + 0.3 * k * k : 0, ctx.currentTime, 0.1);
    this.nodes.filter.frequency.setTargetAtTime(300 + 2500 * k, ctx.currentTime, 0.1);
  }
}
