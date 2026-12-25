import type { RoadGraph } from '../roads/RoadGraph';
import { toLocal } from '../geo/proj';
import { labelSpot, placeLabel, quietSpot, type LabelBox, type MapRect } from './mapGrid';
import { QUARTERS, RIVER_LABELS, type MapColors } from './mapStyle';

interface Street { name: string; p: number[]; rank: number; len: number; minX: number; minZ: number; maxX: number; maxZ: number }
const MAIN = /^(motorway|trunk|primary|secondary)/, LOCAL = /^(service|footway|path|steps|cycleway|track|crossing)/;
const FONT = 'Signika, system-ui, sans-serif';
const quarters = QUARTERS.map(([name, lat, lon]) => ({ name, at: toLocal(lat, lon) }));
const river = RIVER_LABELS.map(([lat, lon]) => toLocal(lat, lon));

/** Názvy ulic, čtvrtí a řeky na velké mapě. Ulice se sloučí po cestách OSM jednou, při prvním otevření mapy. */
export class MapLabels {
  private streets: Street[] | null = null;
  private widths = new Map<string, number>();

  private collect(graph: RoadGraph): Street[] {
    const { edges } = graph.d, byWay = new Map<number, number[]>();
    for (let e = 0; e < edges.a.length; e++) {
      if (graph.nameOf(e) === undefined) continue;
      const way = edges.way[e], list = byWay.get(way);
      if (list) list.push(e); else byWay.set(way, [e]);
    }
    const out: Street[] = [];
    for (const list of byWay.values()) {
      const cls = graph.className(list[0]), rank = MAIN.test(cls) ? 0 : LOCAL.test(cls) ? 2 : 1;
      let p: number[] = [], end = -1;
      const flush = (): void => {
        if (p.length < 4) return;
        let len = 0, minX = p[0], maxX = p[0], minZ = p[1], maxZ = p[1];
        for (let i = 2; i < p.length; i += 2) {
          len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
          minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]);
        }
        if (len > 30) out.push({ name: graph.nameOf(list[0])!, p, rank, len, minX, minZ, maxX, maxZ });
      };
      for (const e of list) {
        const shape = graph.edgePoints(e);
        if (edges.a[e] === end) p.push(...shape.slice(2));
        else { flush(); p = shape; }
        end = edges.b[e];
      }
      flush();
    }
    return out.sort((a, b) => a.rank - b.rank || b.len - a.len);
  }

  private width(g: CanvasRenderingContext2D, text: string): number {
    const key = g.font + text;
    let w = this.widths.get(key);
    if (w === undefined) this.widths.set(key, w = g.measureText(text).width);
    return w;
  }

  private text(g: CanvasRenderingContext2D, text: string, x: number, y: number, angle: number, color: string, halo: string): void {
    g.save();
    g.translate(x, y); g.rotate(angle);
    g.strokeStyle = halo; g.lineWidth = 3.5; g.strokeText(text, 0, 0);
    g.fillStyle = color; g.fillText(text, 0, 0);
    g.restore();
  }

  /** `scale` = pixely na metr; `size` násobí písmo při zapnutém větším písmu nebo na velkém monitoru. */
  draw(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], scale: number, view: MapRect,
    graph: RoadGraph | null, c: MapColors, size: number, taken: LabelBox[], places: LabelBox[] = []): void {
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const boxed = (w: number, h: number, x: number, y: number, angle: number): LabelBox => {
      const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle)), hw = (w * cos + h * sin) / 2 + 3, hh = (w * sin + h * cos) / 2 + 3;
      return { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh };
    };
    if (scale < .55) {
      g.font = `600 ${Math.round((scale < .12 ? 14 : 17) * size)}px ${FONT}`;
      for (const { name, at } of quarters) {
        const [x, y] = toS(...at);
        // Posun nejvýš o řádek nebo o 350 m, aby název zůstal u své čtvrti.
        // Cíli, hráči a službám uhne vždy, v husté zástavbě památek a stanic zakryje co nejméně značek
        const box = quietSpot(boxed(this.width(g, name), 18 * size, x, y, 0), taken, places, size, Math.max(18 * size, 350 * scale));
        if (!box) continue;
        taken.push(box);
        this.text(g, name, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, 0, c.text, c.halo);
      }
    }
    if (scale > .09) {
      g.font = `italic 600 ${Math.round(15 * size)}px ${FONT}`;
      for (const at of river) {
        const [x, y] = toS(...at);
        if (placeLabel(taken, boxed(this.width(g, 'Vltava'), 16 * size, x, y, 0))) this.text(g, 'Vltava', x, y, 0, c.waterText, 'transparent');
      }
    }
    if (graph && scale >= .28) {
      const streets = this.streets ??= this.collect(graph), rank = scale < .55 ? 0 : scale < 1.1 ? 1 : 2;
      const px = Math.round((scale < .55 ? 12 : 13) * size), used = new Map<string, [number, number][]>();
      g.font = `500 ${px}px ${FONT}`;
      let left = 90;
      for (const s of streets) {
        if (s.rank > rank || !left) break;
        if (s.maxX < view.minX || s.minX > view.maxX || s.maxZ < view.minZ || s.minZ > view.maxZ) continue;
        const w = this.width(g, s.name), need = (w + 8) / scale;
        if (s.len < need) continue;
        const spot = labelSpot(s.p, need);
        if (!spot) continue;
        const [x, y] = toS(spot.x, spot.z), near = used.get(s.name);
        if (near?.some(([nx, ny]) => Math.hypot(nx - x, ny - y) < 320)) continue;
        if (!placeLabel(taken, boxed(w, px, x, y, spot.angle))) continue;
        if (near) near.push([x, y]); else used.set(s.name, [[x, y]]);
        this.text(g, s.name, x, y, spot.angle, c.text, c.halo);
        left--;
      }
    }
    g.restore();
  }
}
