import { computeFloodGrid, packRiverSources, type FloodGridInput } from '../sim/floodModel';

type FloodMessage =
  | { t: 'init'; input: FloodGridInput }
  | { t: 'compute'; id: number; levels: number[] };

let input: FloodGridInput | null = null;
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<FloodMessage>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = (event: MessageEvent<FloodMessage>) => {
  const message = event.data;
  if (message.t === 'init') {
    const { labels, ...river } = message.input.river;
    if (!labels) throw new Error('Worker rozlivu nedostal masku řeky');
    input = { ...message.input, river: { ...river, sourceCells: packRiverSources(labels) } };
    scope.postMessage({ t: 'ready' });
    return;
  }
  if (!input) return;
  try {
    const result = computeFloodGrid({ ...input, levels: message.levels });
    scope.postMessage({ t: 'result', id: message.id, result }, [result.depth.buffer as ArrayBuffer, result.surface.buffer as ArrayBuffer]);
  } catch (error) {
    scope.postMessage({ t: 'error', id: message.id, message: error instanceof Error ? error.message : String(error) });
  }
};
