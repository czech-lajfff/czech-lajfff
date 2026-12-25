import { afterEach, expect, it, vi } from 'vitest';
import { liveDataAllowed } from '../../src/settings/device';

afterEach(() => vi.unstubAllGlobals());

it.each([
  { webdriver: true, vychozi: false },
  { webdriver: false, vychozi: true },
])('živé počasí: výchozí režim a výslovná volba (webdriver=$webdriver)', ({ webdriver, vychozi }) => {
  vi.stubGlobal('navigator', { webdriver });
  expect(liveDataAllowed('')).toBe(vychozi);
  expect(liveDataAllowed('?weather=real')).toBe(true);
  expect(liveDataAllowed('?weather=climate')).toBe(false);
});
