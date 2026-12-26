// Jen pro podřízené procesy offline testů. Chybějící fetch odhalí pokus o stažení.
delete globalThis.fetch;
