// Zavaděč podpěr tramvajového vedení: v dev a Vitestu synchronní, v produkčním buildu
// ho plugin ve vite.config.ts nahradí asynchronním načtením kompaktního binárního assetu.
import supportsByTile from './tramSupports.json';

export const initialTramSupports: Record<string, number[]> | null = supportsByTile;

export async function loadTramSupports(): Promise<Record<string, number[]>> {
  return supportsByTile;
}
