import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bodyDims } from '../../src/player/avatarRig';
import { BONE } from '../../src/player/avatarPose';
import { BODIES } from '../../src/people/archetypes';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import { tighten } from '../../src/people/ultra/ultraBand';
import { Surface } from '../../src/people/ultra/ultraGuard';
import { headWearOf } from '../../src/people/ultra/ultraWear';

beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
});
afterAll(() => vi.restoreAllMocks());

describe('čelenka', () => {
  it('obvod se napne přes prohlubeň a vypouklý zůstane', () => {
    const round = Array.from({ length: 48 }, () => 0.1), dented = round.map((r, i) => (i > 10 && i < 14 ? 0.08 : r));
    tighten(round).forEach((r) => expect(r).toBeCloseTo(0.1, 6));
    tighten(dented).forEach((r) => { expect(r).toBeGreaterThan(0.096); expect(r).toBeLessThan(0.1001); });
  });
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: přiléhá k čelu i vlasům a nikde se do nich neboří', async (id, body) => {
    const data = await loadUltraBody(id), dims = bodyDims(body), head = data.bones[BONE.HEAD], skin = new Surface().add(data.parts.get('skin')!, 0);
    const styles = [undefined, ...[...data.parts.keys()].filter((n) => n.startsWith('hair-')).map((n) => n.slice(5))];
    expect(styles.length).toBeGreaterThan(2);
    for (const kind of ['headband', 'sweatband'] as const) for (const hair of styles) {
      const g = headWearOf(kind, id, data, dims, hair)!.piece, p = g.getAttribute('position'), locks = hair && new Surface().add(data.parts.get(`hair-${hair}`)!, 0), gaps: number[] = [];
      let z0 = 0;
      for (let i = 0; i < p.count; i++) z0 += (p.getZ(i) + head[2]) / p.count;
      // prostřední řady průřezu: vnější strana pruhu
      for (let i = 3; i < p.count; i += 8) {
        const x = p.getX(i) + head[0], y = p.getY(i) + head[1], z = p.getZ(i) + head[2] - z0, r = Math.hypot(x, z), bare = skin.far(0, y, z0, x / r, 0, z / r, 0.2);
        gaps.push(r - (locks ? Math.max(bare, locks.far(0, y, z0, x / r, 0, z / r, bare + (hair === 'ponytail' || hair === 'bun' ? 0.015 : 0.034))) : bare));
      }
      gaps.sort((a, b) => a - b);
      const name = `${kind} ${hair ?? 'bez vlasů'}`, thick = kind === 'sweatband' ? 0.0034 : 0.0052;
      expect(gaps[0], name).toBeGreaterThan(0);
      expect(gaps[gaps.length >> 1], name).toBeLessThan(thick + 0.005);
      expect(gaps[Math.floor(gaps.length * 0.95)], name).toBeLessThan(0.016);
    }
  });
});
