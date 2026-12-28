// Worker silnic: stáhne roads.bin s výškami tunelů a připraví graf a semafory mimo hlavní vlákno (#89). Jednorázový: po
// odeslání výsledku ho RoadSystem ukončí.
import { fetchRoadFiles, isTemporaryRoadError, type RoadFiles } from './roadTimeout';
import { prepareRoads, packRoadsPrep, type RoadsPrepMsg } from './roadsPrep';

export type RoadsWorkerReply = { ok: true; prep: RoadsPrepMsg } | { ok: false; error: string; fallback: boolean; temporary?: boolean };
export type RoadsWorkerProgress = { progress: true };

self.onmessage = async (ev: MessageEvent<{ url: string }>) => {
  let files: RoadFiles | undefined;
  try {
    const progress = () => (self as unknown as Worker).postMessage({ progress: true } satisfies RoadsWorkerProgress);
    files = await fetchRoadFiles(ev.data.url, progress);
    const { msg, transfer } = packRoadsPrep(prepareRoads(files));
    (self as unknown as Worker).postMessage({ ok: true, prep: msg } satisfies RoadsWorkerReply, transfer);
  } catch (e) {
    // Záloha má smysl při chybě přípravy či předání, ne po vyčerpání pokusů o stažení.
    (self as unknown as Worker).postMessage({ ok: false, error: (e as Error).message, fallback: !!files, temporary: !files && isTemporaryRoadError(e) } satisfies RoadsWorkerReply);
  }
};
