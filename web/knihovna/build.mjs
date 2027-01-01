import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import { readFileSync, copyFileSync } from 'node:fs';

export async function buildModels(output) {
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  const outDir = join(output, 'modely');
  execFileSync(process.execPath, ['node_modules/vite-node/dist/cli.mjs', '--config', 'tools/knihovna/historical.mjs', 'tools/knihovna/export.mjs'], {
    cwd, env: { ...process.env, MODEL_DIR: outDir }, stdio: 'inherit',
  });
  const files = JSON.parse(readFileSync(join(outDir, 'manifest.json')));
  for (const key of new Set(Object.keys(files).map(path => path.split("/")[0]))) {
    copyFileSync(join(cwd, "web/knihovna", key + ".webp"), join(outDir, key, "preview.webp"));
  }
  await build({
    configFile: false, publicDir: false, root: cwd,
    build: { outDir, emptyOutDir: false, modulePreload: false,
      rolldownOptions: { input: 'web/knihovna/start.js', output: { entryFileNames: 'start.js' } } },
  });
  copyFileSync(join(cwd, 'web/knihovna/gallery.css'), join(outDir, 'gallery.css'));
  return files;
}
