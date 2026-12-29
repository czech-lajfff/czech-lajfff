import { DataArrayTexture, DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { uploadOnce } from '../../src/render/uploadOnce';

describe('uploadOnce', () => {
  it('data drží do nahrání, pak je uvolní a rozměry nechá', () => {
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    t.name = 'povrchy'; t.needsUpdate = true;
    const version = t.version;
    expect(uploadOnce(t)).toBe(t);
    expect(t.image.data).toHaveLength(128);
    t.onUpdate!(t); // volá three.js hned po nahrání
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([4, 4, 2]);
    // druhé nahrání by jinak three.js poslalo jako černou plochu bez hlášení
    expect(() => t.image.data).toThrow('povrchy');
    expect(t.version).toBe(version); // jinak by se nahrávalo znovu, už bez dat
    expect(t.onUpdate).toBeNull();
  });

  it('při nahrávání po vrstvách data neuvolní, dokud sliceUpload platí', () => {
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    t.name = 'vrstvy'; t.userData.sliceUpload = true;
    uploadOnce(t).onUpdate!(t);
    expect(t.image.data).toHaveLength(128);
    t.userData.sliceUpload = false;
    t.onUpdate!(t);
    expect(() => t.image.data).toThrow('vrstvy');
  });

  it('uvolní i ručně dodané úrovně', () => {
    const t = new DataTexture(new Uint8Array(16), 2, 2);
    const levels = [{ data: t.image.data, width: 2, height: 2 }, { data: new Uint8Array(4), width: 1, height: 1 }];
    t.name = 'větvičky'; t.mipmaps = levels as unknown as DataTexture['mipmaps'];
    uploadOnce(t).onUpdate!(t);
    for (const l of levels) expect(() => l.data).toThrow('větvičky');
    expect(levels[0].width).toBe(2);
  });
});
