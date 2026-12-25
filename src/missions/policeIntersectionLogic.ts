/** Duty rating derives from flow, waiting and conflicts, not from the number of fines issued. */
export interface IntersectionFlowMetrics {
  passages: number;
  waitingSeconds: number;
  elapsedSeconds: number;
  conflicts: number;
}

export interface IntersectionFlowRating {
  score: number;
  stars: 1 | 2 | 3 | 4 | 5;
  averageWait: number;
}

/**
 * Junction flow: safe throughput raises the score, waiting is weighted by completed movements, and every conflict
 * causes a substantial penalty. With no completed movement the service cannot be rated as smooth.
 */
export function rateIntersectionFlow(metrics: IntersectionFlowMetrics): IntersectionFlowRating {
  const passages = Math.max(0, metrics.passages);
  const elapsed = Math.max(1, metrics.elapsedSeconds);
  const wait = Math.max(0, metrics.waitingSeconds);
  const conflicts = Math.max(0, metrics.conflicts);
  const averageWait = passages > 0 ? wait / passages : wait;
  const flowRate = passages / elapsed;
  const flow = Math.min(100, flowRate * 500);
  const delayPenalty = Math.min(55, averageWait * 4);
  const conflictPenalty = Math.min(100, conflicts * 40);
  const score = Math.max(0, Math.min(100, Math.round(flow * 0.65 + (100 - delayPenalty) * 0.35 - conflictPenalty)));
  const stars = (score >= 90 ? 5 : score >= 75 ? 4 : score >= 55 ? 3 : score >= 35 ? 2 : 1) as IntersectionFlowRating['stars'];
  return { score, stars, averageWait };
}
