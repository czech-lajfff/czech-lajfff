/** Dělení stabilního seznamu do deterministických, vzájemně disjunktních oddílů. */
export function partitionRoundRobin(items, count) {
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Počet oddílů musí být kladné celé číslo.');
  return Array.from({ length: count }, (_, shard) => items.filter((_, index) => index % count === shard));
}
