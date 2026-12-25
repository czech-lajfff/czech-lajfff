import type { ShopOpeningsData } from '../../src/data/shopOpenings';

export function buildOpenings(
  elements: readonly { id: number; type?: string; tags?: Record<string, string | undefined> }[],
  pois: readonly { id: number; k: string }[], skip: ReadonlySet<number>, snapshot: string, readable: (hours: string) => boolean,
): { data: ShopOpeningsData; source: number; tagged: number; unread: string[] };
