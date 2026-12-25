/** A menu bell plays only when live Prague time crosses an hour without a long hidden-tab pause. */
export function shouldPlayHourlyBell(previousAbsSeconds: number | null, currentAbsSeconds: number, maxGapSeconds = 120): boolean {
  if (previousAbsSeconds === null || !Number.isFinite(previousAbsSeconds) || !Number.isFinite(currentAbsSeconds)
    || !Number.isFinite(maxGapSeconds) || maxGapSeconds <= 0) return false;
  const elapsed = currentAbsSeconds - previousAbsSeconds;
  // GameTime.abs is continuous UTC seconds; Prague's UTC offset is always a whole number of hours,
  // so these boundaries are the local top of the hour in both CET and CEST.
  return elapsed > 0 && elapsed <= maxGapSeconds
    && Math.floor(previousAbsSeconds / 3600) < Math.floor(currentAbsSeconds / 3600);
}
