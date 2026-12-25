// Startovní číslo běžce na hrudi. Kreslí ho shader oděvu v klidové póze, takže nepřidá trojúhelník ani volání:
// jednoduchá postava má jen bílou plochu (příznak v paletě), podrobná v Ultra i číslice (`ultra/ultraBib.ts`).

/** polovina šířky a výšky (m) */
export const BIB_HALF = [0.1, 0.08] as const;
/** střed nad zemí u jednoduché postavy (m, před měřítkem); dospělá těla se v něm liší nejvýš o 4 cm */
export const BIB_Y = 1.17;

/** Barva svršku v paletě s příznakem čísla: záporná hodnota. Barvy jsou 24bitové, float32 je uloží přesně. */
export const withBib = (color: number): number => -color - 1;
/** tílko: záporná barva kůže obarví kůží i horní díl rukávu (`inject` v PeopleRenderer.ts) */
export const withBareShoulders = withBib;
export const plainColor = (value: number): number => (value < 0 ? -value - 1 : value);

/** číslice zleva; startovní čísla mají nejvýš pět míst */
export function bibDigits(n: number): number[] {
  return [...String(Math.min(99_999, Math.max(1, Math.floor(n))))].map(Number);
}
