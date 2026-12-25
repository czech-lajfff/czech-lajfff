import tiles from './iprBridgeTiles.json';
import { prepareHlavkuvSurvey, type HlavkuvSurvey } from '../world/hlavkuvProfile';
import { decodeIprTile, iprDigest, readIprFile, readIprJson } from './ipr3d';
import { unpackIprFile } from './iprPack.mjs';
import { IPR3_QUANTIZATION, IPR3_VERSION } from './ipr3dCodec.mjs';
import { tileFile, unpackWorld } from './worldCodec.mjs';

type BridgeManifest = {
  version: number; waterLevelAsl: number; terrainSha256: string; horizontalEpsg: number; verticalEpsg: number;
  unitsPerMeter: number; objects: { slot: number; id: number }[];
  tiles: { file?: string; slots?: number[]; bytes?: number; sha256?: string }[];
};

/** Zaměřené podpěry a podhled vyžadují obě dlaždice a odpovídající verzi světa. */
export async function loadHlavkuvIpr(base: string, datum: number, terrainSha: string | null, baseBytes: ArrayBuffer): Promise<HlavkuvSurvey | null> {
  if (!terrainSha) return null;
  try {
    // Stejné čtení a lhůty jako katalogy oddílů ve workeru.
    const [manifest, links, baseSha] = await Promise.all([
      readIprJson(base, 'manifest.json') as Promise<BridgeManifest>,
      readIprJson(base, 'osm-links.json') as Promise<{ version?: number; sources?: Record<string, string> }>,
      unpackWorld(baseBytes).then(iprDigest),
    ]);
    if (!baseSha || links.version !== 1 || links.sources?.['world/base.bin'] !== baseSha ||
      manifest.version !== IPR3_VERSION || manifest.waterLevelAsl !== datum || manifest.terrainSha256 !== terrainSha ||
      manifest.horizontalEpsg !== 5514 || manifest.verticalEpsg !== 5705 || manifest.unitsPerMeter !== IPR3_QUANTIZATION ||
      !manifest.objects.some(o => o.slot === 21 && o.id === 1000515) ||
      !manifest.objects.some(o => o.slot === 22 && o.id === 1000547)) return null;
    const [near, far] = await Promise.all(tiles.map(async ({ tx, tz, slots }) => {
      const file = tileFile(tx, tz);
      const tile = manifest.tiles.find(t => t.file === file);
      if (!tile || !Array.isArray(tile.slots) || tile.slots.length !== slots.length || !slots.every(s => tile.slots!.includes(s))) {
        throw new Error('Doplněk IPR3 neodpovídá Hlávkovu mostu.');
      }
      // Obal IPRZ (iprPack.mjs): délka a SHA-256 v katalogu patří rozbaleným bajtům.
      const bytes = unpackIprFile(await readIprFile(base, file));
      if (bytes.byteLength !== tile.bytes || await iprDigest(bytes) !== tile.sha256) throw new Error('Poškozená dlaždice IPR3.');
      const faces = decodeIprTile(bytes, tx, tz);
      if (faces.size !== slots.length || !slots.every(s => faces.get(s)?.every(f => f.kind === 3))) throw new Error('Neplatné plochy mostu IPR3.');
      return faces;
    }));
    return prepareHlavkuvSurvey(near.get(21)!, [...near.get(22)!, ...far.get(22)!]);
  } catch {
    return null;
  }
}
