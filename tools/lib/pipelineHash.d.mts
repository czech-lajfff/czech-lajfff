interface PipelineHash {
  pipelineHash: string;
  files: number;
}

export const WORLD_SURFACES: string;
export const WORLD_TERRAIN: string;
export function hashPipeline(root: string, entry: string, inputs?: readonly string[]): PipelineHash;
export function worldPipelineHash(inputs?: readonly string[]): PipelineHash;
