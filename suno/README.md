# Suno i Lumelo

## Spela i förhandsvisningen

För automatisk synk väljer du **Välj egen ljudfil** och sedan **Spela**. Lumelo analyserar filen på din enhet utan att kontakta Suno. Lumelo får inte begära betalda funktioner eller hämta ljudfiler från Suno.

1. Välj **Anslut Suno** i förhandsvisningen på `feat/suno`.
2. Klistra in en fullständig `https://suno.com/song/…`-länk och välj **Lyssna via länk**. Det här läget använder varken OAuth eller analysverktyg.
3. Starta uppspelningen i Sunos spelare. Tryck på **Tryck i takt** minst fyra gånger. Om ljudet uteblir kan du välja **Öppna hos Suno**.

Du kan i stället välja **Anslut Suno** i dialogen för att visa biblioteket. Välj **Lyssna** vid en låt. Om Suno ger taktslag kan du välja **Starta kulan** och justera med **Synka slag**. Musik och kula har separata klockor. Paus och spolning i Suno styr inte kulan. Välj **Låtlista** och **Koppla från** för att avsluta sessionen.

## Åtkomst

Lumelo begär `api:v0 library:read profile:read`. Sunos tillägg `visuals` kräver aktivt samtycke före inloggning. Andra tillägg, även `download` och `credits:spend`, stoppar anslutningen. Inga profil- eller bildverktyg används.

Servern kontrollerar låtvalet mot `library-list`. Den anropar `audio-analysis` bara om Sunos aktuella verktygsbeskrivning uttryckligen anger kostnadsfri analys och indata enbart är låtens id. Vid osäkerhet används manuell takt. Ljudet stannar hos Sunos egen spelare. Lumelo läser varken strömmen eller uppspelningstiden.

OAuth använder PKCE och `state`. Sessionen ligger i en krypterad HttpOnly-kaka i högst 15 minuter. Den förnyas aldrig. Vid frånkoppling försöker Lumelo återkalla båda typerna av token hos Suno. Ljudfiler sparas inte på servern.

## Konfiguration

Behåll Vercels inloggningsskydd. Kör med Node.js 24 och Vercel CLI inloggad i `visegue` när grenen och dess senaste commit finns i Vercel. Ange grendomänen utan https eller sökväg.

```sh
node suno/setup-preview.mjs <grendomän>
node suno/setup-preview.mjs <grendomän> --profile-test
```

Kör bara stegen för saknade variabler, i ordning `SUNO_PREVIEW_CONFIG` och `SUNO_PREVIEW_PROFILE_CLIENT_ID`. Bygg om grenen. Övriga byggen saknar Suno-knapp och spärrar nätverksanrop och inbäddade spelare.

## Felsökning

Dela bara felkoden. `TIMING-SKIPPED` betyder att analysen inte kunde bekräftas som kostnadsfri eller tillgänglig. Vid `TIMING-PENDING` kan du välja låten igen om en minut. `TIMING-FORMAT` betyder att taktslagen inte gick att tolka.

Efter frånkoppling kan du testa läsning separat på `/api/suno?mode=profile` eller jämföra utan profilläsning på `/api/suno?mode=report`. Klienterna konfigureras med `--profile-test` respektive `--api-test`. Testet försöker återkalla åtkomsten direkt och visar en rapport utan låttitlar.

Kör `node --test tests/*.test.cjs suno/*.test.mjs` utan Suno-konto. Det äldre lokala anslutningstestet på `node suno/server.mjs` använder en separat klient på port 8174 och testar bara behörighet. Det kan nekas om Suno kräver profilläsning.
