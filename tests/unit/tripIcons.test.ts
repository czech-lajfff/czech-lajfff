import { expect, test } from 'vitest';
import { iconParts } from '../../src/ui/icons';

// Telefon emoji mění na ikony a barevný znak bez ikony zahodí: stav kroku Výletu musí mít ikonu vždy.
test('stavy kroků Výletu mají ikonu', () => {
  for (const mark of ['✅', '👉', '⬜']) expect(iconParts(`${mark} krok`)[0].icon).toBeTruthy();
});
