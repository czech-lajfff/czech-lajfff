// Jedna zpráva na část Vitestu. Do výstupu Actions patří jen cesty a počty.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

const part = process.argv[2];
if (/^[1-4]$/.test(part)) {
  const report = JSON.parse(readFileSync('vitest.json', 'utf8'));
  const files = report.testResults.map(test => [relative(process.cwd(), test.name), test.assertionResults.length]);
  const data = gzipSync(JSON.stringify(files)).toString('base64');
  appendFileSync(process.env.GITHUB_OUTPUT, 'part' + part + '=' + data + '\n');
} else if (part === 'check') {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 16 << 20 });
  const expected = new Set(tracked.split('\0').filter(name => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(name)));
  const total = expected.size;
  let count = 0;
  for (let i = 1; i <= 4; i++) {
    const data = process.env['PART' + i];
    if (!data) throw new Error('Missing test shard ' + i);
    const files = JSON.parse(gunzipSync(Buffer.from(data, 'base64'), { maxOutputLength: 4 << 20 }));
    if (!Array.isArray(files) || !files.length) throw new Error('Empty test shard ' + i);
    for (const [file, tests] of files) {
      if (!expected.delete(file)) throw new Error('Duplicate or unexpected test file in shard ' + i);
      if (!Number.isSafeInteger(tests) || tests < 1) throw new Error('Invalid test count in shard ' + i);
      count += tests;
    }
  }
  if (expected.size) throw new Error('Missing test files: ' + expected.size);
  console.log(total + ' files, ' + count + ' tests across four shards.');
} else throw new Error('Expected shard number or check');
