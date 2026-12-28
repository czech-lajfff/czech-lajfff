import { describe, expect, it } from 'vitest';
import { ARCHETYPES, cutParts } from '../../src/people/archetypes';
import { costumeHeads } from '../../src/people/festive';
import { generatePerson } from '../../src/people/generator';
import { figureGeometries, PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PART } from '../../src/people/rig';

const costumes = ARCHETYPES.map((a, i) => [a, i] as const).filter(([a]) => cutParts(a.cut).tall).map(([, i]) => i);
const plain = generatePerson(1, { temp: 14 });
/** vrcholy, které jednoduchá postava právě kreslí */
const drawn = (people: PeopleRenderer, id: number) => people.mesh.getGeometryRangeAt(people.mesh.getGeometryIdAt(id))!.vertexCount;

describe('masky jednoduchých postav', () => {
  it.each([false, true])('přibudou do dávky až s prvním člověkem v masce (bez multi_draw %s)', (fewerGeometries) => {
    const people = new PeopleRenderer({ capacity: 64, fewerGeometries }), used = () => people.mesh.geometry.getAttribute('position').count - people.mesh.unusedVertexCount;
    const start = used();
    people.add({ ...plain, arch: 0 }, 0, 0, -5);
    expect(used(), 'běžný člověk nic nepřidá, pokud má účes svého těla').toBeLessThan(start + 3000);
    for (const arch of costumes) {
      const before = used(), id = people.add({ ...plain, arch }, 0, 0, -5);
      expect(used(), `maska ${arch}`).toBeGreaterThan(before);
      // nová postava začíná v LOD2; bez multi_draw ho sdílí s běžným archetypem
      if (!fewerGeometries) expect(drawn(people, id)).toBe(figureGeometries()[arch][2].getAttribute('position').count);
      expect(drawn(people, id)).toBeGreaterThan(0);
      const again = used();
      people.add({ ...plain, arch }, 0, 0, -5);
      expect(used(), 'druhý v téže masce nic nepřidá').toBe(again);
    }
    people.dispose();
  });

  it.each([false, true])('zůstanou správné po zapnutí a vypnutí Ultra (bez multi_draw %s)', (fewerGeometries) => {
    const people = new PeopleRenderer({ capacity: 64, fewerGeometries }), ultra = (on: boolean) => (people as unknown as { setRoundCaps(on: boolean): void }).setRoundCaps(on);
    const early = people.add({ ...plain, arch: costumes[0] }, 0, 0, -5), before = drawn(people, early);
    ultra(true);
    const late = people.add({ ...plain, arch: costumes[1] }, 0, 0, -5), round = [drawn(people, early), drawn(people, late)];
    expect(Math.min(...round)).toBeGreaterThan(0);
    ultra(false);
    expect(drawn(people, early), 'po vypnutí zase stejná síť').toBe(before);
    expect(drawn(people, late)).toBeGreaterThan(0);
    const used = people.mesh.unusedVertexCount;
    ultra(true);
    expect([drawn(people, early), drawn(people, late)]).toEqual(round);
    expect(people.mesh.unusedVertexCount, 'druhé zapnutí nic nestaví').toBe(used);
    people.dispose();
  });

  it('v den masek se chystají po jedné, takže první člověk v masce už nic nestaví', () => {
    const people = new PeopleRenderer({ capacity: 64 }), used = () => people.mesh.geometry.getAttribute('position').count - people.mesh.unusedVertexCount;
    expect(people.prepareCostume(costumeHeads(12, 4)), 'jiný den nic').toBe(false);
    for (const [month, day] of [[12, 5], [4, 30]]) {
      const heads = costumeHeads(month, day), wanted = ARCHETYPES.map((a, i) => [a, i] as const).filter(([a]) => heads.includes(cutParts(a.cut).tall!));
      expect(wanted.length).toBeGreaterThan(0);
      for (let k = 0; k < wanted.length; k++) expect(people.prepareCostume(heads)).toBe(true);
      expect(people.prepareCostume(heads)).toBe(false);
      const before = used();
      // bez vlasů, ať se nepočítá účesová varianta (ta se za běhu staví u kohokoli)
      const bald = plain.palette.slice(); bald[PART.HAIR] = bald[PART.SKIN];
      for (const [, arch] of wanted) people.add({ ...plain, arch, palette: bald }, 0, 0, -5);
      expect(used()).toBe(before);
    }
    people.dispose();
  });
});
