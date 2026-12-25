// Ústí Strahovského tunelu a Mrázovky nad vydanými daty: sklon, nadloží, shoda jízdní dráhy s podlahou a přerušovaná čára. Okolí ústí hlídá ringPortalsAround.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { decodeTerrain, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { fitRingTunnels, fitRingUnderpass, RING_PORTALS } from '../../src/roads/ringPortals';
import { applyPortalCoverProfiles, Bore, headroom, portalFloorAt, tunnelFloor } from '../../src/roads/tunnels';
import { tunnelMesh } from '../../src/roads/tunnelMesh';
import { sampleHeight } from '../../src/world/heightfield';

const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
fitRingUnderpass(terrain);
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const graph = new RoadGraph(readRoads()), d = graph.d;
fitRingTunnels(graph);
const tubes = [...new Set(RING_PORTALS.map((p) => p.tube))];
const insets = applyPortalCoverProfiles(d, tubes.map((id) => new Bore(id, graph)), height, graph);
const bores = tubes.map((id) => { const b = new Bore(id, graph); b.portalInsets = insets.get(id)!; return b; });
const spansOf = (id: number) => [...d.tunnels!].filter(([, p]) => p.tube === id).sort((a, b) => a[1].s0 - b[1].s0);

describe.each(bores.map((bore) => [bore.id, bore] as const))('trouba %i', (id, bore) => {
  const { axis } = bore;
  const along = [0];
  for (let i = 1; i < axis.length; i++) along.push(along[i - 1] + Math.hypot(axis[i].x - axis[i - 1].x, axis[i].z - axis[i - 1].z));

  it('nemá větší sklon než 9 %', () => {
    let steepest = 0;
    for (let i = 1; i < axis.length; i++) steepest = Math.max(steepest, Math.abs(axis[i].y - axis[i - 1].y) / (along[i] - along[i - 1]));
    expect(steepest).toBeLessThan(0.09);
  });

  it('AI jede přesně po podlaze trouby v obou směrech', () => {
    let worst = 0, samples = 0;
    for (const [e] of spansOf(id)) for (let s = 0; s <= d.edges.len[e]; s += 0.5) {
      const p = graph.pointAt(e, s), c = bore.contact(p.x, p.z, 1);
      if (!c) continue; // samo ústí
      worst = Math.max(worst, Math.abs(c.y - tunnelFloor(d, e, true, s)!), Math.abs(c.y - tunnelFloor(d, e, false, d.edges.len[e] - s)!));
      samples++;
    }
    expect(samples).toBeGreaterThan(2000);
    expect(worst).toBeLessThan(0.02);
  });

  it('zakrytá trouba leží celá pod terénem', () => {
    let least = Infinity;
    for (let i = 1; i < axis.length; i++) {
      const a = axis[i - 1], b = axis[i], l = along[i] - along[i - 1], n = Math.max(1, Math.ceil(l / 2));
      for (let k = 0; k <= n; k++) {
        const s = along[i - 1] + l * k / n;
        if (s < bore.portalInsets[0] || s > along.at(-1)! - bore.portalInsets[1]) continue;
        for (const u of [-1, -0.5, 0, 0.5, 1]) {
          const w = u * bore.halfWidth;
          const x = a.x + (b.x - a.x) * k / n + (b.z - a.z) / l * w, z = a.z + (b.z - a.z) * k / n - (b.x - a.x) / l * w;
          least = Math.min(least, height(x, z) - (a.y + (b.y - a.y) * k / n) - headroom(bore.halfWidth - Math.abs(w), bore.halfWidth));
        }
      }
    }
    expect(least).toBeGreaterThan(0.1);
  });

  it('v otevřeném zářezu je zemí vozovka, za čelem už povrch', () => {
    const floor = portalFloorAt(bores);
    const at = (s: number) => {
      let i = 1; while (along[i] < s) i++;
      const t = (s - along[i - 1]) / (along[i] - along[i - 1]);
      return { x: axis[i - 1].x + (axis[i].x - axis[i - 1].x) * t, z: axis[i - 1].z + (axis[i].z - axis[i - 1].z) * t, y: axis[i - 1].y + (axis[i].y - axis[i - 1].y) * t };
    };
    const inside = at(bore.portalInsets[0] / 2), beyond = at(bore.portalInsets[0] + 1);
    expect(floor(inside.x, inside.z)).toBeCloseTo(inside.y + bore.lift(bore.portalInsets[0] / 2, 0), 3);
    expect(floor(beyond.x, beyond.z)).toBeUndefined();
  });

  it('čára uprostřed je přerušovaná: 3 m a 6 m mezera', () => {
    const mesh = tunnelMesh(bore);
    const pos = mesh.geometry.getAttribute('position'), section = mesh.geometry.getAttribute('section'), color = mesh.geometry.getAttribute('color');
    const index = mesh.geometry.getIndex()!;
    let painted = 0;
    for (let k = 0; k < index.count; k += 6) {
      const a = index.getX(k), c = index.getX(k + 2);
      if (Math.abs(section.getY(a) - 0.018) > 1e-6 || color.getX(a) < 0.5) continue;
      painted += Math.hypot(pos.getX(c) - pos.getX(a), pos.getZ(c) - pos.getZ(a));
    }
    expect(painted / along.at(-1)!).toBeGreaterThan(0.31);
    expect(painted / along.at(-1)!).toBeLessThan(0.36);
    mesh.geometry.dispose();
  });
});
