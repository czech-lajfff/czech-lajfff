export const ALWAYS: string[];
export const RULES: [RegExp, string[]][];
export function selectTests(files: string[]): string[];
export function changedFiles(base?: string): string[];
