export interface IprBuildingRow {
  slot: number;
  id: number;
  iprId?: number;
  secondIprId?: number;
  secondOsmId?: number;
}

export type IprBuildingRegistry = Readonly<Record<string, readonly IprBuildingRow[] | undefined>>;

export function packIprRegistry(registry: IprBuildingRegistry): string;
export function unpackIprRegistry(b64: string): IprBuildingRegistry;
