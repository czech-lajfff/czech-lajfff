// Hodnota --trees obsahuje vlastní rovnítka mezi názvem a adresou i uvnitř URL.
export function marathonTrees(args) {
  const values = args.find((v) => v.startsWith('--trees='))?.slice(8) ?? '';
  return values.split(',').filter(Boolean).map((pair) => {
    const i = pair.indexOf('=');
    if (i <= 0 || i === pair.length - 1) throw Error('Neplatná dvojice jméno=URL: ' + pair);
    return [pair.slice(0, i), pair.slice(i + 1)];
  });
}
