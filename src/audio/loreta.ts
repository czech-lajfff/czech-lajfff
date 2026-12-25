import type { AudioFx } from './AudioFx';
import { soundOut } from './mixer';

// Loreta: Barokní zvonohra, ověřeno 10. 12. 2026 (odkaz v docs/ATTRACTIONS.md).
export const loretaPlays = (hour: number): boolean => hour >= 10 && hour <= 17;
export const loretaGain = (distance: number): number => Math.max(0, 1 - distance / 180) ** 2;

// Jednohlasý historický nápěv Maria, Maria (Kancionál 805), bez opakování:
// MIDI tóny, jedna čtvrťová na úder, na konci fráze půlová a půlová s tečkou.
const melody = [65,67,69, 69,70,72, 72,74,72, 70,69,70, 70,72,70, 69,67,69,
  67,65,67, 69,70,72, 69,67,65];

export class LoretaBells {
  private bus: GainNode | null = null;
  get playing(): boolean { return this.bus !== null; }

  strike(audio: AudioFx, gain: number): void {
    const ctx = audio.context;
    if (!ctx || !gain || audio.muted || !audio.volumes.effects || this.bus) return;
    const bus = this.bus = ctx.createGain();
    bus.gain.value = gain * audio.volumes.effects;
    bus.connect(soundOut(ctx, 'city'));
    let at = ctx.currentTime;
    melody.forEach((note, i) => {
      // Vlastní syntéza: základ zvonu a rychleji doznívající neharmonický úhoz.
      for (const [ratio, level, tail] of [[1, 0.13, 1.5], [2.41, 0.045, 0.55]]) {
        const osc = ctx.createOscillator(), env = ctx.createGain();
        osc.frequency.value = 440 * 2 ** ((note - 69) / 12) * ratio;
        env.gain.setValueAtTime(0, at);
        env.gain.linearRampToValueAtTime(level, at + 0.009);
        env.gain.exponentialRampToValueAtTime(0.0001, at + tail);
        osc.connect(env).connect(bus);
        osc.start(at); osc.stop(at + tail);
        osc.onended = () => {
          osc.disconnect(); env.disconnect();
          if (i === melody.length - 1 && ratio === 1) { bus.disconnect(); this.bus = null; }
        };
      }
      at += (i === melody.length - 2 ? 2 : 1) * 0.48;
    });
  }

  update(audio: AudioFx, gain: number): void {
    if (this.bus) this.bus.gain.setTargetAtTime(audio.muted ? 0 : gain * audio.volumes.effects, this.bus.context.currentTime, 0.035);
  }
}
