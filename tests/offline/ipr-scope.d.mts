export function importClosure(entry: string, root?: string): Set<string> | null;
export function checkedSources(entry: string, root?: string): Set<string> | null;
export function needsFullCheck(changed: readonly string[] | null, closure: ReadonlySet<string> | null): boolean;
export function tileScope(entry: string): (index: number) => boolean;
