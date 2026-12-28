// Stavba podrobných památek Ultra mimo hlavní vlákno: dekóduje textury, stáhne sochy a postaví geometrii.
import { Mason, type PackedModel } from './mason';
import { MODELS } from './models';
import { sortRuns } from './runs';
import { loadStatues, type Statues } from './statues';
import { decodeLayers } from './stone';

/** výšky terénu kolem paty v mřížce po `step` m (bilineárně) */
export interface GroundGrid { x: number; z: number; nx: number; nz: number; step: number; h: Float32Array }
export type LandmarkRequest = { id: number; root: string; textures: true } | { id: number; root: string; key: string; under: number; ground: GroundGrid; data?: unknown; want?: 'mass' | 'fine' };
export type LandmarkReply = { id: number; error: string } | { id: number; layers: [Uint8Array, Uint8Array] } | { id: number; model: PackedModel };

const sets = new Map<string, Promise<Statues>>();
/** neúspěšné stažení se nepamatuje, příští žádost to zkusí znovu */
function statues(root: string, set: string): Promise<Statues> {
  let p = sets.get(set);
  if (!p) { p = loadStatues(set, root); sets.set(set, p); p.catch(() => sets.delete(set)); }
  return p;
}
const sample = (g: GroundGrid) => (x: number, z: number): number => {
  const u = Math.min(g.nx - 1.001, Math.max(0, (x - g.x) / g.step)), v = Math.min(g.nz - 1.001, Math.max(0, (z - g.z) / g.step)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * g.nx + i;
  return (g.h[k] * (1 - a) + g.h[k + 1] * a) * (1 - b) + (g.h[k + g.nx] * (1 - a) + g.h[k + g.nx + 1] * a) * b;
};
const scope = self as unknown as { onmessage: (e: MessageEvent<LandmarkRequest>) => void; postMessage: (m: LandmarkReply, transfer?: Transferable[]) => void };

scope.onmessage = async ({ data }) => {
  try {
    if ('textures' in data) {
      const layers = await Promise.all([decodeLayers(data.root, 0), decodeLayers(data.root, 1)]) as [Uint8Array, Uint8Array];
      scope.postMessage({ id: data.id, layers }, layers.map((l) => l.buffer as ArrayBuffer));
      return;
    }
    const spec = MODELS[data.key], m = new Mason(data.under, sample(data.ground), data.want);
    spec.build(m, spec.statues ? await statues(data.root, spec.statues) : new Map(), data.data);
    const model = m.pack(), transfer = new Set<ArrayBuffer>();
    if (spec.runs) model.runs = { base: model.base && sortRuns(model.base, spec.runs), fine: model.fine && sortRuns(model.fine, spec.runs) };
    for (const g of [model.base, model.fine, model.far, ...model.parts.map((p) => p.geometry)]) if (g) for (const a of Object.values(g)) transfer.add((a as Float32Array).buffer as ArrayBuffer);
    scope.postMessage({ id: data.id, model }, [...transfer]);
  } catch (error) { scope.postMessage({ id: data.id, error: String(error) }); }
};
