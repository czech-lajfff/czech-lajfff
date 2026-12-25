// Zvuky vázané na místo ve světě: která nahrávka, jak hlasitě a jak daleko. Čistá data a výpočty bez WebAudio.
import type { TKey } from '../i18n';
import type { SoundGroup } from './mixer';
import type { SampleId } from './sampleList';
import { distanceAttenuation } from './soundLogic';

export interface WorldSound {
  sample: SampleId;
  /** skupina úseků v souboru; bez ní je zvuk smyčka */
  mark?: string;
  group: SoundGroup;
  /** hlasitost u zdroje */
  gain: number;
  /** vzdálenost v metrech, kde zvuk klesne na polovinu, a kde zmizí */
  near: number;
  far: number;
  /** nejmenší odstup dvou spuštění v sekundách */
  every?: number;
  /** při plném počtu hlasů má přednost vyšší číslo */
  rank?: number;
  /** zdroj nad střechami, zdi ho nezakryjí */
  high?: boolean;
  caption?: { kind: 'animal' | 'whistle'; key: TKey };
}

const bird = (sample: SampleId, mark: string, gain: number, near = 14, far = 90): WorldSound => ({ sample, mark, group: 'city', gain, near, far, high: true });
const dog = (mark: string, gain: number): WorldSound => ({ sample: 'animals', mark, group: 'people', gain, near: 9, far: 110, every: 0.25, rank: 1, caption: { kind: 'animal', key: 'caption.dog' } });
const sport = (mark: string, gain: number, far = 70, rank = 2): WorldSound => ({ sample: 'sports', mark, group: 'people', gain, near: 7, far, every: 0.06, rank });

export const WORLD_SOUNDS = {
  blackbird: bird('birdsSpring', 'blackbird', 0.28),
  chaffinch: bird('birdsSpring', 'chaffinch', 0.2),
  redstart: bird('birdsSpring', 'redstart', 0.16),
  nightingale: bird('birdsSpring', 'nightingale', 0.3, 22, 140),
  greatTit: bird('birdsCommon', 'greatTit', 0.2),
  sparrow: bird('birdsCommon', 'sparrow', 0.12, 9, 50),
  robin: bird('birdsCommon', 'robin', 0.19),
  jackdaw: bird('birdCalls', 'jackdaw', 0.2, 20, 120),
  gull: bird('birdCalls', 'gull', 0.2, 20, 150),
  owl: bird('birdCalls', 'owl', 0.2, 30, 200),

  dogSmall: dog('dogSmall', 0.3),
  dogMedium: dog('dogMedium', 0.38),
  dogLarge: dog('dogLarge', 0.45),
  cat: { sample: 'animals', mark: 'cat', group: 'people', gain: 0.16, near: 5, far: 35, every: 4, caption: { kind: 'animal', key: 'caption.cat' } },
  kids: { sample: 'animals', mark: 'kids', group: 'people', gain: 0.16, near: 12, far: 90, every: 0.4 },

  kick: sport('kick', 0.5),
  bounce: sport('bounce', 0.35, 50),
  post: sport('post', 0.5, 120),
  net: sport('net', 0.16, 25, 1),
  metal: sport('metal', 0.2, 35, 1),
  plank: sport('plank', 0.35, 40, 1),
  whistleShort: { ...sport('whistleShort', 0.3, 200, 3), near: 16, caption: { kind: 'whistle', key: 'caption.whistle' } },
  whistleLong: { ...sport('whistleLong', 0.3, 200, 3), near: 16, caption: { kind: 'whistle', key: 'caption.whistle' } },

  drone: { sample: 'drone', group: 'vehicles', gain: 0.75, near: 7, far: 160, rank: 3 },
  chatGroup: { sample: 'chat', group: 'people', gain: 0.3, near: 3, far: 16 },
  bee: { sample: 'bee', group: 'city', gain: 0.12, near: 1.5, far: 6 },
} as const satisfies Record<string, WorldSound>;

export type WorldSoundName = keyof typeof WORLD_SOUNDS;
export type LoopName = 'drone' | 'chatGroup' | 'bee';
export type ShotName = Exclude<WorldSoundName, LoopName>;

/** Vzduch pohlcuje výšky: mez dolní propusti podle vzdálenosti v metrech. */
export const airCutoff = (distance: number): number => 15_000 / (1 + (Math.max(0, distance) / 90) ** 1.5);

export const worldGain = (s: WorldSound, distance: number): number => s.gain * distanceAttenuation(distance, s.near, s.far);
