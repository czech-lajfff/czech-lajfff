import { dataPath } from './dataPath';

export interface ServiceSite {
  id: string;
  kind: 'hospital' | 'ambulance' | 'fire' | 'police';
  door: [number, number]; // x, z v lokálních metrech
  doorSource: "osm" | "manual" | "estimate";
  drive: { edge: number; s: number; x: number; z: number };
}
export interface ServicesData { version: 1; sites: ServiceSite[] }

/** Volitelná vrstva misí; bez volání z konzole nezatěžuje start ani snímek hry. */
export async function loadServices(): Promise<ServicesData | null> {
  const res = await fetch(dataPath + 'services.json');
  if (res.status === 404 || (res.ok && res.headers.get('content-type')?.includes('text/html'))) return null;
  if (!res.ok) throw new Error('Služby: HTTP ' + res.status);
  const data = await res.json();
  if (data.version !== 1 || !Array.isArray(data.sites)) throw new Error('Neznámý formát služeb');
  return data;
}
