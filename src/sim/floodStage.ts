export interface FlowPoint { utc: string; flow: number }
export interface RiverPoolStage { id: string; level: number }

const BASE_FLOW = 120;
const PEAK_FLOW = 5160;
const STAGE_EXPONENT = 0.65;

/** Local peak stages, metres Bpv. Only Kampa and Karlín are tied to the documented DHI profile; others are estimates. */
export const FLOOD_PEAK_STAGES_ASL = {
  modrany: { asl: 192.5, estimate: true },
  sitkov: { asl: 192.0, estimate: true },
  staromestsky: { asl: 191.4, estimate: true },
  stvanice: { asl: 189.0, estimate: true },
  troja: { asl: 186.8, estimate: true },
} as const;

/** Linear interpolation between consecutive hourly ČHMÚ discharge observations (UTC). */
export function interpolateFlow(points: readonly FlowPoint[], instantMs: number): number | null {
  if (!points.length || instantMs < Date.parse(points[0].utc) || instantMs > Date.parse(points[points.length - 1].utc)) return null;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (Date.parse(points[mid].utc) < instantMs) lo = mid + 1;
    else hi = mid;
  }
  if (Date.parse(points[lo].utc) === instantMs || lo === 0) return points[lo].flow;
  const a = points[lo - 1], b = points[lo];
  const ta = Date.parse(a.utc), tb = Date.parse(b.utc);
  if (tb - ta > 3_600_000) return null;
  const f = (instantMs - ta) / (tb - ta);
  return a.flow + (b.flow - a.flow) * f;
}

/**
 * Convert Chuchle QH discharge to local pool stages. The flow series is measured; this rating curve is
 * explicitly an estimate, anchored at the reported 5,160 m³/s peak and local 2002 stage references.
 */
export function floodPoolLevels(flow: number, pools: readonly RiverPoolStage[], datumAsl: number): Float32Array {
  const result = new Float32Array(256);
  const ratio = Math.max(0, Math.min(1, (flow - BASE_FLOW) / (PEAK_FLOW - BASE_FLOW)));
  const progress = Math.pow(ratio, STAGE_EXPONENT);
  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i];
    const peak = FLOOD_PEAK_STAGES_ASL[pool.id as keyof typeof FLOOD_PEAK_STAGES_ASL];
    const peakY = peak ? peak.asl - datumAsl : pool.level + 6;
    result[i + 1] = pool.level + (peakY - pool.level) * progress;
  }
  return result;
}
