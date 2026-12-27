// Trať lanovky na skutečném terénu složená stejně jako ve hře (Transit.digFunicularCut a funicularStations): povrch pod kolejí a stanice.
import { readFileSync } from 'node:fs';
import { decodeTerrain } from '../../../src/data/worldCodec.mjs';
import { Polyline } from '../../../src/core/util';
import { sampleHeight } from '../../../src/world/heightfield';
import { terrainSurface } from '../../../src/roads/roadGeometry';
import { FunicularCut } from '../../../src/transit/funicularCut';
import { FunicularProfile } from '../../../src/transit/funicularProfile';
import { FunicularBridge, platformSpan } from '../../../src/transit/funicularBridge';
import { FUNICULAR_DOCK, funicularCentre } from '../../../src/transit/funicularDutyLogic';
import { HALLS } from '../../../src/transit/funicularHalls';
import { FunicularPlatform, funicularPose, PLATFORM_SIDES, PLATFORM_SITES, platformGround } from '../../../src/transit/funicularPlatforms';
import { funicularShape, PetrinCut } from '../../../src/transit/petrinCutBanks';

export interface Variant { shape: number[]; stops: { name: string; x: number; z: number; s: number }[] }
export const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
export const raw = (x: number, z: number): number => sampleHeight(terrain, x, z);
export const drawn = (x: number, z: number): number => Math.max(raw(x, z), terrainSurface(terrain, x, z));
export const variants = (JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as { routes: { mode: string; variants: Variant[] }[] }).routes.find((r) => r.mode === 'funicular')!.variants;
export const up = variants.find((v) => v.stops[0].name === 'Újezd')!;
export const track = new Polyline(funicularShape(up.shape));
export const low = new FunicularCut(track, 1.75, raw), profile = new FunicularProfile(track, drawn), upper = new PetrinCut(drawn);
/** povrch pod kolejí (`Transit.funicularGround`) */
export const ground = (x: number, z: number): number => { const y = profile.surface(x, z, drawn(x, z)); return low.surface(x, z, upper.surface(x, z, y)); };
export const at = (s: number, u: number): [number, number] => { const [x, z, h] = track.sample(s); return [x + Math.cos(h) * u, z - Math.sin(h) * u]; };

export const stations = new Map<string, { pose: ReturnType<typeof funicularPose>; sides: FunicularPlatform[] }>();
for (const v of variants) {
  const line = new Polyline(funicularShape(v.shape)), uphill = v === up;
  v.stops.forEach((st, i) => {
    if (!i || stations.has(st.name)) return;
    const [x, z, h] = line.sample(funicularCentre(st.s, line.length, 6, FUNICULAR_DOCK[v.stops.at(-1)!.name])), pose = funicularPose(ground, x, z, uphill ? h + Math.PI : h);
    const foot = st.name === 'Újezd' ? ground : platformGround(st.name, pose, ground, drawn);
    stations.set(st.name, { pose, sides: PLATFORM_SIDES[st.name].map((s) => new FunicularPlatform(pose, s, foot, HALLS[st.name]?.platform ?? HALLS[st.name]?.d, PLATFORM_SITES[st.name])) });
  });
}
export const bridge = new FunicularBridge(drawn, platformSpan(stations.get('Nebozízek')!.sides[0].ends()));
