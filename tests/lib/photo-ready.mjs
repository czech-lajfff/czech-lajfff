// Po startu ve městě. Ruční smyčka předá např. step: () => page.evaluate(() => window.frame()).
// Krátké dávky nechají mezi kroky prohlížeč převzít zprávy workeru.
export async function waitForPhotoReady(page, { step, timeoutMs = 120_000, radius } = {}) {
  let missing = ['odpověď stránky'], timer, expired = false;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error(`Snímek není připraven ani po ${timeoutMs} ms. Chybí ${missing.join(', ')}.`));
    }, timeoutMs);
  });
  const wait = async () => {
    while (!expired) {
      missing = await page.evaluate(r => {
        const { world, terrain, player } = window.game;
        const { x, z } = player.pos;
        const area = world.measurementStatus(x, z, r ?? world.loadRadius);
        const left = [];
        if (!world.lodDone) left.push(world.lodFailed ? 'přehled domů (chyba načítání)' : 'přehled domů');
        if (!(terrain.uniforms.uOverview.value.image.width > 1)) left.push('přehled země');
        if (terrain.uploading) left.push('dokončení přenosu terénu');
        if (area.missing.length) left.push('dlaždice ' + area.missing.join(' '));
        if (area.placeholders.length) left.push('data místo náhrad ' + area.placeholders.join(' '));
        if (area.pendingApply) left.push('instalace dlaždic (' + area.pendingApply + ')');
        return left;
      }, radius);
      if (expired || !missing.length) return;
      await step?.();
      if (!expired) await page.waitForTimeout(step ? 5 : 50);
    }
  };
  try { await Promise.race([wait(), timeout]); }
  finally { clearTimeout(timer); }
}
