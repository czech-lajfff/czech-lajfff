import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('pokračování použije hotový bod jen se stejnou verzí, fyzikou a počtem pokusů', () => {
  const dir = mkdtempSync(join(tmpdir(), 'road-stuck-'));
  const out = join(dir, 'results.json'), report = join(dir, 'report.md');
  const script = fileURLToPath(new URL('../dev/road-stuck.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, '--only=01', '--out=' + out,
    '--report=' + report, ...args], { encoding: 'utf8', timeout: 10_000 });
  try {
    const saved = JSON.stringify({ version: 3, ref: 'A', attempts: 1, carphys: false,
      results: { '01': { summary: 'projelo', runs: [] } } });
    writeFileSync(out, saved);
    for (const [field, args] of [
      ['ref', ['--attempts=1', '--ref=B']],
      ['attempts', ['--attempts=3', '--ref=A']],
      ['carphys', ['--attempts=1', '--ref=A', '--carphys']],
    ]) {
      const result = run(...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Neslučitelné výsledky (' + field + ')');
      expect(result.stderr).toContain('--fresh nebo jiný --out');
      expect(existsSync(report)).toBe(false);
      expect(readFileSync(out, 'utf8')).toBe(saved);
    }
    const resume = run('--attempts=1', '--ref=A');
    expect(resume.status, resume.stderr).toBe(0);
    expect(resume.stdout).toContain('k ověření 0, hotovo 1');
    expect(readFileSync(report, 'utf8')).toContain('Barrandovský most');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 45_000);
