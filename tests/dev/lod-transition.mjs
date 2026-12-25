// Cílená kontrola pro verify:browser: stejné kamery jako pro vizuální A/B,
// navíc ověření obou souběžných masek při přeletu přes přechod dlaždice.
process.argv.push('--only=petrin,air150,air250,air600', '--sweep', '--check-door');
await import('./lod-shots.mjs');
