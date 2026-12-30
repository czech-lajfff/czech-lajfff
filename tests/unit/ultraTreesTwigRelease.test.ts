import { describe, expect, it, vi } from 'vitest';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { buildKind, type KindMeshes, type TreeMeshData } from '../../src/world/ultra/green/treeMesh';
import { UltraTrees, type UltraTreesContext } from '../../src/world/ultra/green/UltraTrees';

type KindEntry = { wood: number[][]; twig: TreeMeshData[][] | null; leafy: number[][] | null; bare: number[][] | null };
type PrivateTrees = {
  kinds: Map<number, KindEntry>;
  twigs: { mesh: { setGeometrySize: (...a: number[]) => void } };
  bare: { mesh: { setGeometrySize: (...a: number[]) => void } };
  receive: (m: KindMeshes) => void;
  twig: (model: KindEntry, bare: boolean) => number[][];
};

function makeTrees() {
  const rings = { group: { add() {} }, detail: null as unknown, reach: 100, refresh: vi.fn() };
  const trees = new UltraTrees({
    rings,
    camera: {} as UltraTreesContext['camera'],
    air: () => ({ temp: 10, fog: 0 }),
    beds: { areas: [] } as unknown as UltraTreesContext['beds'],
  } as unknown as UltraTreesContext);
  return { trees, priv: trees as unknown as PrivateTrees };
}

describe('uvolnění zdroje větviček v UltraTrees', () => {
  it('drží zdroj po jedné variantě, uvolní ho až po obou a opakované volání twig() vrací totéž', () => {
    const { priv } = makeTrees();
    const lipa = buildKind('lipa');
    priv.receive(lipa);
    const model = priv.kinds.get(TREE_KINDS.indexOf('lipa'))!;
    expect(model.twig).toBe(lipa.twig);

    const leafy1 = priv.twig(model, false);
    expect(model.leafy).toBe(leafy1);
    expect(model.bare).toBeNull();
    expect(model.twig).toBe(lipa.twig);
    expect(priv.twig(model, false)).toBe(leafy1);

    const bare1 = priv.twig(model, true);
    expect(model.bare).toBe(bare1);
    expect(model.twig).toBeNull();
    expect(priv.twig(model, false)).toBe(leafy1);
    expect(priv.twig(model, true)).toBe(bare1);
  });

  it('funguje stejně i při opačném pořadí (nejdřív holé, pak olistěné)', () => {
    const { priv } = makeTrees();
    const javor = buildKind('javor');
    priv.receive(javor);
    const model = priv.kinds.get(TREE_KINDS.indexOf('javor'))!;

    const bare = priv.twig(model, true);
    expect(model.twig).toBe(javor.twig);
    expect(model.leafy).toBeNull();
    expect(priv.twig(model, true)).toBe(bare);

    const leafy = priv.twig(model, false);
    expect(model.twig).toBeNull();
    expect(priv.twig(model, false)).toBe(leafy);
    expect(priv.twig(model, true)).toBe(bare);
  });

  it('při vypnutí a znovu zapnutí (uninstall/install) nesahá na uvolněný zdroj a neúplný druh dál doplní', () => {
    const { trees, priv } = makeTrees();
    const lipa = buildKind('lipa'), dub = buildKind('dub');
    priv.receive(lipa);
    priv.receive(dub);
    const mLipa = priv.kinds.get(TREE_KINDS.indexOf('lipa'))!;
    const mDub = priv.kinds.get(TREE_KINDS.indexOf('dub'))!;

    const lipaLeafy = priv.twig(mLipa, false), lipaBare = priv.twig(mLipa, true);
    const dubLeafy = priv.twig(mDub, false);
    expect(mLipa.twig).toBeNull();
    expect(mDub.twig).toBe(dub.twig);

    trees.uninstall();
    trees.install();

    expect(priv.twig(mLipa, false)).toBe(lipaLeafy);
    expect(priv.twig(mLipa, true)).toBe(lipaBare);
    const dubBare = priv.twig(mDub, true);
    expect(mDub.twig).toBeNull();
    expect(priv.twig(mDub, false)).toBe(dubLeafy);
    expect(priv.twig(mDub, true)).toBe(dubBare);
  });
});
