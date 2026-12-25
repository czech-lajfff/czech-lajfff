// Stažení soch Karlova mostu pro běžné kvality (public/models/sochy-most.bin). Bez three.js: volá ho vstupní skript,
// sítě z dat staví až charlesFigures.ts.
import { fetchIdleBytes } from '../data/idleFetch';

/** rozbalená data; při chybě nebo po 3 s bez dat nic, start simulace na sochách nezávisí */
export async function loadCharlesFigures(url: string, fetchImpl?: typeof fetch): Promise<ArrayBuffer | null> {
  try {
    const res = await fetchIdleBytes(url, { idleMs: 3000, label: 'sochy Karlova mostu', fetchImpl });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await new Response(new Blob([res.bytes!]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  } catch (error) {
    console.warn('Sochy Karlova mostu zůstávají zjednodušené:', error);
    return null;
  }
}
