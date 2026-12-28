# Lumelo i Codex Cloud

Använd den sparade miljön lumelo med Visegue/lumelo och main. Välj arbetsgrenen för en pågående uppgift. Förbered Git och Node.js 24. Installera GitHub CLI för ärenden och PR:er om miljön tillåter det. Python 3 och Chromium är valfria för gränssnittstester. Appen kräver inga npm-paket, API-nycklar eller konton.

## Verifiering från repots rot

```sh
node scripts/verify-environment.mjs
node --test tests/*.test.cjs
node scripts/build.mjs
```

Miljökontrollen läser projektfiler och verktyg lokalt. Den kontrollerar att skills finns på disk. Kontrollera i en ny chatt att även väljaren hittar `$lumelo-issue`. För en lokal förhandsvisning, servera endast byggresultatet med `python3 -m http.server 3000 --bind 127.0.0.1 --directory dist`. Använd miljöns portinställningar vid en delad förhandsvisning.

## GitHub

Anslut GitHub till rätt arbetsyta och välj Lumelo i installationen. Tillåt bara nödvändig nätverksåtkomst. För Git över HTTPS behövs github.com och för gh normalt även api.github.com. Om miljön begränsar Git till valda repon kan anslutningen eller API-anrop vara spärrade. Kontrollera policyn innan du försöker ansluta. Kopiera aldrig lokala inloggningar till miljön.

När GitHub CLI och nätverk är tillåtna, kör `node scripts/verify-environment.mjs --github`. Det läser main, ärende 4 och kontots roll. Saknas CLI-åtkomst, kontrollera ärende 4 via den anslutna integrationen. Ett publikt repo kan läsas utan skrivåtkomst. Verifiera push och skapande av PR i ett godkänt uppdrag på en separat gren. Kontrollera PR:ens commit, CI och Vercel Preview. Rapportera exakt vilket steg som misslyckades vid 403.

Spara ändringar av verktyg och nätverk i miljöredigeraren och välj Republish. Testa i en ny chatt. Ändringar av projektfiler följer den utcheckade grenen.

## Skills

För en specifikation, använd to-spec. Dela upp en godkänd specifikation med to-tickets. Använd lumelo-issue för en enskild uppgift. De tio övriga katalogerna är hämtade från [Matt Pococks skills](https://github.com/mattpocock/skills/tree/a4351dd7ce7ab86cc94a183efb05abaccbae2470/skills/engineering) med MIT-licensen i `.agents/skills/LICENSE-mattpocock`. Vid uppdatering, jämför hela kataloger inklusive referenser och granska ändrade behörighetskrav. Använd projektets version om samma namn finns installerat globalt.

För to-spec, to-tickets och triage utelämnas fältet `disable-model-invocation` som Codex validerare avvisar. Behåll `allow_implicit_invocation: false` i varje skills OpenAI-konfiguration så att de bara startas på uttrycklig begäran.
