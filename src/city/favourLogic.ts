/** Krátká procházka v okolí náměstí; metry ani rychlost se v reálném čase nepřepočítávají. */
export function guideAvailable(seed: number, metres: number): boolean {
  return seed % 7 === 1 && metres >= 25 && metres <= 250;
}
export function escortStatus(gap: number, destination: number, playerDestination: number) {
  if (gap > 35) return 'lost';
  return destination < 9 && playerDestination < 9 ? 'arrived' : 'walking';
}
export function followStep(gap: number, speed: number, dt: number) {
  return Math.min(Math.max(0, gap - 1.6), speed * dt);
}
export function lightClothes(rgb: number) {
  return .299 * (rgb >> 16) + .587 * ((rgb >> 8) & 255) + .114 * (rgb & 255) >= 128;
}

/** Za nález odpovídá jen majitel nebo podatelna; jiný chodec nesmí nález převzít. */
export function recipient(ownerDistance: number, visible: boolean, stationDistance: number, heightAboveStreet: number) {
  if (stationDistance < 12 && Math.abs(heightAboveStreet) < 3) return 'police';
  if (ownerDistance < 3 && visible) return 'owner';
  return null;
}
