// Bezpečnostní hlavičky z jediného zdroje, bloku (security-headers) v deploy/Caddyfile.
import { readFileSync } from 'node:fs';

/** @returns {Record<string, string>} */
export function parseSecurityHeaders(caddyfile) {
  const block = /^\(security-headers\) \{\n\theader \{\n([\s\S]*?)\n\t\}\n\}/m.exec(caddyfile)?.[1];
  if (!block) throw new Error('V Caddyfile chybí blok (security-headers).');
  return Object.fromEntries(block.split('\n').map((line) => {
    const m = /^\t\t([A-Za-z-]+) (?:"([^"]+)"|([^"\s]+))$/.exec(line);
    if (!m) throw new Error('Neznámý zápis hlavičky v Caddyfile: ' + line.trim());
    return [m[1], m[2] ?? m[3]];
  }));
}

export const securityHeaders = () => parseSecurityHeaders(readFileSync(new URL('../../deploy/Caddyfile', import.meta.url), 'utf8'));
