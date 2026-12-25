type BridgeTile = { tx: number; tz: number; slots: number[] };
type EncodedTile = BridgeTile & { file: string; bytes: Uint8Array; vertices: number; triangles: number };
type ObjectLink = { slot: number; id: number };
type BridgeLink = { slot: number; ids: number[] };
type CatalogTile = { file: string; slots: number[]; bytes: number; sha256: string; vertices: number; triangles: number };

export function iprBuildingFile(tx: number, tz: number, bridgeTiles: readonly BridgeTile[]): string;
export function iprTileRecord<T extends { file: string }>(tiles: readonly T[], file: string): T | null;
export function joinIprTiles(buildings: EncodedTile[], bridges: EncodedTile[], bridgeTiles: BridgeTile[]): EncodedTile[];
export function validateIprFiles(input: {
  approved: Record<string, (ObjectLink & { iprId?: number; secondIprId?: number })[]>;
  bridgeTiles: BridgeTile[];
  bridges: (BridgeLink & { iprId: number })[];
  files: EncodedTile[];
  manifest: { objects: ObjectLink[]; tiles: CatalogTile[]; terrainSha256: string };
  links: { buildings: ObjectLink[]; bridges: BridgeLink[]; sources: Record<string, string> };
  world: Record<string, Uint8Array>;
  digest: (bytes: Uint8Array) => string;
  objectParts?: Map<number, number[]>;
}): void;
