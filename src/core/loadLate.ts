/** Production entry chunks retry with a fresh URL (vite.config.ts). */
export async function loadLate<T>(load: () => Promise<T>): Promise<T> {
  if (import.meta.env.PROD) return load();
  try {
    return await load();
  } catch {
    return load();
  }
}
