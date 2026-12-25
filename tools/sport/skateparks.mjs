// Offline převod odpovědi Overpass (out geom); dotaz a licence viz docs/visuals/skatepark-data.md.
import { readFileSync, writeFileSync } from 'node:fs';
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const sites = raw.elements.flatMap(({type,id,tags:t,lat,lon,geometry,members}) => {
  const sports = (t.sport ?? '').split(';').filter(Boolean);
  if (!(t.leisure === 'skatepark' || (['pitch','sports_centre'].includes(t.leisure) && sports.includes('skateboard')))) return [];
  const paths = type === 'node' ? [[{lat,lon}]] : geometry ? [geometry] : members.map(m=>m.geometry);
  return [{ osm:type+'/'+id, leisure:t.leisure, sports, access:t.access ?? 'unknown', indoor:t.indoor, covered:t.covered,
    fee:t.fee, surface:t.surface, roles:members?.map(m=>m.role), paths:paths.map(p=>p.map(({lat,lon})=>[lat,lon])) }];
});
writeFileSync('src/data/skateparks.json', JSON.stringify({source:'© OpenStreetMap contributors, ODbL 1.0',snapshot:raw.osm3s.timestamp_osm_base,sites}, null, 0)+'\n');
