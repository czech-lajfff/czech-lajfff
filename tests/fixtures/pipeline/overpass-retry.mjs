// Žádná síť ani čekání: první zrcadlo vrátí neúplné HTTP 200, druhé úplný snímek.
let attempts = 0;
globalThis.fetch = async () => {
  const elements = [{ type: 'node', id: ++attempts }];
  return Response.json(attempts === 1 ? { elements, remark: 'timeout' } : { elements });
};
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay, ...args) => timer(fn, delay < 200_000 ? 0 : delay, ...args);
