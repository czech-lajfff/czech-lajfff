import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bodyOf } from '../../src/people/ultra/ultraAssets';
import { shapedBody } from '../../src/people/ultra/ultraBuild';
import { Surface } from '../../src/people/ultra/ultraGuard';
import { HOODIE, hoodiePart } from '../../src/people/ultra/ultraHoodie';
import { HOODIE_POSES, hoodieRig } from '../lib/hoodiePose';

const BODY_IDS = ['man', 'man-broad', 'woman', 'woman-bob', 'senior-man', 'senior-woman'];
// jeden případ = jedno tělo a jedna stavba: celé tělo naráz trvalo na zatíženém stroji přes mez testu
const CASES = BODY_IDS.flatMap((id) => [-1, 0, 0.5, 1].map((build) => [id, build] as const));
const parsed = new Map<string, ReturnType<typeof parse>>();
const parse = async (id: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer, ''));
const load = (id: string) => parsed.get(id) ?? parsed.set(id, parse(id)).get(id)!;

describe('mikina v Ultra', () => {
  it.each(CASES)('%s, stavba %s: mikinou neprocházejí kalhoty ani sukně a předek nemá schod po légě', async (id, build) => {
    const data = await load(id);
    const { body } = shapedBody(id, data, build), part = hoodiePart(body), cloth = new Surface().add(part, 0), low = part.geometry.userData.hem as number;
    for (const name of ['jeans', 'skirt', 'shorts']) {
      const legs = body.parts.get(name); if (!legs) continue;
      const under = new Surface().add(legs, 0), q = legs.geometry.getAttribute('position');
      // horní okraj oděvu v každém směru: výš už paprsek nemá co zasáhnout
      const waist = Array.from({ length: 60 }, (_, a) => { let y = 0; for (const i of Array.from(legs.index)) { const d = Math.atan2(q.getX(i), q.getZ(i)) - a / 30 * Math.PI; if (Math.cos(d) > 0.985) y = Math.max(y, q.getY(i)); } return y; });
      let measured = 0;
      for (let a = 0; a < 60; a++) for (const y of [0.003, 0.02, 0.05, 0.09]) {
        const x = Math.sin(a / 30 * Math.PI), z = Math.cos(a / 30 * Math.PI), c = cloth.far(0, low + y, 0, x, 0, z, 0.32), d = under.far(0, low + y, 0, x, 0, z, 0.32);
        const at = `${name} ${build} ${a * 6}° ${y}`;
        // chybějící zásah test shodí: v mikině by byla díra a odstup by nikdo nezměřil
        expect(c, `${at}: paprsek minul mikinu`).toBeGreaterThan(0);
        if (d < 0) { expect(low + y, `${at}: paprsek minul oděv pod mikinou`).toBeGreaterThan(waist[a] - 0.012); continue; }
        measured++;
        expect(c - d, at).toBeGreaterThan(0.002);
      }
      expect(measured, `${name} ${build}: změřených míst`).toBeGreaterThan(115);
    }
    for (let y = 0.02; y < 0.3; y += 0.02) for (let x = -0.03; x < 0.05; x += 0.004) {
      const a = cloth.far(x, low + y, 0, 0, 0, 1, 0.5), b = cloth.far(x + 0.004, low + y, 0, 0, 0, 1, 0.5);
      expect(Math.abs(a - b), `předek ${build} x ${x.toFixed(3)} y ${y.toFixed(2)}`).toBeLessThan(0.0055);
    }
  });

  it.each(CASES)('%s, stavba %s: vsedě, na schodu ani v chůzi neprojde mikinou oděv pod ní a předek zůstane celý', async (id, build) => {
    const data = await load(id);
    const { body } = shapedBody(id, data, build), rig = hoodieRig(id, body), worn = ['jeans', 'shorts', ...(body.parts.has('skirt') ? ['skirt'] : [])];
    expect(worn.includes('skirt')).toBe(id.includes('woman'));
    for (const [name, pose] of Object.entries(HOODIE_POSES)) {
      rig.pose(pose);
      for (const under of worn) {
        const { checked, bare } = rig.cover(under)!;
        expect(checked, `${under} ${build}`).toBeGreaterThan(90);
        expect(bare, `${under}, stavba ${build}, ${name}`).toEqual([]);
      }
      const front = rig.placket();
      expect(front.checked, 'předek').toBeGreaterThan(1000);
      expect({ over: front.over, high: front.high }, `předek, stavba ${build}, ${name}`).toEqual({ over: 0, high: 0 });
    }
    rig.dispose();
  });

  it.each(BODY_IDS)('%s: předek mikiny nikde neukáže rub ani díru a vrstvy légy neleží v téže rovině', async (id) => {
    const data = await load(id), W = 70, H = 400; // pás kolem předku po milimetru: x od −25 mm, výška od 20 mm nad lemem až pod kapuci
    for (const build of [-1, 0, 0.5, 1]) {
      const part = hoodiePart(shapedBody(id, data, build).body), g = part.geometry, p = g.getAttribute('position'), m = g.getAttribute('aMeta'), low = g.userData.hem as number;
      const top = new Float32Array(W * H).fill(-1), next = new Float32Array(W * H).fill(-1), face = new Int8Array(W * H);
      for (let t = 0; t < part.index.length; t += 3) {
        const v = [part.index[t], part.index[t + 1], part.index[t + 2]];
        if (v.some((i) => p.getZ(i) < 0 || m.getW(i) !== HOODIE.cloth)) continue;
        const x = v.map((i) => (p.getX(i) + 0.025) * 1000), y = v.map((i) => (p.getY(i) - low - 0.02) * 1000), z = v.map((i) => p.getZ(i));
        const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
        if (Math.abs(area) < 1e-6) continue;
        for (let r = Math.max(0, Math.floor(Math.min(...y))); r <= Math.min(H - 1, Math.max(...y)); r++) for (let c = Math.max(0, Math.floor(Math.min(...x))); c <= Math.min(W - 1, Math.max(...x)); c++) {
          const dx = c + 0.5 - x[0], dy = r + 0.5 - y[0], u = (dx * (y[2] - y[0]) - (x[2] - x[0]) * dy) / area, w = ((x[1] - x[0]) * dy - dx * (y[1] - y[0])) / area, q = r * W + c;
          if (u < 0 || w < 0 || u + w > 1) continue;
          const d = z[0] + (z[1] - z[0]) * u + (z[2] - z[0]) * w;
          if (d > top[q]) { next[q] = top[q]; top[q] = d; face[q] = Math.sign(area); } else if (d > next[q]) next[q] = d;
        }
      }
      let back = 0, hole = 0, near = 0;
      for (let q = 0; q < W * H; q++) { if (top[q] < 0) hole++; else if (face[q] < 0) back++; else if (top[q] - next[q] < 2e-4) near++; }
      expect({ back, hole }, `stavba ${build}`).toEqual({ back: 0, hole: 0 });
      expect(near / (W * H), `stavba ${build}`).toBeLessThan(0.04);
    }
  });
});
