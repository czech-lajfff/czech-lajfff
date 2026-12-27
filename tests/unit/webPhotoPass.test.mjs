import { expect, it } from 'vitest';
import web from '../../web/texty/en.mjs';
import { en } from '../../src/i18n/strings/ui';

it('anglický web používá název fotopasu z telefonu jako celé slovo', () => {
  expect(web.pamatky.text).toMatch(new RegExp(`\\b${en['phone.app.photos']}\\b`, 'i'));
});

it('anglický web ukazuje, kde v telefonu otevřít výlet', () => {
  expect(web.prace.text).toContain(`open ${en['phone.app.trip']} on your phone`);
});
