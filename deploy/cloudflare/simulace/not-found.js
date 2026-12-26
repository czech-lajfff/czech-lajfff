// Cloudflare ho volá jen pro cesty, ke kterým neexistuje soubor; soubory posílá sám a zdarma.
// Bez něj by chyba 404 pod /assets/ a /data/<otisk>/ dostala z _headers roční mezipaměť a dlaždice
// chybějící během vydání by v prohlížeči zůstala rozbitá.
export default {
  fetch() {
    return new Response('404 Not Found', {
      status: 404,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
        'Content-Type': 'text/plain; charset=utf-8',
        'Strict-Transport-Security': 'max-age=31536000',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};
