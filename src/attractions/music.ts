// Jednoduchý syntezátor (WebAudio) pro hudbu atrakcí: melodie, bas a akordy z oscilátorů, žádné nahrávky.
// Melodie jsou volná díla (B. Smetana: Vltava z cyklu Má vlast, 1874; lidové písně).
import { soundOut } from '../audio/mixer';

const NOTE: Record<string, number> = { C: -9, 'C#': -8, D: -7, 'D#': -6, E: -5, F: -4, 'F#': -3, G: -2, 'G#': -1, A: 0, 'A#': 1, B: 2 };
/** frekvence noty "E4", "F#3"… */
export function freq(n: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(n);
  if (!m) return 0;
  return 440 * Math.pow(2, (NOTE[m[1]] + (Number(m[2]) - 4) * 12) / 12);
}

export type Seq = [string, number][];

/** hlavní téma Vltavy (e moll, pak E dur), délky v osminách taktu 6/8 */
const VLTAVA: Seq = [
  ['B3', 1], ['E4', 2], ['F#4', 1], ['G4', 2], ['A4', 1], ['B4', 3], ['B4', 3], ['C5', 3], ['C5', 3], ['B4', 6],
  ['A4', 3], ['A4', 3], ['G4', 6], ['F#4', 3], ['F#4', 3], ['E4', 5],
  ['B3', 1], ['E4', 2], ['F#4', 1], ['G#4', 2], ['A4', 1], ['B4', 3], ['B4', 3], ['C#5', 3], ['C#5', 3], ['B4', 6],
  ['A4', 3], ['A4', 3], ['G#4', 6], ['F#4', 3], ['F#4', 3], ['E4', 6],
];
const BASS: Seq = [['E2', 6], ['E2', 6], ['A2', 6], ['E2', 6], ['A2', 6], ['E2', 3], ['B2', 3], ['E2', 6], ['B1', 3],
  ['E2', 6], ['E2', 6], ['A2', 6], ['E2', 6], ['A2', 6], ['E2', 3], ['B2', 3], ['E2', 9]];

/** veselá kolotočová melodie (lidová „Kalamajka“, volné dílo) */
export const KALAMAJKA: Seq = [
  ['C5', 1], ['C5', 1], ['G4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['C5', 2], ['C5', 1], ['C5', 1], ['G4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['C5', 2],
  ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 2], ['G4', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 2], ['G4', 2],
];

export class Synth {
  private nodes: AudioScheduledSourceNode[] = [];
  readonly out: GainNode;
  constructor(private ac: AudioContext) {
    this.out = ac.createGain();
    this.out.gain.value = 0;
    this.out.connect(soundOut(ac, 'music'));
  }

  /** naplánuje sekvenci od času t0 (s), délka osminy `eighth` s; vrací délku v s */
  play(seq: Seq, t0: number, eighth: number, type: OscillatorType, vol: number): number {
    let t = t0;
    for (const [n, len] of seq) {
      const f = freq(n), d = len * eighth;
      if (f > 0) {
        const o = this.ac.createOscillator(), g = this.ac.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.02);
        g.gain.setValueAtTime(vol * 0.8, t + d * 0.7);
        g.gain.linearRampToValueAtTime(0.0001, t + d * 0.98);
        o.connect(g).connect(this.out);
        o.onended = () => { o.disconnect(); g.disconnect(); };
        o.start(t); o.stop(t + d);
        this.nodes.push(o);
      }
      t += d;
    }
    return t - t0;
  }

  /** Vltava: melodie + bas, opakovaně `times`× */
  vltava(times = 2, eighth = 0.22): number {
    const t0 = this.ac.currentTime + 0.1;
    let t = t0;
    for (let i = 0; i < times; i++) {
      const d = this.play(VLTAVA, t, eighth, 'triangle', 0.22);
      this.play(BASS, t, eighth, 'sine', 0.25);
      t += d;
    }
    return t - t0;
  }

  loop(seq: Seq, times: number, eighth: number, type: OscillatorType, vol: number): number {
    const t0 = this.ac.currentTime + 0.1;
    let t = t0;
    for (let i = 0; i < times; i++) t += this.play(seq, t, eighth, type, vol);
    return t - t0;
  }

  setVolume(v: number): void { this.out.gain.setTargetAtTime(v, this.ac.currentTime, 0.1); }

  stop(): void {
    for (const n of this.nodes) { try { n.stop(); } catch { /* už skončil */ } }
    this.nodes = [];
    this.out.disconnect();
  }
}

/** Původní osmítaktová pentatonická textura pro koncert; vygenerovaná ze sinusových tónů, bez nahrávek či citací skladeb. */
export function syntheticConcert(ac: AudioContext) {
  const phrase = 12, rate = ac.sampleRate, buffer = ac.createBuffer(1, Math.ceil(rate * phrase), rate);
  const data = buffer.getChannelData(0);
  const melody = [220, 261.63, 293.66, 349.23, 392, 349.23, 293.66, 261.63];
  const bass = [110, 146.83, 130.81, 98];
  const notes = [
    ...melody.map((freq, i) => ({ freq, start: i * 1.5, end: i * 1.5 + 1.34, gain: .19 })),
    ...bass.map((freq, i) => ({ freq, start: i * 3, end: i * 3 + 2.65, gain: .12 })),
  ];
  for (let i = 0; i < data.length; i++) {
    const time = i / rate;
    let sample = 0;
    for (const note of notes) {
      if (time < note.start || time >= note.end) continue;
      const local = time - note.start, span = note.end - note.start;
      const envelope = Math.min(1, local / .06, (span - local) / .24);
      const phase = 2 * Math.PI * note.freq * local;
      sample += envelope * note.gain * (Math.sin(phase) + .18 * Math.sin(phase * 2));
    }
    data[i] = sample;
  }
  const source = ac.createBufferSource(), gain = ac.createGain();
  gain.gain.value = 0;
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain).connect(soundOut(ac, 'music'));
  source.start();
  return {
    setVolume(value: number): void { gain.gain.setTargetAtTime(Math.max(0, Math.min(1, value)), ac.currentTime, .14); },
    stop(): void {
      try { source.stop(); } catch { /* already stopped */ }
      source.disconnect(); gain.disconnect();
    },
  };
}

/** krátký šumový výbuch (ohňostroj, vzdálené rány); vrací zrušení i ještě nezahrané rány */
export function boom(ac: AudioContext, vol: number, delay = 0): (() => void) | null {
  if (vol < 0.002) return null;
  const len = Math.floor(ac.sampleRate * 0.6);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
  const g = ac.createGain(); g.gain.value = vol;
  src.connect(lp).connect(g).connect(soundOut(ac, 'city'));
  const release = () => { src.disconnect(); lp.disconnect(); g.disconnect(); };
  src.onended = release;
  src.start(ac.currentTime + delay);
  return () => {
    try { src.stop(); } catch { /* už dohrála */ }
    release();
  };
}
