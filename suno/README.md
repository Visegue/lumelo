# Suno i Lumelo

## Synka automatiskt

1. Välj **Anslut Suno** i förhandsvisningen på `feat/suno`. Välj **Anslut Suno** i dialogen och godkänn MP3-åtkomst för synk.
2. Välj **Synka** vid en låt. Lumelo hämtar MP3-filen via servern och analyserar melodin och rytmen i webbläsaren. Gränsen är 32 MiB och 15 minuter.
3. Tryck på **Spela** när banan är klar. Kulan och ljudet följer samma Web Audio-klocka även när du pausar, spolar och upprepar. Du kan byta mellan exempelvis **Melodi** och **Rytm**.

Vid kreditkrav avbryts hämtningen. Har du redan låten som MP3 eller WAV kan du alltid välja **Välj egen ljudfil** för samma analys. **Mitt Suno** öppnar listan igen. Välj **Koppla från** för att avsluta sessionen. Det tar inte bort en redan inläst låt från spelaren. Byt låt eller ladda om sidan för att lämna den.

## Lyssna med separat kulstyrning

**Lyssna** öppnar Sunos inbäddade spelare. Vid tillgängliga taktslag kan du starta kulan separat och justera med **Synka slag**. Annars uppskattar **Tryck i takt** tempot. Paus och spolning i Suno styr inte kulan. **Lyssna via länk** tar en fullständig `https://suno.com/song/…`-länk och använder alltid manuell takt utan OAuth.

## Åtkomst

Lumelo begär `api:v0 library:read profile:read`. Synk kräver ett separat val före OAuth och en klient med `download`. Båda valen omfattar samtycke till Sunos möjliga tillägg `visuals`. Andra tillägg, även `credits:spend`, stoppar anslutningen. Inga profil- eller bildverktyg används.

Servern kontrollerar låtvalet mot `library-list`. För synk måste `audio-download` stödja `confirm` med standardvärdet `false`. Lumelo skickar alltid `confirm: false`. Bara den returnerade HTTPS-länken till en godkänd Suno-värd används, utan OAuth-token eller omdirigeringar. För **Lyssna** används `audio-analysis` bara om analysen uttryckligen är kostnadsfri.

OAuth använder PKCE och `state`. Sessionen ligger i en krypterad HttpOnly-kaka i högst 15 minuter. Den förnyas aldrig. Vid frånkoppling försöker Lumelo återkalla båda typerna av token hos Suno. Ljudfiler sparas inte på servern.

## Konfiguration

Behåll Vercels inloggningsskydd. Kör med Node.js 24 och Vercel CLI inloggad i `visegue` när grenen och dess senaste commit finns i Vercel. Ange grendomänen utan https eller sökväg.

~~~sh
node suno/setup-preview.mjs <grendomän>
node suno/setup-preview.mjs <grendomän> --profile-test
node suno/setup-preview.mjs <grendomän> --player
~~~

Kör bara stegen för saknade variabler, i ordning `SUNO_PREVIEW_CONFIG`, `SUNO_PREVIEW_PROFILE_CLIENT_ID` och `SUNO_PREVIEW_PLAYER_CLIENT_ID`. Utan den sista visas bara begränsad kontoåtkomst och egen fil. Bygg om grenen. Övriga byggen saknar Suno-knapp och spärrar nätverksanrop och inbäddade spelare.

## Felsökning

Dela bara felkoden. `MP3-HOST` betyder att filens adress inte är godkänd. `MP3-UNAVAILABLE` betyder att villkoren inte kunde kontrolleras. `TIMING-SKIPPED` betyder att analysen inte kunde bekräftas som kostnadsfri eller tillgänglig. Vid `TIMING-PENDING` kan du välja låten igen om en minut. `TIMING-FORMAT` betyder att taktslagen inte gick att tolka.

Efter frånkoppling kan du testa läsning separat på `/api/suno?mode=profile` eller jämföra utan profilläsning på `/api/suno?mode=report`. Klienterna konfigureras med `--profile-test` respektive `--api-test`. Testet försöker återkalla åtkomsten direkt och visar en rapport utan låttitlar.

Kör `node --test tests/*.test.cjs suno/*.test.mjs` utan Suno-konto. Det äldre lokala anslutningstestet på `node suno/server.mjs` använder en separat klient på port 8174 och testar bara behörighet. Det kan nekas om Suno kräver profilläsning.
