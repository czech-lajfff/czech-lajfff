import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

const item = (id, file, revision, date, bytes, sha256) => ({
  id, file, revision, date, bytes, sha256, url: `https://www.arcgis.com/sharing/rest/content/items/${id}/data`,
});
export const SOURCES = {
  buildings: item('bd7430489e404729b49b1f549fc3a323', 'BD3_Prah_7-1_shp.zip', '2020-07-17', '2023-11-20', 120245371,
    '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f'),
  bridges: item('622e66a29f3d459a8dbc57939954db8c', 'mosty_shp.zip', '2020-03-10', '2023-10-17', 1739867,
    'c0ba787f95c445af95447f0841cb6b13f81c98f759d4fb58e44aa59c95d99f97'),
};
export const LICENSE = 'CC BY 4.0';
export const ATTRIBUTION = 'datový podklad © IPR Praha';
export const USER_AGENT = 'osm-snapshot-fetch/1.0';

export function rawDirectory(raw) {
  if (!raw || !isAbsolute(raw)) throw new Error('Zadejte absolutní cestu --raw=/…/data-raw hlavního checkoutu.');
  return join(resolve(raw), 'ipr-3d');
}

export async function fileDigest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { bytes: (await stat(file)).size, sha256: hash.digest('hex') };
}

export const json = (value) => JSON.stringify(value, null, 2) + '\n';
