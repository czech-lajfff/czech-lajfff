// Nahrávky zvířat, počasí na površích, hovoru, dronu a sportu. Výroba: tools/audio/build-nature.py, licence: LICENSE-DATA.md.
import type { Sample } from './sampleList';

export type NatureSampleId = 'birdsSpring' | 'birdsCommon' | 'birdCalls' | 'animals' | 'sports' | 'crickets' | 'leaves' | 'windBare' | 'rainMetal' | 'rainWood' | 'bee' | 'drone' | 'chat';

export const NATURE_SAMPLES: Record<NatureSampleId, Sample> = {
  birdsSpring: {
    file: 'birds-spring.mp3',
    marks: {
      blackbird: [[0.1, 1.9], [2.12, 2.3], [4.54, 1.9], [6.56, 2], [8.68, 1.7]],
      chaffinch: [[10.5, 2.45], [13.07, 2], [15.19, 2.5], [17.81, 2.6]],
      redstart: [[20.53, 1.55], [22.2, 1.6], [23.92, 1.6], [25.64, 1.5]],
      nightingale: [[27.26, 3], [30.38, 3.1], [33.6, 4], [37.72, 2], [39.84, 2.8], [42.76, 1.8]],
    },
  },
  birdsCommon: {
    file: 'birds-common.mp3',
    marks: {
      greatTit: [[0.1, 3.1], [3.32, 1.8], [5.24, 1.9], [7.26, 3.5]],
      sparrow: [[10.88, 1.7], [12.7, 1.4], [14.22, 1.8], [16.14, 1.4], [17.66, 1.4]],
      robin: [[19.18, 1.9], [21.2, 1.6], [22.92, 2], [25.04, 2.1], [27.26, 1.7]],
    },
  },
  birdCalls: {
    file: 'bird-calls.mp3',
    marks: {
      jackdaw: [[0.1, 1.05], [1.27, 1.2], [2.59, 1.2], [3.91, 0.8], [4.83, 0.9]],
      gull: [[5.85, 2], [7.97, 2], [10.09, 0.65]],
      owl: [[10.86, 1.6], [12.58, 1.9], [14.6, 1.6], [16.32, 1.9]],
    },
  },
  animals: {
    file: 'animals.mp3',
    marks: {
      dogSmall: [[0.1, 0.45], [0.67, 0.45], [1.24, 1.25], [2.61, 1.95], [4.68, 0.5]],
      dogMedium: [[5.3, 0.45], [5.87, 1.15], [7.14, 1.05], [8.31, 1.2]],
      dogLarge: [[9.63, 0.58], [10.33, 0.57], [11.02, 0.57], [11.71, 0.65]],
      cat: [[12.48, 1], [13.6, 0.65], [14.37, 0.5]],
      kids: [[14.99, 1.1], [16.21, 1.5], [17.83, 0.9], [18.85, 0.7]],
    },
  },
  sports: {
    file: 'sports.mp3',
    marks: {
      kick: [[0.1, 0.3]],
      bounce: [[0.52, 0.19], [0.83, 0.19], [1.14, 0.19], [1.45, 0.19], [1.76, 0.19], [2.07, 0.19], [2.38, 0.19], [2.69, 0.19]],
      post: [[3, 1.2], [4.32, 1.2]],
      metal: [[5.64, 0.5], [6.26, 0.5], [6.88, 0.5], [7.5, 0.5]],
      plank: [[8.12, 0.4], [8.64, 0.4], [9.16, 0.4], [9.68, 0.4], [10.2, 0.4]],
      net: [[10.72, 0.4], [11.24, 0.4], [11.76, 0.4]],
      whistleShort: [[12.28, 0.88], [13.28, 0.5]],
      whistleLong: [[13.9, 2.45]],
    },
  },
  crickets: { file: 'crickets.mp3', loop: [0.075, 14.075] },
  leaves: { file: 'leaves.mp3', loop: [0.075, 16.075] },
  windBare: { file: 'wind-bare.mp3', loop: [0.075, 16.075] },
  rainMetal: { file: 'rain-metal.mp3', loop: [0.075, 16.075] },
  rainWood: { file: 'rain-wood.mp3', loop: [0.075, 16.075] },
  bee: { file: 'bee.mp3', loop: [0.075, 10.075] },
  drone: { file: 'drone.mp3', loop: [0.075, 6.075] },
  chat: { file: 'chat.mp3', loop: [0.075, 18.075] },
};
