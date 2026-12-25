/**
 * Dlouhý scénář v Ultra na softwarovém WebGL: mezi snímky se simulace počítá dál, ale obraz se nekreslí.
 * Kvalita scény se nemění a každý snímek vznikne běžným vykreslením.
 */
export async function setBlind(page, blind) {
  await page.evaluate(async (blind) => {
    const g = window.game;
    if (blind) { g.view.render = (_scene, camera) => camera.updateMatrixWorld(); return; }
    delete g.view.render;
    // několik snímků, ať se ustálí stíny a efekty skládané v čase
    for (let i = 0; i < 6; i++) await new Promise((done) => requestAnimationFrame(done));
  }, blind);
}

/** běžně vykreslený snímek; `blind` = po něm zase jen simulace */
export async function fullShot(page, path, blind) {
  if (blind) await setBlind(page, false);
  await page.screenshot({ path, quality: 92, timeout: 240000 });
  if (blind) await setBlind(page, true);
}
