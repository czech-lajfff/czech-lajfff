// Typy pro sceneBudget.mjs (stropy tests/e2e/budget.mjs, unit testy).
export interface Caps { calls?: number; tris?: number; shadowCalls?: number; shadowTris?: number }
export interface Measured { calls: number; tris: number; shadowCalls: number; shadowTris: number }
export type SceneKind = 'center' | 'flight' | 'high' | 'night' | 'rain' | 'newYear';
export const SCENE_CAPS: Record<SceneKind, Caps>;
export const CAP_OVERRIDES: Record<string, Caps & { note: string }>;
export function capsFor(kind: SceneKind, id: string, overrides?: Record<string, Caps & { note: string }>): Caps;
export interface CheckItem { key: keyof Measured; value: number; cap: number | undefined; ok: boolean }
export function checkScene(m: Measured, caps: Caps): { ok: boolean; items: CheckItem[] };
export function formatCheck(res: { items: CheckItem[] }): string;
