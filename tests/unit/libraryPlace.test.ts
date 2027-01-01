import { describe, expect, it } from 'vitest';
import { libraryPlace } from '../../src/data/startPlace.mjs';

describe('3D library place links', () => {
  it.each(['prasna', 'powder'])('resolves the map or model key with unrelated URL options (%s)', key => {
    expect(libraryPlace(new URLSearchParams(`lang=en&place=${key}`))?.id).toBe('prasna');
  });

  it.each(['', 'place=', 'place=tyn', 'place=410,30', 'place=__proto__', 'place=prasna&place=powder'])(
    'ignores absent, unsupported and ambiguous keys (%s)',
    query => expect(libraryPlace(new URLSearchParams(query))).toBeUndefined(),
  );
});
