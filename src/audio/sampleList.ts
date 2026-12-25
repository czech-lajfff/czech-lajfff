// Seznam nahrávek v public/data/audio (původ a licence: public/data/LICENSE-DATA.md, výroba: tools/audio/build-audio.py).

import { NATURE_SAMPLES, type NatureSampleId } from './natureSamples';

export type SampleId = NatureSampleId | 'cityDay' | 'cityNight' | 'crowd' | 'market' | 'quay' | 'rainLight' | 'rainHeavy' | 'gutter' | 'marketHits';
/** krátký zvuk uvnitř souboru: [začátek, délka] v sekundách */
export type Mark = readonly [start: number, length: number];
export interface Sample {
  file: string;
  /** smyčka [začátek, konec] v sekundách; okraje souboru opakují její druhý konec, takže nevadí zpoždění kodeku MP3 */
  loop?: readonly [number, number];
  marks?: Record<string, readonly Mark[]>;
}

const EDGE = 0.075;
const loop = (file: string, seconds: number): Sample => ({ file, loop: [EDGE, EDGE + seconds] });

export const SAMPLES: Record<SampleId, Sample> = {
  ...NATURE_SAMPLES,
  cityDay: loop('city-day.mp3', 24),
  cityNight: loop('city-night.mp3', 20),
  crowd: loop('crowd.mp3', 22),
  market: loop('market.mp3', 22),
  quay: loop('quay.mp3', 18),
  rainLight: loop('rain-light.mp3', 18),
  rainHeavy: loop('rain-heavy.mp3', 20),
  gutter: loop('gutter.mp3', 14),
  marketHits: {
    file: 'market-hits.mp3',
    marks: {
      glass: [[0.1, 0.9], [1.12, 0.9], [2.14, 0.9], [3.16, 0.9]],
      plate: [[4.18, 0.55], [4.85, 0.55], [5.52, 0.55]],
      tongs: [[6.19, 0.35], [6.66, 0.35], [7.13, 0.35]],
    },
  },
};
