// Záznam stavu stránky pro kontrolu živé verze (#1797): každých 10 s počet snímků rAF, viditelnost, fokus,
// started, simTime a poslední odpovědi 4xx/5xx. Vypisuje se jen na vyžádání při selhání.

/** Běží ve stránce: stav a počet snímků od předchozího dotazu. */
function readState() {
  if (!window.__rafCount) {
    const counter = window.__rafCount = { n: 0 };
    const tick = () => { counter.n++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  const raf = window.__rafCount.n;
  window.__rafCount.n = 0;
  return {
    raf, visibility: document.visibilityState, focus: document.hasFocus(),
    started: window.game?.started ?? null, simTime: window.game?.simTime ?? null,
  };
}

export function recordPageState(page, { every = 10_000, answerWithin = 5_000, keep = 60 } = {}) {
  const since = Date.now(), states = [], failed = [];
  const at = () => `+${Math.round((Date.now() - since) / 1000)} s`;
  const push = (list, line, limit) => { list.push(line); if (list.length > limit) list.shift(); };
  page.on('response', (r) => {
    if (r.status() >= 400) push(failed, `${at()} ${r.status()} ${new URL(r.url()).pathname}`, 10);
  });
  const sample = async () => {
    let timer;
    // zaseknutá stránka na dotaz neodpoví; i to je údaj
    const silent = new Promise((resolve) => { timer = setTimeout(() => resolve({ noAnswer: true }), answerWithin); });
    const state = await Promise.race([
      page.evaluate(readState).catch((e) => ({ error: String(e.message).split('\n')[0] })),
      silent,
    ]);
    clearTimeout(timer);
    push(states, `${at()} ${JSON.stringify(state)}`, keep);
  };
  const interval = setInterval(sample, every);
  return {
    stop: () => clearInterval(interval),
    /** poslední vzorek a celý záznam jako text */
    async report() {
      clearInterval(interval);
      await sample();
      return ['stav stránky:', ...states.map((l) => '  ' + l),
        'poslední odpovědi 4xx/5xx:', ...(failed.length ? failed.map((l) => '  ' + l) : ['  žádné'])].join('\n');
    },
  };
}
