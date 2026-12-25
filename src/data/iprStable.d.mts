import type { IprFace } from './ipr3dCodec.mjs';
export function stablePanel(points: IprFace['points']): boolean;
export function mixedPanel(points: IprFace['points']): boolean;
export function stableRoof(id: number, faces: IprFace[], outline?: () => number): boolean;
export function sharedPanels(id: number): boolean;

export function completeDetails(id: number): boolean;
export function shellEnd(id: number): number | undefined;
