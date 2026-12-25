import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, TubeGeometry, Vector3 } from 'three';
import { paint, assembled } from './props';
import type { Job } from './types';
import type { Weather } from '../../city/Weather';

/** Skutečná srážková historie má přednost před náhradním modelem mokrého povrchu. */
export function flooded(w: Pick<Weather, 'sample' | 'real' | 'wet' | 'snowCover'>): boolean {
  if (w.sample && w.real) {
    const now = w.sample.t;
    return w.real.samples.some(s => s.t <= now && now - s.t <= 3 * 3600 && s.rain >= 5);
  }
  return w.wet >= 0.7 && w.snowCover < 0.15;
}

export const job: Job = {
  id: 'pump', name: 'tech.pump', unavailable: 'tech.dry', available: flooded,
  blocksRoad: false, sidewalk: true,
  // Sklep 12 m² s půl metrem vody = 6 m³; čerpadlo s průtokem kolem 1 000 l/min ho vyčerpá za 6 minut.
  steps: [{ label: 'tech.connect', seconds: 120 }, { label: 'tech.drain', seconds: 360, runs: true }],
  geometry(step) {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) =>
      paint(new BoxGeometry(w, h, d).translate(x, y, z), color);
    const hose = (points: number[][], color: number) => paint(new TubeGeometry(
      new CatmullRomCurve3(points.map(([x,y,z]) => new Vector3(x,y,z))), 12, 0.065, 6, false), color);
    // Sklepní světlík s hladinou a otevřeným víkem, sací vedení a přenosné čerpadlo na rámu.
    const parts = [
      box(0.9, 0.02, 1.13, 0, 0.14, 1.25, 0x517578),
      box(1.05, 0.04, 1.3, 0, 0.03, 1.25, 0x454947),
      box(0.08, 0.78, 1.3, 0.52, 0.45, 1.25, 0x525554),
      box(0.74, 0.12, 0.85, 0, 0.08, 0, 0x383c3c),
      box(0.47, 0.4, 0.38, 0, 0.33, -0.1, 0xb83f2d),
      paint(new CylinderGeometry(0.20, 0.20, 0.44, 8).rotateZ(Math.PI / 2).translate(0,0.31,0.18), 0x777e81),
    ];
    for (const x of [-0.32, 0.32]) {
      parts.push(box(0.05, 0.55, 0.05, x, 0.32, -0.32, 0x454849));
      parts.push(box(0.05, 0.55, 0.05, x, 0.32, 0.32, 0x454849));
      parts.push(box(0.05, 0.05, 0.69, x, 0.57, 0, 0x454849));
    }
    parts.push(hose(step ? [[0.22,0.30,0.18],[0.48,0.08,0.55],[0.22,0.20,0.88],[0.07,0.14,1.3]]
      : [[0.22,0.30,0.18],[0.48,0.09,0.40],[0.73,0.08,0.13],[0.59,0.08,-0.20]], 0x475e4e));
    parts.push(hose([[-0.22,0.31,0.18],[-0.65,0.08,-0.3],[-1.2,0.08,-1.0],[-1.75,0.08,-1.1]], 0xcbb88d));
    const g = assembled(parts);
    if (step === 1) {
      // První díl je pouze hladina. Morph zachová normály i jeden společný draw.
      const dry = g.attributes.position.clone();
      for (let i = 0; i < parts[0].attributes.position.count; i++) dry.setY(i, dry.getY(i) - 0.12);
      g.morphAttributes.position = [dry];
    }
    return g;
  },
};
