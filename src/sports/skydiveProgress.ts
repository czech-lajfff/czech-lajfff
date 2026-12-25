/** Ukládají se jen dokončené pokusy, nikdy poloha a rychlost ve vzduchu. */
export interface SkydiveProgress { tandemDone: boolean; best: number | null }

export function readSkydive(raw?: unknown): SkydiveProgress {
  const r = raw as Partial<SkydiveProgress> | null | undefined;
  const tandemDone = r?.tandemDone === true;
  const b = r?.best;
  return { tandemDone, best: tandemDone && typeof b === 'number' && Number.isFinite(b) && b >= 0 && b <= 10_000 ? b : null };
}

export function recordLanding(p: SkydiveProgress, tandem: boolean, error: number): SkydiveProgress {
  if (tandem) return { ...p, tandemDone: true };
  return readSkydive({ ...p, best: Math.min(error, p.best ?? Infinity) });
}
