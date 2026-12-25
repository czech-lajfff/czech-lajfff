import { chromium } from '@playwright/test';
for (const args of [['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'], ['--enable-gpu', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'], ['--enable-gpu','--ignore-gpu-blocklist']]) {
  try {
    const b = await chromium.launch({ channel: 'chrome', args });
    const p = await b.newPage();
    const r = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return 'no webgl2'; const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; });
    console.log(args.join(' '), '=>', r);
    await b.close();
  } catch (e) { console.log(args.join(' '), 'ERR', e.message.split('\n')[0]); }
}
