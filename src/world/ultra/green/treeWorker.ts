// Stromy Ultra mimo hlavní vlákno: atlas větviček a geometrie druhů, které hra právě potřebuje.
import type { TreeKind } from '../../treeKinds';
import { buildKind, type KindMeshes } from './treeMesh';
import { drawTwigAtlas, type TwigAtlas } from './twigAtlas';

export type TreeJob = { t: 'atlas' } | { t: 'kind'; kind: TreeKind };
export type TreeResult = { t: 'atlas'; atlas: TwigAtlas } | { t: 'kind'; meshes: KindMeshes };

const post = (m: TreeResult, transfer: ArrayBufferLike[]): void => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer as Transferable[]);

self.onmessage = (e: MessageEvent<TreeJob>) => {
  const job = e.data;
  if (job.t === 'atlas') {
    const atlas = drawTwigAtlas();
    post({ t: 'atlas', atlas }, [...atlas.wood, ...atlas.leaf].map((d) => d.buffer));
  } else {
    const meshes = buildKind(job.kind);
    post({ t: 'kind', meshes }, [...meshes.wood, ...meshes.twig].flat().flatMap((m) => [m.position, m.normal, m.uv, m.tree, m.index].map((a) => a.buffer)));
  }
};
