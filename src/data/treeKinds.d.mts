// Typy pro treeKinds.mjs (sdílí ho pipeline i hra).
export type TreeKind = 'lipa' | 'jirovec' | 'platan' | 'javor' | 'dub' | 'topol' | 'briza' | 'vrba' | 'ovocny' | 'tresen' | 'akat' | 'jinan'
  | 'smrk' | 'borovice' | 'tis' | 'modrin' | 'ker' | 'plot' | 'plot_zeleny';
export const TREE_KINDS: TreeKind[];
export const KIND: Record<TreeKind, number>;
export const BROAD: number;
export const NEEDLE: number;
export const UNKNOWN: number;
export function treeKind(tags: Record<string, string | undefined>): number;
