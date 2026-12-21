# Suno i Lumelo

## Spela i förhandsvisningen

1. Öppna spelaren på den skyddade grenen `feat/suno`. Välj **Anslut Suno**.
2. Läs behörigheterna och logga in hos Suno. Låtlistan öppnas i spelaren.
3. Välj **Spela MP3**. Ljudet strömmas via Lumelos server och analyseras lokalt. Gränsen är 32 MiB och 15 minuter.
4. Öppna **Mitt Suno** för att välja en annan låt eller **Koppla från**.

Lumelo begär `api:v0 library:read profile:read download`. Sunos tillägg `visuals` kräver aktivt samtycke före inloggning. Andra tillägg stoppar anslutningen. Inga profil- eller bildverktyg används.

Servern kontrollerar låtvalet mot `library-list`. Den anropar bara `audio-download` om verktyget anger att `confirm` är booleskt och normalt avstängt. Lumelo skickar alltid `confirm: false`. Vid kreditkrav avbryts importen. En befintlig MP3 kan öppnas via **Välj låt**.

OAuth använder PKCE och `state`. Sessionen ligger i en krypterad HttpOnly-kaka i högst 15 minuter. Den förnyas aldrig. Vid frånkoppling försöker Lumelo återkalla båda typerna av token hos Suno. Ljudfiler sparas inte på servern.

## Konfiguration

Behåll Vercels inloggningsskydd. Kör med Node.js 24 och Vercel CLI inloggad i `visegue` när grenen och dess senaste commit finns i Vercel. Ange grendomänen utan https eller sökväg.

```sh
node suno/setup-preview.mjs <grendomän>
node suno/setup-preview.mjs <grendomän> --player
```

Kör bara stegen för saknade variabler, i ordning `SUNO_PREVIEW_CONFIG` och `SUNO_PREVIEW_PLAYER_CLIENT_ID`. Bygg om grenen. Övriga byggen saknar Suno-knapp och spärrar nätverksanrop från spelaren.

## Felsökning

Dela bara felkoden. `OAUTH` gäller inloggningen, `INIT` och `READY` anslutningen, `LIST` biblioteket, `TOOLS` kreditkontrollen och `MP3` ljudet. `MP3-HOST` betyder att filens adress inte är godkänd.

Efter frånkoppling kan du testa läsning separat på `/api/suno?mode=profile` eller jämföra utan profilläsning på `/api/suno?mode=report`. Klienterna konfigureras med `--profile-test` respektive `--api-test`. Testet försöker återkalla åtkomsten direkt och visar en rapport utan låttitlar.

Kör `node --test tests/*.test.cjs suno/*.test.mjs` utan Suno-konto. Det äldre lokala anslutningstestet på `node suno/server.mjs` använder en separat klient på port 8174 och testar bara behörighet. Det kan nekas om Suno kräver profilläsning.
