import { expect, it } from 'vitest';
import { autoBlocked } from '../auto/autoReturn';
import type { SaveData } from '../save/Save';
import { createCustodyCase, EMPTY_CUSTODY_STATE } from './custodyLogic';

it('samostatný život nepustí člověka z cely ani z vězení', () => {
  const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, EMPTY_CUSTODY_STATE, 1_800_000_000_000);
  expect(autoBlocked({ law: { ...EMPTY_CUSTODY_STATE, active } } as SaveData)).toBe(true);
  expect(autoBlocked({ law: EMPTY_CUSTODY_STATE } as SaveData)).toBe(false);
  expect(autoBlocked({} as SaveData)).toBe(false);
});
