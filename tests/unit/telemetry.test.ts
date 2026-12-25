import { describe, it, expect } from 'vitest';
import { percentile, FrameWindow, formatTelemetry, LONG_FRAME_MS } from '../../src/core/Telemetry';

describe('telemetrie', () => {
  it('percentil metodou nejbližšího pořadí', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
    expect(percentile(v, 95)).toBe(95);
    expect(percentile(v, 50)).toBe(50);
    expect(percentile(v, 100)).toBe(100);
    expect(percentile(v, 0)).toBe(1);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 95)).toBe(7);
    // nesetříděný vstup se nemění
    const u = [30, 10, 20];
    expect(percentile(u, 95)).toBe(30);
    expect(u).toEqual([30, 10, 20]);
  });
  it('p95 zachytí občasné záseky', () => {
    const v = [...Array(90).fill(16), ...Array(10).fill(50)];
    expect(percentile(v, 95)).toBe(50);
    expect(percentile(v, 90)).toBe(16);
  });
  it('klouzavé okno drží ~5 s a počítá FPS, průměr, p95 a max', () => {
    const w = new FrameWindow(5000);
    for (let i = 0; i < 600; i++) w.push(10, 4); // 6 s po 10 ms
    let s = w.stats();
    expect(s.frames).toBe(500);
    expect(s.fps).toBeCloseTo(100, 6);
    expect(s.avgMs).toBeCloseTo(10, 6);
    expect(s.p95Ms).toBe(10);
    expect(s.cpuP95Ms).toBe(4);
    expect(s.over20).toBe(0);
    for (let i = 0; i < 25; i++) w.push(40, 30);
    s = w.stats();
    expect(s.maxMs).toBe(40);
    expect(s.p95Ms).toBe(40);
    expect(s.p99Ms).toBe(40);
    expect(s.cpuP99Ms).toBe(30);
    expect(s.over20).toBe(25);
    expect(s.over33).toBe(25);
    w.reset();
    expect(w.stats().frames).toBe(0);
  });
  it('jediný dlouhý snímek se v okně udrží', () => {
    const w = new FrameWindow(1000);
    w.push(3000, 1);
    expect(w.stats().frames).toBe(1);
    expect(w.stats().fps).toBeCloseTo(1 / 3, 6);
  });
  it('hranice dlouhého snímku over33 je sdílená konstanta 33,4 ms', () => {
    expect(LONG_FRAME_MS).toBe(33.4);
    const w = new FrameWindow(1000);
    w.push(LONG_FRAME_MS, 1);
    expect(w.stats().over33).toBe(0);
    w.push(33.41, 1);
    expect(w.stats().over33).toBe(1);
  });
  it('interval callbacku se počítá zvlášť od doby snímku (rAF)', () => {
    const w = new FrameWindow(5000);
    // rAF razítka přesně po 16,7 ms, starty callbacku kolísají ±1,5 ms
    for (let i = 0; i < 300; i++) w.push(16.7, 6, i % 10 === 0 ? 18.2 : 16.5);
    const s = w.stats();
    expect(s.p95Ms).toBeCloseTo(16.7, 6);
    expect(s.callbackP95Ms).toBeCloseTo(18.2, 6);
    expect(s.over20).toBe(0);
  });
  it('formát panelu F3', () => {
    const t = formatTelemetry({ fps: 60, avgMs: 16.6, p95Ms: 18.2, p99Ms: 25, maxMs: 30, cpuP95Ms: 5, cpuP99Ms: 8, callbackP95Ms: 18, over20: 2, over33: 0, frames: 300, calls: 120, triangles: 350000, geometries: 400, textures: 20, pos: [1, 2, 3], mode: 'foot' });
    expect(t).toContain('p95 18.2 ms');
    expect(t).toContain('draw 120');
    expect(t).toContain('tris 350k');
    expect(t).toContain('geometrie 400');
  });
});
