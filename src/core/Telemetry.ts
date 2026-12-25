// Telemetrie snímků: klouzavé okno ~5 s, FPS, průměr, p95/p99 doby snímku, CPU a dlouhé snímky.
// Doba snímku = rozdíl razítek requestAnimationFrame (tempo snímků podle vsync); zvlášť interval startů
// callbacku (performance.now), který kolísá s ostatní prací hlavního vlákna i bez vynechaného snímku.
// Čistá logika (bez three a DOM), testy v tests/unit/telemetry.test.ts.

/** Hranice dlouhého snímku nad 33,4 ms (dva vynechané snímky při 60 Hz); sdílí ji i nabídka kvality. */
export const LONG_FRAME_MS = 33.4;

/** Percentil (0–100) metodou nejbližšího pořadí; prázdné pole → 0. */
export function percentile(values: ArrayLike<number>, p: number): number {
  const n = values.length;
  if (!n) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * n);
  return sorted[Math.min(n - 1, Math.max(0, rank - 1))];
}

export interface FrameStats {
  /** snímků za sekundu v okně */
  fps: number;
  /** průměrná doba snímku (interval mezi snímky) v ms */
  avgMs: number;
  /** p95 doby snímku v ms */
  p95Ms: number;
  /** nejhorší snímek v okně */
  maxMs: number;
  /** p99 doby snímku v ms */
  p99Ms: number;
  /** p95 času CPU stráveného ve smyčce (update + render submit) */
  cpuP95Ms: number;
  /** p99 času CPU */
  cpuP99Ms: number;
  /** p95 intervalu mezi starty callbacku (performance.now), informativně */
  callbackP95Ms: number;
  /** snímky delší než 20 ms (vynechaný vsync při 60 Hz) a než 33,4 ms (2 a více vynechané) */
  over20: number;
  over33: number;
  /** počet snímků v okně */
  frames: number;
}

export interface RenderStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface TelemetrySnapshot extends FrameStats, RenderStats {
  pos: [number, number, number];
  mode: string;
}

/** Klouzavé okno snímků podle času (výchozí 5 s). */
export class FrameWindow {
  private dts: number[] = [];
  private cpu: number[] = [];
  private cb: number[] = [];
  private total = 0;

  constructor(readonly windowMs = 5000) {}

  /** dtMs = interval od minulého snímku, cpuMs = čas zpracování snímku, callbackMs = interval startů callbacku */
  push(dtMs: number, cpuMs: number, callbackMs = dtMs): void {
    this.dts.push(dtMs);
    this.cpu.push(cpuMs);
    this.cb.push(callbackMs);
    this.total += dtMs;
    while (this.dts.length > 1 && this.total - this.dts[0] >= this.windowMs) {
      this.total -= this.dts.shift()!;
      this.cpu.shift();
      this.cb.shift();
    }
  }

  reset(): void { this.dts = []; this.cpu = []; this.cb = []; this.total = 0; }

  stats(): FrameStats {
    const n = this.dts.length;
    if (!n) return { fps: 0, avgMs: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, cpuP95Ms: 0, cpuP99Ms: 0, callbackP95Ms: 0, over20: 0, over33: 0, frames: 0 };
    let over20 = 0, over33 = 0, max = 0;
    for (const d of this.dts) { if (d > 20) over20++; if (d > LONG_FRAME_MS) over33++; if (d > max) max = d; }
    const avg = this.total / n;
    return {
      fps: avg > 0 ? 1000 / avg : 0,
      avgMs: avg,
      p95Ms: percentile(this.dts, 95),
      p99Ms: percentile(this.dts, 99),
      maxMs: max,
      cpuP95Ms: percentile(this.cpu, 95),
      cpuP99Ms: percentile(this.cpu, 99),
      callbackP95Ms: percentile(this.cb, 95),
      over20, over33,
      frames: n,
    };
  }
}

/** Formátování pro ladicí panel F3. */
export function formatTelemetry(s: TelemetrySnapshot, extra = ''): string {
  const k = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : (n / 1000).toFixed(0) + 'k');
  return [
    `FPS ${s.fps.toFixed(0)}  snímek ⌀ ${s.avgMs.toFixed(1)} ms  p95 ${s.p95Ms.toFixed(1)} ms  p99 ${s.p99Ms.toFixed(1)} ms  max ${s.maxMs.toFixed(0)} ms`,
    `CPU p95 ${s.cpuP95Ms.toFixed(1)} ms  p99 ${s.cpuP99Ms.toFixed(1)} ms  > 20 ms: ${s.over20}  (okno ${s.frames} snímků)`,
    `draw ${s.calls}  tris ${k(s.triangles)}`,
    `geometrie ${s.geometries}  textury ${s.textures}`,
    `pos ${s.pos[0].toFixed(0)}, ${s.pos[1].toFixed(1)}, ${s.pos[2].toFixed(0)}  ${s.mode}`,
    extra,
  ].filter(Boolean).join('\n');
}
