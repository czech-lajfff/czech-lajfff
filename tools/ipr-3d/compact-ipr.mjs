import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Node 18 a 22 mají jiný zlib. Po překročení limitu při přípravě dávky
// připneme nalezené pořadí podle SHA původní serializace. Jeden řádek
// mapuje nové indexy na staré v rámci slotu, bez souřadnic či výšek.
const orders = JSON.parse(readFileSync(new URL('./vertex-order.json', import.meta.url), 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function reorder(parts, order) {
  for (const { slot, vertices, indices } of parts) {
    const permutation = order[slot];
    if (!permutation) continue;
    const rank = new Map(permutation.map((v, i) => [v, i]));
    if (permutation.length !== vertices.length || !vertices.every((_, i) => rank.has(i))) {
      throw new Error('Neplatné pořadí vrcholů IPR3 ve slotu ' + slot);
    }
    const original = vertices.slice();
    permutation.forEach((v, i) => { vertices[i] = original[v]; });
    for (const face of indices) {
      for (let i = 0; i < 3; i++) face[i] = rank.get(face[i]);
    }
  }
}

// Pouze offline, nad soukromými tabulkami po kvantování. Každá záměna je
// vlastní inverzí. Čtvrtá položka je druh plochy, nikoli odkaz na vrchol.
function swap({ vertices, indices }, a, b) {
  [vertices[a], vertices[b]] = [vertices[b], vertices[a]];
  for (const face of indices) {
    for (let i = 0; i < 3; i++) {
      if (face[i] === a) face[i] = b;
      else if (face[i] === b) face[i] = a;
    }
  }
}

// Slovník gzip je společný celé dlaždici. Měříme tedy i dopad na následující
// objekty, ne součet jednotlivých velikostí. Při shodě přijmeme nové pořadí:
// může umožnit úsporu v dalším průchodu. Pevné pořadí a mez místo časovače.
export function compactIpr(parts, serialize, budget, file, { pinnedOnly = false } = {}) {
  const pinned = orders[file];
  if (pinned && budget === 16 * 1024 && sha(serialize()) === pinned.source) {
    reorder(parts, pinned.order);
    if (sha(serialize()) !== pinned.sha256) throw new Error('Neshoda přeuspořádání ' + file);
    return;
  }
  if (pinnedOnly) throw new Error('Neshoda připnutého vstupu ' + file);
  const size = () => gzipSync(serialize(), { level: 9 }).length;
  let best = size();
  for (let pass = 0; pass < 8 && best > budget; pass++) {
    for (let distance = 1; distance <= 3; distance++) {
      for (const part of parts) {
        for (let i = part.vertices.length - distance - 1; i >= 0; i--) {
          swap(part, i, i + distance);
          const next = size();
          if (next <= best) best = next;
          else swap(part, i, i + distance);
        }
      }
    }
  }
}
