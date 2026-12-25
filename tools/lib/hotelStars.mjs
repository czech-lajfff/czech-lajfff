/** Preserve only an unambiguous OSM hotel star rating; ranges are not exact classes. */
export function hotelStars(tags = {}) {
  if (tags.tourism !== 'hotel') return undefined;
  const value = String(tags.stars ?? '').trim();
  return /^[2-5]$/.test(value) ? Number(value) : undefined;
}
