import { AsyncLocalStorage } from 'node:async_hooks';

// worldWorker si při vyhodnocení modulu naváže handler na aktuální `self`.
// Testovací scénáře potřebují novou instanci workeru, ale `vi.resetModules()`
// by znovu vyhodnotil celý graf závislostí (desítky modulů pro každý scénář).
// Dotaz v URL načte jen novou instanci worldWorker, sdílené závislosti zůstanou.
let revision = 0;
export function importWorldWorker() {
  return import(/* @vite-ignore */ '../../src/world/worldWorker?scenario=' + ++revision);
}

// Worker posílá zprávy přes aktuální globální `self`. Když test vyprší, jeho worker
// ještě běží a rozdělaná dlaždice by dorazila do `self` dalšího testu. Každý worker
// proto běží ve vlastním asynchronním kontextu a zprávy z cizího kontextu se zahodí.
const running = new AsyncLocalStorage();
export function isolatedWorkerSelf(messages) {
  const worker = {
    postMessage: m => { if (running.getStore() === worker) messages.push(m); },
  };
  const send = data => running.run(worker, () => worker.onmessage({ data }));
  // Pro náhrady sdílených funkcí: volá je právě tento worker, nebo opožděný předchozí?
  const isCurrent = () => running.getStore() === worker;
  return { worker, send, isCurrent };
}
