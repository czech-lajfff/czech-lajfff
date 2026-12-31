// Dlouhé čekání na simulaci bez kreslení. Softwarové WebGL na runneru dělá jen pár snímků za sekundu a krok
// simulace je na snímek omezený, takže kreslení samo natahuje jízdu několikrát. Na snímek obrazovky ani kontrolu
// obrazu se čekat takhle nesmí.
export async function withoutRendering(page, work) {
  await page.evaluate(() => {
    const view = window.game.view;
    window.__render ??= view.render;
    view.render = () => {};
  });
  try {
    return await work();
  } finally {
    await page.evaluate(() => { window.game.view.render = window.__render; delete window.__render; });
  }
}
