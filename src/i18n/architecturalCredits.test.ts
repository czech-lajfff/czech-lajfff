import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import { interpolate } from './core';
import { cs, en } from './strings/ui';

describe('architektonické titulky', () => {
  it.each([['cs', cs], ['en', en]] as const)('použijí jeden seznam v jazyce %s', (_lang, dict) => {
    const authors = dict['credits.authors'];
    const phone = dict['phone.credits.body'];
    assert(typeof authors === 'string' && typeof phone === 'string');
    expect(authors.match(/<h3>/g)).toHaveLength(1);
    expect(authors.match(/<li>/g)).toHaveLength(15);
    expect(phone.match(/\{authors\}/g)).toHaveLength(1);
    expect(interpolate(phone, { authors })).toContain(authors);
    const entries = Array.from(authors.matchAll(/<li>([^<]*)<\/li>/g), match => match[1]);
    for (const entry of entries) {
      expect(Object.values(dict).filter(value => typeof value === 'string' && value.includes(entry))).toEqual([authors]);
    }
  });
});
