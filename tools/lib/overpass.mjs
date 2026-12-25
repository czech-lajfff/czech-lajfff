import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const queryHash = (query) => createHash('sha256').update(query).digest('hex');

// I HTTP 200 s částí prvků může znamenat přerušený dotaz.
export function completeResult(json) {
  if (json?.remark) throw new Error('Overpass: ' + json.remark);
  if (!Array.isArray(json?.elements)) throw new Error('Overpass: chybí seznam prvků');
  return json;
}

export async function cachedResult(file) {
  try {
    return completeResult(JSON.parse(await readFile(file, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`Neplatná mezipaměť ${file}: ${e.message}`);
    return null;
  }
}
