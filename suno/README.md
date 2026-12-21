# Suno i Lumelo

Anslutningstest för Node.js 24, separat från spelaren.

## Lokalt

```sh
node --use-env-proxy --use-system-ca suno/server.mjs
```

1. Öppna [Lumelo · Suno](http://127.0.0.1:8174/) på samma dator.
2. Välj **Anslut Suno**. Kontrollera att du loggar in hos Suno och godkänn biblioteksläsning och nedladdning om du vill fortsätta.
3. Välj **Kontrollera MP3** vid en låt. Testet frågar om nedladdningsbehörighet. Det hämtar ingen ljudfil och bekräftar aldrig en kredit.
4. Välj **Koppla från**. Stoppa servern med Ctrl+C.

## Vercel Preview

1. Pusha `feat/suno` och öppna `/api/suno` på grenens förhandsvisning. Behåll Vercels inloggningsskydd.
2. Vid första besöket visar sidan grendomänen med status 503. Kör `node suno/setup-preview.mjs <grendomän>` utan https eller sökväg med Vercel CLI inloggad i `visegue`.
3. Bygg om samma förhandsvisning. Öppna `/api/suno`, anslut Suno och testa låtlistan.

Skriptet verifierar gren och commit, registrerar returadressen hos Suno och sparar `SUNO_PREVIEW_CONFIG` enbart för grenens förhandsvisning. Funktionen lagrar sessionen i en krypterad HttpOnly-kaka i högst 15 minuter.

Vid `INIT-HTTP-401` kan du välja **Prova API-åtkomst**. Det kopplar från den gamla sessionen. Det frivilliga testet på `/api/suno?mode=api` begär även `api:v0` med en separat klient. Det kräver en engångsregistrering med `node suno/setup-preview.mjs <grendomän> --api-test` och ett nytt bygge. Klientens id sparas i `SUNO_PREVIEW_API_CLIENT_ID` på samma gren.

För att testa enbart låtlistan finns `/api/suno?mode=library`. Det använder samma API-klient men begär bara `api:v0` och `library:read`. Extra åtkomst, även `download`, stoppar anslutningen. MP3-kontrollen är avstängd.

Suno har även rapporterat `visuals`. Det stoppas normalt med `OAUTH-SCOPE-VISUALS`. Det fristående testet på `/api/suno?mode=once` kräver ett aktivt val före inloggningen för att godta just detta tillägg. Det begär fortfarande bara `api:v0` och `library:read` och kräver att båda bekräftas.

Engångstestet anropar bara `library-list` efter anslutningen och försöker sedan återkalla åtkomsten även vid fel. Inga token sparas. Högst fem titlar ligger i en krypterad kaka fram till resultatvisning eller i högst en minut.

### Samlad felsökning

Öppna `/api/suno?mode=report` och välj om du godtar samma tillägg som i engångstestet. Logga in en gång och kopiera **Rapport att dela**. Rapporten tas bort från kakan vid visning eller efter en minut.

Om båda läsningarna svarar `insufficient_scope` och nämner `profile:read` kan du välja `/api/suno?mode=profile`. Det kör samma rapport med extra läsrätt till profilen. Inget profilverktyg anropas. Alla tre begärda behörigheter måste bekräftas. Endast `visuals` godtas utöver dessa efter samtycke.

Profiltestet har en separat klient. Registrera den en gång med `node suno/setup-preview.mjs <grendomän> --profile-test` och bygg om förhandsvisningen. `SUNO_PREVIEW_PROFILE_CLIENT_ID` gäller bara `feat/suno`.

Testet följer OAuth, MCP-start, verktygskatalog och `library-list` (högst fem låtar). Om åtkomst nekas och katalogen erbjuder `library-liked` kan det jämföra med en gillad låt. Inga filer hämtas och inga fler behörigheter begärs. Lumelo försöker återkalla åtkomsten även vid fel.

Rapporten visar bygget, UTC-tid, HTTP-status, kända fel och behörigheter. **Krav** kommer från strukturerade uppgifter. **Nämner** anger ord i ett svar och bevisar inget krav. En nekad läsning utan angivet skäl kan behöva utredas av Suno. Inga låttitlar, identifierare för konton eller sessioner, token eller råa svar ingår.

### Separat kontroll av behörigheter

På `/api/suno?mode=diagnose` kan du välja **Felsök behörigheter**. Samma begäran som i lästestet görs, men Lumelo försöker återkalla åtkomsten direkt utan att öppna biblioteket. Kopiera texten under **Rapport att dela**.

Om Suno anger ett enda okänt ord på högst 32 bokstäver kan du välja **Visa ordet** inom en minut. Ordet ligger i den krypterade kakan tills det visas eller tiden går ut. Det ingår inte i rapporten. Värden som matchar inloggningsuppgifter eller följer på en misslyckad återkallning visas inte.

Vercels feedbackverktyg är avstängt för förhandsvisningen på `feat/suno` med `VERCEL_PREVIEW_FEEDBACK_ENABLED=0`. Felsidan tillåter inga skript.

Vid fel i förhandsvisningen kan du dela felkoden utan låttitlar eller inloggningsuppgifter. `INIT` och `READY` gäller anslutningen, `LIST` låtlistan, `TOOLS` verktygen och `MP3` själva kontrollen.

`OAUTH-SCOPE` stoppar anslutningen före biblioteket. `READ` betyder saknad läsrätt och `FORMAT` ett oläsbart svar. Exempel på extra rättigheter är `CREDITS` och `WRITE`. Vid `REVOKE` kunde återkallningen inte bekräftas. Kontrollera då kopplingen hos Suno.

Vid stopp visas begärda och rapporterade behörigheter en gång. Under **Utöver begäran** visas extra namn. Endast kända ord och versionsnummer visas. Övriga delar maskeras med `…` eller döljs helt. Felrapporten innehåller inga inloggningsuppgifter och tas bort vid visning eller efter 60 sekunder. `EXTRA` kan också betyda ett okänt format. Tvetydiga avgränsare godtas aldrig som behörigheter.

## Avgränsning

- Första lokala starten registrerar en publik OAuth-klient hos Suno. Bara klientens id sparas i den ignorerade filen `.env.suno-local`. Ett befintligt id kan anges via `SUNO_CLIENT_ID`. Returadressen är `http://127.0.0.1:8174/callback`.
- OAuth använder PKCE och engångsvärde för `state`. Standardbehörigheterna är `library:read` och `download`. Om Suno rapporterar behörigheter utanför ditt val eller saknad läsrätt avbryter Lumelo och försöker återkalla åtkomsten. Den lokala servern håller token och aktuell sida i minnet i högst 15 minuter. Vid frånkoppling försöker servern återkalla token.
- Sunos MCP-server levererar biblioteket via `library-list`. Testet visar bara titlar. Först vid ett MP3-val läses verktygslistan. Om `audio-download` saknar en bekräftelseflagga med standardvärdet `false` stängs kontrollen av.
- Aktuell MP3-kontroll skickar `confirm: false` och visar resultatet. Eventuella fillänkar kasseras. Låtar importeras ännu inte till spelaren.

Kör `node --test suno/*.test.mjs` för att testa utan konto, nätverksanrop till Suno eller krediter.
