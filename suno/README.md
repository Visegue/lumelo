# Suno är pausat

På feat/suno kan du välja egna filer som vanligt. Länkuppspelning är avstängd.
Den inbäddade spelaren hade en egen tidslinje och styrde inte kulan.

**Inställningar → Koppla från Suno** rensar den gamla sessionskakan på aktuell domän.
Återkalla eventuell kontobehörighet separat hos Suno. Lumelo kontaktar inte Suno.
Starta om äldre lokala servrar med `node suno/server.mjs` och öppna
http://127.0.0.1:8174/ för lokal frånkoppling. Avpublicera äldre versioner separat.

## Publik testgräns för #8

- Prova HTTP via lokal server och Vercels handler med syntetiska äldre sessioner.
  Alla konto-, rapport-, biblioteks-, analys- och nedladdningsvägar ska nekas.
  Simulerade motstridiga priser ska aldrig efterfrågas. Räkna utgående anrop även vid frånkoppling.
- Endast POST från samma ursprung får rensa kakan. Upprepa med saknad och skadad kaka.
- Kontrollera byggd förhandsvisning, enbart frånkoppling och lokalt filval.
  Verifiera lokal uppspelning med syntetiska data.

Kör med Node 24 från roten

```sh
node --test suno/*.test.mjs tests/publication.test.cjs
node --test tests/*.test.cjs suno/*.test.mjs
VERCEL_ENV=preview VERCEL_GIT_COMMIT_REF=feat/suno node scripts/build.mjs
```
