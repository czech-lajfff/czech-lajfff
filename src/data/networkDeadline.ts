/**
 * Odpočet nečinnosti síťového čtení. Po zpožděném timeru nechá proběhnout další úlohu,
 * aby se nejdřív doručily bajty, které už čekají ve frontě prohlížeče.
 */
export function networkDeadline(ms: number, makeError: () => Error) {
  let last = Date.now();
  let activity = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let rejectTimeout!: (reason: Error) => void;
  const timeout = new Promise<never>((_, reject) => { rejectTimeout = reject; });

  const arm = (delay: number) => {
    const due = Date.now() + delay;
    timer = setTimeout(() => {
      const now = Date.now();
      // Vlákno nebylo schopné obsluhovat ani timer. Nepovažovat tuto dobu za nečinnost
      // sítě; další úloha mezitím obslouží čekající čtení těla.
      if (now - due > 1000) {
        arm(250);
        return;
      }
      const remaining = ms - (now - last);
      if (remaining > 0) {
        arm(remaining);
        return;
      }

      // Nejdřív nechat proběhnout další úlohu, aby prohlížeč obsloužil i data čekající
      // ve své síťové frontě. Nejde o novou lhůtu; skutečné ustrnutí vyprší hned poté.
      const observedActivity = activity;
      timer = setTimeout(() => {
        if (activity !== observedActivity) return;
        const left = ms - (Date.now() - last);
        if (left <= 0) {
          settled = true;
          rejectTimeout(makeError());
        } else arm(left);
      }, 0);
    }, delay);
  };

  arm(ms);
  return {
    timeout,
    touch() {
      if (settled) return;
      activity++;
      last = Date.now();
      if (timer !== undefined) clearTimeout(timer);
      arm(ms);
    },
    stop() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      settled = true;
    },
  };
}

export type NetworkLabel = string | (() => string);
export const networkLabel = (label: NetworkLabel) => typeof label === 'string' ? label : label();

/** Ponechá technickou zprávu pro diagnostiku a údaje pro překlad při zobrazení. */
export class NetworkTimeoutError extends Error {
  constructor(readonly label: NetworkLabel, readonly ms: number, readonly idle: boolean) {
    super(`${networkLabel(label)}: vypršel časový limit ${ms} ms${idle ? ' bez přijatých dat' : ''}`);
  }
}
