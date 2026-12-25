import { describe, expect, it } from 'vitest';
import { LANDMARKS, isGameplayTarget } from '../../src/data/landmarks';

describe('Josefov activity targets (#203)', () => {
  it('keeps the cemetery out of rewarded and taxi targets while other sites remain eligible', () => {
    const cemetery = LANDMARKS.find((landmark) => landmark.id === 'stary-zidovsky-hrbitov')!;
    const museum = LANDMARKS.find((landmark) => landmark.id === 'jewish-museum')!;
    expect(isGameplayTarget(cemetery)).toBe(false);
    expect(isGameplayTarget(museum)).toBe(true);
  });
});
