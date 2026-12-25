// Siluety stromů a keřů (#208): rozměry dospělého stromu druhu v metrech, shader z nich skládá korunu (world/trees.ts).
import { type TreeKind } from './treeKinds';

export interface TreeShape {
  /** výška celého stromu */
  height: number;
  /** spodek koruny */
  base: number;
  /** poloměr koruny v nejširším místě */
  radius: number;
  /** poloměr kmene u paty */
  trunk: number;
  /** polovina strany chomáče listí */
  clump: number;
  /** 0 koule, 1 kužel (smrk), záporné = nejširší nahoře */
  cone: number;
  /** převislé větve 0–1 (vrba, bříza) */
  droop: number;
  /** jehličnan; kuželovité (cone > 0,6) mají patra větví místo chomáčů */
  needles?: boolean;
  bark: string;
}
const S = (height: number, base: number, radius: number, trunk: number, clump: number, cone: number, droop: number, bark: string, needles?: boolean): TreeShape => ({ height, base, radius, trunk, clump, cone, droop, bark, needles });

export const TREE_SHAPE: Record<TreeKind, TreeShape> = {
  lipa: S(14, 2.8, 4.3, 0.3, 2.35, 0.25, 0.1, '#5d5348'),
  jirovec: S(15, 2.9, 5.2, 0.38, 2.7, 0.1, 0.15, '#5a4d42'),
  platan: S(18, 4, 6.4, 0.45, 3, -0.1, 0.05, '#9a927c'),
  javor: S(13.5, 2.8, 4.5, 0.28, 2.35, 0, 0, '#5c5349'),
  dub: S(15, 3, 5.4, 0.4, 2.6, -0.1, 0, '#54493f'),
  topol: S(22, 2, 2.1, 0.36, 1.9, 0.15, 0, '#5f584d'),
  briza: S(13, 3, 2.9, 0.18, 1.8, 0.3, 0.45, '#d4d0c6'),
  vrba: S(11, 2.2, 4.6, 0.36, 2.3, -0.15, 0.95, '#5e5446'),
  ovocny: S(4.6, 1.3, 2.1, 0.13, 1.25, -0.1, 0.15, '#4f453d'),
  tresen: S(6, 1.6, 2.5, 0.16, 1.45, 0, 0.05, '#574238'),
  akat: S(14, 4, 4, 0.28, 2.2, -0.15, 0.05, '#575047'),
  jinan: S(14, 2.6, 3.8, 0.28, 2, 0.3, 0, '#665c50'),
  smrk: S(17, 1.2, 3.3, 0.22, 1.9, 1, 0.45, '#5b4838', true),
  borovice: S(14, 5.5, 3.7, 0.26, 2, -0.2, 0, '#8a5d42', true),
  tis: S(6, 0.4, 2.2, 0.2, 1.5, 0.45, 0, '#5a4034', true),
  modrin: S(17, 2.4, 3, 0.24, 1.8, 0.85, 0.35, '#695444', true),
  ker: S(2, 0.1, 1.15, 0.04, 0.75, 0, 0.1, '#5b5044'),
  plot: S(1, 0, 1, 0.02, 0.4, 0, 0, '#5b5044'),
  plot_zeleny: S(1, 0, 1, 0.02, 0.4, 0, 0, '#5b5044'),
  // stříhaná koule na holém kmeni (javor mléč Globosum) do úzkých ulic
  kulovity: S(5.3, 3, 1.35, 0.07, 0.72, 0, 0, '#5c5349'),
};
