type WorkerSource = 'world' | 'map' | 'region-buildings' | 'region-texture' | 'ultra-trees';

export const workerAssetFailures = new EventTarget();

export function reportWorkerAssetFailure(source: WorkerSource): void {
  workerAssetFailures.dispatchEvent(new CustomEvent('failure', { detail: source }));
}
