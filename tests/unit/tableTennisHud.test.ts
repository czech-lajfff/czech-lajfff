import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('na telefonu na výšku schová při stolním tenisu údaje, které by zakryly soupeře', () => {
  const css = readFileSync('src/ui/hud.css', 'utf8');
  expect(css).toMatch(
    /@media \(max-width: 600px\) and \(min-height: 501px\) \{\s*body\.touch:has\(#touch\[data-ctx=table-tennis\]\) #hud #hud-vitals \{ display: none; \}/,
  );
});
