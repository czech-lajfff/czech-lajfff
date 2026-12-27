// Hrana textur materiálů Ultra (fasády, země, kámen památek). Auto v úsporném základu je načte poloviční, ušetří tím asi
// 240 MB na grafické kartě. Platí pro textury načtené po nastavení, běžná Ultra má vždy plnou velikost.
export const ULTRA_TEXTURE_PX = 1024, ECONOMY_TEXTURE_PX = 512;
let px = ULTRA_TEXTURE_PX;
export const ultraTextureSize = (): number => px;
export function setUltraTextureSize(value: number): void { px = value; }
