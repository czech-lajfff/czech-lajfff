// Ověřený výřez OSM, nikoliv obecné hledání nejvyššího patra.
// Původ, kontrolní součty a postup při změně dlaždic: docs/IPR-STEFANIK-TROLEJ.md.
import { Polyline } from '../core/util';
import type { RailRec } from '../data/types';

// ID → otisk celé lomené čáry v dm. Dvě hlavní osy mají v base.bin méně
// vrcholů než v t_0_-2. Pokračování 416050996 v t_1_-2 sem naopak nepatří.
const bridges = new Map([
  [416051000, [0xf1fa971e, 0x2dd8e8d0]], [416051005, [0xbd36c619, 0x89b45689]],
  [475364624, [0x92baf1bc]], [475364625, [0x2d37caa2]],
  [475364626, [0x181abaff]], [475364627, [0xe7e80a11]],
]);
const approaches = new Map([
  [22897819, [0x72240c45]], [22897820, [0x943ebef7]], [30079447, [0x5295b390]],
  [32548470, [0xb1d995f7]], [416050984, [0x701c9809]], [416050990, [0xb8dfe37c]],
  [416050996, [0xd827e404]], [416051011, [0x39066706]], [416051016, [0x20dcfef5]],
  [905486593, [0x6aff5add]], [1377439266, [0xf14ab843]], [1377439268, [0x65f16ea9]],
  // Jižní napojení
  [905486575, [0x11d83b2a]], [905525699, [0x1c8f8e90]],
]);

// tramSupports nemá ID koleje. Ověřit i paty a příznaky, ne číslo řádku.
const supports = new Set([
  0xf084020d, 0xc79210a2, 0x09a34dfc, 0x095cde92, 0xcda16eee,
  0xf7b95935, 0xa54f5e99, 0xfddde6f2, 0x17521023, 0xf39a2eb2, 0x24849646,
  0x0a833a28, 0x62c656dd, 0x42775f7c, 0x0cfc832c, 0x5210e915, 0xfb0fbccb, 0x0b3dd399,
]);

function fingerprint(values: ArrayLike<number>, scale: number) {
  let h = 2166136261;
  for (let i = 0; i < values.length; i++) h = Math.imul(h ^ Math.round(values[i] * scale), 16777619);
  return h >>> 0;
}

function confirmed(r: RailRec) {
  return r.t === 'tram' && !r.tunnel && (r.bridge ? bridges : approaches).get(r.id)?.includes(fingerprint(r.p, 10));
}

type Height = (x: number, z: number) => number | null;

/**
 * Pouze poskytovatel osazené nové desky (null mimo ni), ne obecné deckAt
 * ani samotný návrh profilu. Předat při stavbě vedení, ne za jízdy: dráty
 * se počítají při načtení dlaždice. Bez desky zůstává původní hra.
 */
export function stefanikApproaches(installed: { stefanikDeckAt: Height } | null) {
  if (!installed) return undefined;
  // Znovu použít při pohybu kamery, ale nedržet uvolněné dlaždice.
  const paths = new WeakMap<RailRec, Polyline>();
  const verified = new WeakMap<RailRec[], Map<number, Height>>();
  function line(r: RailRec) {
    let path = paths.get(r);
    if (!path) {
      path = new Polyline(Array.from(r.p));
      paths.set(r, path);
    }
    return path;
  }
  const height: Height = (x, z) => installed.stefanikDeckAt(x, z);
  return {
    /** Pro oba pásy kolejnic (±0,75 m) i pro trolej v ose. */
    rail(r: RailRec): Height | undefined {
      if (!confirmed(r)) return;
      const path = line(r);
      return (x, z) => path.project(x, z).d <= 0.85 ? height(x, z) : null;
    },

    /** Oba závěsy musí ležet na potvrzených osách téhož patra, s rezervou
     * na zaokrouhlení v dm. Každou patu pak vzorkovat v jejím vlastním XY. */
    support(tile: { key: string; data: { rails: RailRec[] } }, m: number[], i: number): Height | undefined {
      if (tile.key !== '0,-2') return;
      const id = fingerprint(m.slice(i, i + 9), 1);
      if (!supports.has(id)) return;
      const { rails } = tile.data;
      let cache = verified.get(rails);
      if (!cache) verified.set(rails, cache = new Map());
      if (cache.has(id)) return cache.get(id);
      const bridge = !!(m[i + 8] & 8);
      for (const j of [i, i + 2]) {
        const x = m[j] / 10, z = m[j + 1] / 10 - 1000;
        const matches = rails.filter(r => r.t === 'tram' && !r.tunnel &&
          line(r).project(x, z).d <= 0.08);
        if (!matches.length || !matches.every(r => !!r.bridge === bridge && confirmed(r))) return;
      }
      const atMount: Height = (x, z) => {
        for (let j = i; j < i + 8; j += 2)
          if (x === m[j] / 10 && z === m[j + 1] / 10 - 1000) return height(x, z);
        return null;
      };
      cache.set(id, atMount);
      return atMount;
    },
  };
}
