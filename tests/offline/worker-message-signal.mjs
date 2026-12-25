// Pojistka musí běžet i při zastavených hodinách workeru.
import { clearTimeout, setTimeout } from 'node:timers';

/** Čekání na zprávu workeru. Časovač slouží jen k ukončení vadného testu. */
export function workerMessageSignal() {
  const events = new EventTarget();
  return {
    notify: () => events.dispatchEvent(new Event('message')),
    waitFor(read, timeout, label) {
      return new Promise((resolve, reject) => {
        let finished = false;
        const stop = () => {
          finished = true;
          clearTimeout(timer);
          events.removeEventListener('message', schedule);
        };
        const check = () => {
          if (finished) return;
          try {
            const value = read();
            if (value === undefined) return;
            stop();
            resolve(value);
          } catch (error) {
            stop();
            reject(error);
          }
        };
        // Potvrzení upgradu může vyvolat další zprávu. Worker nejdřív dokončí postMessage.
        const schedule = () => queueMicrotask(check);
        const timer = setTimeout(() => {
          stop();
          reject(new Error(`Worker nedokončil: ${label}`));
        }, timeout);
        events.addEventListener('message', schedule);
        check();
      });
    },
  };
}
