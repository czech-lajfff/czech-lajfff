import { describe, expect, it } from 'vitest';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';
import { ARCHETYPES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { isHivis } from '../../src/people/ultra/ultraGearLook';
import { sportLook } from '../../src/sports/sportWear';

describe('oblečení soupeře', () => {
  it('v teple tričko, kraťasy a tenisky, v chladu dlouhý rukáv a tepláky, člověk zůstává stejný', () => {
    const warm = sportLook(34, { temp: 24 }), cold = sportLook(34, { temp: 3, month: 12 });
    const worn = (o: typeof warm) => ultraOutfit(o.arch!, undefined, o.palette!, false, o.detail?.wear).garments;
    expect(worn(warm)).toEqual(['tee', 'shorts', 'shoes']);
    expect(worn(cold)).toEqual(['jacket', 'jeans', 'shoes']); // střih bundy a kalhot, látku určuje `wear`
    for (const o of [warm, cold]) { expect(o.detail?.wear).toMatchObject({ shoes: 'sneaker', trousers: 'chino', head: null, bag: null }); expect(isHivis(o.palette![PART.TOP])).toBe(false); }
    expect([warm.detail!.wear!.fabric, cold.detail!.wear!.fabric]).toEqual(['cotton', 'knit']);
    expect(cold.detail!.wear!.closed).toBe(true); // mikina zapnutá na zip
    expect(ARCHETYPES[cold.arch!].body).toBe(ARCHETYPES[warm.arch!].body);
    for (const part of [PART.SKIN, PART.HAIR, PART.TOP, PART.BOTTOM]) expect(cold.palette![part]).toBe(warm.palette![part]);
  });
});
