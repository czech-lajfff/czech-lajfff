import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { canopySlab, isOpenCanopy, setCanopyHeights } from '../../src/world/openCanopy';
import { builtSolidParapets } from '../lib/solid-parapets';

const { bridges, terrain } = await builtSolidParapets();
const tile = decodeTile(new Uint8Array(readFileSync('public/data/world/t_-7_11.bin')).buffer) as unknown as
  {
    rails: { id: number; p: ArrayLike<number> }[]; roads: { id: number; p: ArrayLike<number> }[];
    buildings: { id: number; t?: string; h: number; p: ArrayLike<number> }[];
  };

/** Body po ose cesty po 2 m: staničení, poloha, výška terénu. */
function along(p: ArrayLike<number>) {
  const out: { s: number; x: number; z: number; y: number }[] = [];
  let s = 0;
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], length = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(length / 2));
    for (let k = i === 2 ? 0 : 1; k <= n; k++) {
      const x = p[i - 2] + dx * k / n, z = p[i - 1] + dz * k / n;
      out.push({ s: s + length * k / n, x, z, y: terrain.heightAt(x, z) });
    }
    s += length;
  }
  return out;
}
const near = (pt: { x: number; z: number }) => Math.hypot(pt.x + 3127, pt.z - 5822) < 95;
/** Největší sklon na osmi metrech v okolí lávky. */
function steepest(p: ArrayLike<number>): number {
  const pts = along(p).filter(near);
  return Math.max(...pts.map((a) => { const b = pts.find((c) => c.s - a.s >= 8); return b ? Math.abs(b.y - a.y) / (b.s - a.s) : 0; }));
}

describe('lávka na Chaplinově náměstí', () => {
  it('nad oběma kolejemi zůstává pod deskou aspoň 4,5 m', () => {
    for (const id of [30747781, 465270514]) {
      const under = along(tile.rails.find((r) => r.id === id)!.p)
        .map((p) => ({ p, deck: bridges.deckAt(p.x, p.z) })).filter((a) => a.deck !== null);
      expect(under.length, String(id)).toBeGreaterThan(0);
      for (const { p, deck } of under) expect(deck! - 0.6 - p.y, `${id} u ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('přístřešky zastávek pod lávkou zůstávají pod její deskou a dá se pod nimi stát', () => {
    setCanopyHeights(tile.buildings);
    let crossed = 0;
    for (const b of tile.buildings.filter((c) => isOpenCanopy(c) && Math.hypot(c.p[0] + 3127, c.p[1] - 5822) < 120)) {
      const ground = Array.from({ length: b.p.length / 2 }, (_, i) => terrain.heightAt(b.p[2 * i], b.p[2 * i + 1]));
      const top = Math.max(...ground) + b.h;
      let under: number | null = null;
      for (let x = -3160; x < -3095; x += .5) for (let z = 5790; z < 5860; z += .5) {
        const deck = pointInRing(x, z, b.p) ? bridges.deckAt(x, z) : null;
        if (deck !== null) under = Math.min(under ?? deck, deck);
      }
      if (under === null) continue;
      crossed++;
      expect(top, String(b.id)).toBeLessThan(under - .6);
      expect(top - canopySlab(b.p) - Math.max(...ground), String(b.id)).toBeGreaterThanOrEqual(2.4);
    }
    expect(crossed).toBe(2);
  });

  it('koleje a vozovka zůstávají bez strmých úseků (mez podle DMR + 1 %)', () => {
    // největší sklon podle DMR 5G na stejných osách
    for (const [list, id, dmr] of [[tile.rails, 30747781, .129], [tile.rails, 465270514, .055], [tile.roads, 1331393173, .032], [tile.roads, 31191320, .057]] as const)
      expect(steepest(list.find((w) => w.id === id)!.p), String(id)).toBeLessThanOrEqual(dmr + .01);
  });

  it('v otevřeném ústí není parapet pro úchop ani kolizi a za ním sedí na desce, ve správné výšce', () => {
    const mouth = { x: -3118.3, z: 5799.3 }, p = tile.roads.find((r) => r.id === 31191318)!.p;
    // směr od ústí po první části lávky
    const first = Math.hypot(p[0] - mouth.x, p[1] - mouth.z) < 1 ? 2 : p.length - 4;
    const len = Math.hypot(p[first] - mouth.x, p[first + 1] - mouth.z), ux = (p[first] - mouth.x) / len, uz = (p[first + 1] - mouth.z) / len;
    type Edge = { ax: number; az: number; bx: number; bz: number; top: number; topB?: number };
    const { parapets, deckGuards } = bridges as unknown as { parapets: Edge[]; deckGuards: Edge[] };
    for (const [name, edges] of [['parapets', parapets], ['deckGuards', deckGuards]] as const) {
      const close = edges.filter((e) => Math.hypot(e.ax - mouth.x, e.az - mouth.z) < 6 || Math.hypot(e.bx - mouth.x, e.bz - mouth.z) < 6);
      expect(close.length, name).toBeGreaterThan(0);
      for (const e of close) {
        for (const [x, z] of [[e.ax, e.az], [e.bx, e.bz]])
          expect((x - mouth.x) * ux + (z - mouth.z) * uz, `${name} u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(1.1);
        // horní hrana leží asi metr nad deskou v obou koncích, ne ve výšce neoříznutého dílu
        for (const [x, z, top] of [[e.ax, e.az, e.top], [e.bx, e.bz, e.topB ?? e.top]]) {
          const deck = bridges.deckAt(x, z);
          if (deck !== null) expect(top - deck, `${name} u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(.9);
          if (deck !== null) expect(top - deck, `${name} u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(1.2);
        }
      }
    }
  });

  it('na obou koncích deska navazuje na zem', () => {
    expect(Math.abs(bridges.deckAt(-3118.4, 5799.6)! - terrain.heightAt(-3118.3, 5799.3))).toBeLessThan(.2);
    expect(Math.abs(bridges.deckAt(-3138.6, 5851.9)! - terrain.heightAt(-3138.6, 5851.9))).toBeLessThan(.4);
  });
});
