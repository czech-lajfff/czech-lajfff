/**
 * Čekání bez kreslení města: při softwarovém vykreslení trvá snímek Ultra několik sekund, simulace a načítání dlaždic
 * by na něj zbytečně čekaly. Pomocné průchody (mapy lamp, následné zpracování) běží dál.
 * V prohlížeči pak `__quiet = true` vypne hlavní scénu a `await __shot()` ji zapne, počká na pár hotových snímků a smyčku
 * zastaví, aby prohlížeč stihl snímek obrazovky; `__resume()` ji zase pustí.
 */
export async function installQuiet(page) {
  await page.evaluate(() => {
    const g = window.game, r = g.renderer, draw = r.render.bind(r);
    window.__quiet = false;
    r.render = (scene, camera) => { if (!window.__quiet || scene !== g.scene) draw(scene, camera); };
    const raf = window.requestAnimationFrame.bind(window), held = [];
    let frozen = false;
    window.requestAnimationFrame = (next) => (frozen ? held.push(next) : raf(next));
    window.__resume = () => { frozen = false; for (const next of held.splice(0)) raf(next); };
    window.__shot = async (frames = 3) => {
      window.__quiet = false;
      for (let i = 0; i < frames; i++) await new Promise((next) => raf(next));
      frozen = true;
      await new Promise((next) => raf(next));
    };
  });
}
