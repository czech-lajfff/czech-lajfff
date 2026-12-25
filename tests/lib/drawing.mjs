/**
 * Vypne nebo zapne kreslení scény. Softwarové WebGL zvládne kolem jednoho snímku za sekundu a systémy s rozpočtem
 * na snímek (plán hlídky, streaming) by se při čekání jen vlekly; simulace bez kreslení běží plnou rychlostí.
 */
export const setDrawing = (page, on) => page.evaluate(v => new Promise(done => {
  const r = window.game.renderer;
  window.drawScene ??= r.render;
  r.render = v ? window.drawScene : () => {};
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
}), on);
