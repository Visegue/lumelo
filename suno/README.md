# Suno i Lumelo

Lokalt anslutningstest för Node.js 24. Servern körs separat från spelaren och ingår inte i Vercels statiska bygge.

```sh
node --use-env-proxy --use-system-ca suno/server.mjs
```

1. Öppna [Lumelo · Suno](http://127.0.0.1:8174/) på samma dator.
2. Välj **Anslut Suno**. Kontrollera att du loggar in hos Suno och godkänn biblioteksläsning och nedladdning om du vill fortsätta.
3. Välj **Kontrollera MP3** vid en låt. Testet frågar om nedladdningsbehörighet. Det hämtar ingen ljudfil och bekräftar aldrig en kredit.
4. Välj **Koppla från**. Stoppa servern med Ctrl+C.

## Avgränsning

- Första starten registrerar en publik OAuth-klient hos Suno. Bara klientens id sparas i den ignorerade filen `.env.suno-local`. Ett befintligt id kan anges via `SUNO_CLIENT_ID`. Returadressen är `http://127.0.0.1:8174/callback`.
- OAuth använder PKCE och engångsvärde för `state`. Behörigheterna är `library:read` och `download`. Servern håller token och aktuell sida i minnet i högst 15 minuter. Vid frånkoppling försöker servern återkalla token.
- Sunos MCP-server levererar biblioteket via `library-list`. Testet visar bara titlar. Om verktyget `audio-download` saknar en bekräftelseflagga med standardvärdet `false` stängs kontrollen av.
- Aktuell MP3-kontroll skickar `confirm: false` och visar resultatet. Eventuella fillänkar kasseras. Låtar importeras ännu inte till spelaren.

Kör `node --test suno/*.test.mjs` för att testa utan konto, nätverksanrop till Suno eller krediter.
