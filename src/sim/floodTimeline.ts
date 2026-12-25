export interface HydrographPoint {
  readonly x: number;
  readonly y: number;
}

export interface HydrographGeometry {
  readonly points: readonly HydrographPoint[];
  readonly selected: HydrographPoint;
  readonly line: string;
  readonly area: string;
}

export interface PeakRange {
  readonly value: number;
  readonly first: number;
  readonly last: number;
}

/** Index of a selected hourly record, rounded to the closest sample and kept in range. */
export function timelineIndex(value: number, length: number): number {
  if (length <= 0 || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(length - 1, Math.round(value)));
}

/** First and last record at the maximum; a plateau stays a plateau, not a made-up instant. */
export function peakRange(values: readonly number[]): PeakRange | null {
  if (values.length === 0 || values.some((value) => !Number.isFinite(value))) return null;
  const value = Math.max(...values);
  return { value, first: values.indexOf(value), last: values.lastIndexOf(value) };
}

/** SVG coordinates for a fixed-scale hydrograph. The caller supplies the shared scale. */
export function hydrographGeometry(
  values: readonly number[], selectedIndex: number, maxValue: number, width: number, height: number,
): HydrographGeometry {
  if (!Number.isFinite(maxValue) || maxValue <= 0 || width < 0 || height < 0) {
    throw new RangeError('Neplatný rozsah grafu průtoku');
  }
  if (values.some((value) => !Number.isFinite(value))) throw new RangeError('Graf průtoku obsahuje nečíselný údaj');
  const points = values.map((value, index) => ({
    x: values.length < 2 ? width / 2 : (index / (values.length - 1)) * width,
    y: height * (1 - Math.max(0, Math.min(maxValue, value)) / maxValue),
  }));
  const selected = points[timelineIndex(selectedIndex, points.length)] ?? { x: 0, y: height };
  const line = points.map(({ x, y }) => `${round(x)},${round(y)}`).join(' ');
  const area = points.length
    ? `0,${height} ${line} ${round(width)},${height}`
    : '';
  return { points, selected, line, area };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
