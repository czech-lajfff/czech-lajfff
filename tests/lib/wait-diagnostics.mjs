// Běží ve stránce. U tramvaje zachytíme začátek přímo v tomtéž volání
// jako waitSim, aby při řízení nepřibyla další cesta přes protokol.
export function beginWait(seconds) {
  const g = window.game;
  window.__waitStart = { frame: g.renderer.info.render.frame, simTime: g.simTime, origin: performance.timeOrigin };
  if (seconds !== undefined) return g.waitSim(seconds);
  return g.simTime;
}

// Na pomalém stroji se dav peče minuty: čekat, dokud přibývá, a skončit, až se `stallMs` a aspoň
// 30 snímků nic nezmění (stroj, který za tu dobu skoro nekreslil, ještě nestojí).
// Běží ve stránce. První vzorek patří do stejného časového limitu jako čekání na dokončení fronty.
export function crowdSettled(stallMs) {
  const g = window.game;
  window.__crowdStart ??= { frame: g.renderer.info.render.frame, simTime: g.simTime, origin: performance.timeOrigin };
  if (g.attractions.newYear.crowdsBuilt) return 'built';
  const crowd = g.attractions.newYear.crowd, now = performance.now();
  const key = crowd ? `${crowd.queue.length}/${crowd.variant.size}` : '';
  const frame = g.renderer.info.render.frame;
  if (window.__crowdProgress?.key !== key) window.__crowdProgress = { key, at: now, frame };
  const last = window.__crowdProgress;
  return now - last.at > stallMs && frame - last.frame >= 30 ? 'stalled' : false;
}

export function waitState(includeCrowd) {
  const g = window.game, start = includeCrowd ? window.__crowdStart : window.__waitStart;
  const sameDocument = start?.origin === performance.timeOrigin;
  const crowd = includeCrowd && g?.attractions?.newYear?.crowd;
  // Při změně oblečení mohou být některé již známé varianty znovu ve frontě.
  const remaining = crowd ? new Set(crowd.queue) : null;
  const total = crowd ? new Set([...crowd.variant.keys(), ...remaining]).size : null;
  const frame = g?.renderer.info.render.frame;
  return {
    sameDocument, visibility: document.visibilityState, contextLost: g?.renderer.getContext().isContextLost(),
    simStart: start?.simTime, simTime: g?.simTime, paused: g?.paused,
    pauseMenu: g?.pauseMenu.open, photoMode: g?.photoMode.active, settings: g?.settingsMenu.open, look: g?.lookMenu.open,
    frame, rendered: sameDocument ? frame - start.frame : null,
    lastFrameMs: g?.telemetry.frames.dts.at(-1), sinceFrameMs: g ? performance.now() - g.lastFrameAt : null,
    crowd: includeCrowd ? (crowd ? { done: total - remaining.size, total, queued: crowd.queue.length } : null) : undefined,
  };
}

export async function reportWaitFailure(page, label, since, error, includeCrowd = false) {
  console.error(`${label} po ${Math.round(performance.now() - since)} ms`, error);
  // Zaseknutá stránka nesmí zadržet původní chybu. Časovač běží v Node.
  let timer;
  try {
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Stránka neodpověděla do 1 s')), 1000);
    });
    console.error(label, await Promise.race([page.evaluate(waitState, includeCrowd), limit]));
  } catch (diagnosticError) {
    console.error('Stav stránky nelze přečíst', diagnosticError);
  } finally {
    clearTimeout(timer);
  }
}
