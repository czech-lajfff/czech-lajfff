// Odložený modul, který po doběhnutí staví něco nad běžící relací (Ptačí perspektiva, #1806): na pomalém připojení
// může doběhnout až pod úvodní nabídkou nebo po pádu. Pod nabídkou počká na Pokračovat, po pádu se nestaví vůbec.
export type SessionState = 'running' | 'away' | 'dead';

export function lateStart<M>(load: Promise<M>, session: () => SessionState, build: (module: M) => void,
  fail: (error: unknown) => void): { resume(): void } {
  let waiting: { module: M } | null = null;
  const start = (): void => {
    if (!waiting) return;
    const state = session();
    if (state === 'away') return;
    const { module } = waiting;
    waiting = null;
    if (state === 'running') build(module);
  };
  void load.then((module) => { waiting = { module }; start(); }, (error: unknown) => { if (session() !== 'dead') fail(error); });
  return { resume: start };
}
