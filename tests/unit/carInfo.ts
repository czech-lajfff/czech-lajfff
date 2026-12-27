/** jeden údaj vrcholu z `aInfo` vozidel Ultra: 0 materiál, 1 svítilna, 2 okno */
export const carInfo = (info: Uint8Array, k: 0 | 1 | 2): Uint8Array => info.filter((_, i) => i % 4 === k);
