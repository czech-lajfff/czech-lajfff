import { expect, it } from 'vitest';
import { deckDrive } from '../lib/deckDrive';

it('Jižní spojka a obě mostovky 5. května v obou směrech', () => {
  const { drive, clearance, bridges } = deckDrive(6, 26167827);
  clearance(0, 0, 40, 4.5);
  drive([3492.4, 5227.7, 3470.5, 5260.8, 3463.2, 5270.1], false);
  const common = [3424.2, 5230.5, 3455, 5243.8, 3472.4, 5250.9, 3488.7, 5257.1];
  drive([...common, 3508.4, 5263.9, 3534.4, 5272.2], true);
  drive([...common, 3506.7, 5268.3, 3520.3, 5277.2, 3525.3, 5280.5, 3529.7, 5284.1, 3533.1, 5288.3], true);
  drive([3548, 5264.7, 3535.7, 5261.1, 3516.1, 5254.8, 3502, 5249.9, 3484.8, 5243.7, 3471.1, 5238.2, 3462.3, 5234.6, 3441.2, 5225.6, 3427, 5219.5], true);
  expect(bridges.deckAt(3472.4, 5250.9)).toBeCloseTo(69.62, 1);
}, 30000);
