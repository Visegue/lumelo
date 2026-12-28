# Lumelo i Codex Cloud

Använd den sparade miljön lumelo med Visegue/lumelo och main. Välj arbetsgrenen för en pågående uppgift. Förbered Git och Node.js 24. Installera GitHub CLI för ärenden och PR:er om miljön tillåter det. Python 3 och Chromium är valfria för gränssnittstester. Appen kräver inga npm-paket, API-nycklar eller konton.

## Ny uppgift eller fortsatt arbete

Börja med `git status -sb`, `git log -1 --oneline` och `git worktree list`. Även en ren gren kan ha opublicerade commits.
Vid återupptaget arbete, fortsätt i rätt arbetskopia på uppgiftens gren. Bevara ändringar och stäm av eventuell uppdatering av basen separat.

För en ny uppgift, kontrollera att origin pekar på Visegue/lumelo utan att dela fjärradressen. Läs aktuell main även om startkopian saknar kontrollskriptet.
Välj ett ledigt grennamn och en ny katalog. Kör ett steg i taget och avbryt vid fel.

```sh
git ls-remote --exit-code origin refs/heads/main
git fetch --no-tags origin refs/heads/main
git rev-parse FETCH_HEAD
```

Jämför hela commit-id:t med första svaret. Vid skillnad, kontrollera igen. Vid okänd bas, avvakta med grenstarten.
Skapa sedan en separat arbetskopia från verifierad commit, exempelvis

```sh
git worktree add -b chore/6-cloud-start ../lumelo-6 FETCH_HEAD
cd ../lumelo-6
node scripts/verify-environment.mjs --main
```

Läs AGENTS.md i den nya kopian. Lämna den gamla orörd. Undvik reset, clean och automatisk stash.

## Verifiering från repots rot

```sh
node scripts/verify-environment.mjs
node --test tests/*.test.cjs
node scripts/build.mjs
```

Git-testet i `tests/environment.test.cjs` körs lokalt och i GitHub Actions med Node.js 24. Vercel kör appens tester utan krav på en lokal Git-installation.

Standardläget kräver inget nätverk. `--main` läser GitHub via Git utan krav på gh. Aktuell betyder att HEAD innehåller main, även med egna commits. Inaktuell betyder att historiken visar att main saknas. Okänd betyder att fjärrsvaret eller historiken inte räcker, exempelvis vid grund klon eller ny commit som ännu inte hämtats. Båda felen ger slutkod 1. Skriptet hämtar ingen historik och ändrar inga filer eller grenar.

För en lokal förhandsvisning, servera endast byggresultatet med `python3 -m http.server 3000 --bind 127.0.0.1 --directory dist`. Använd miljöns portinställningar vid en delad förhandsvisning.

## GitHub

Anslut GitHub till rätt arbetsyta och välj Lumelo i installationen. Tillåt bara nödvändig nätverksåtkomst. För Git över HTTPS behövs github.com och för gh normalt även api.github.com. Om miljön begränsar Git till valda repon kan anslutningen eller API-anrop vara spärrade. Kontrollera policyn innan du försöker ansluta. Kopiera aldrig lokala inloggningar till miljön.

Med `--github` testas dessutom läsning av ärende 4 och rapporterad skrivroll via gh. Vid saknad gh eller API-fel, använd `--main` och läs ärendet med kommentarer i den anslutna GitHub-integrationen. Kontrollera alltid Visegue/lumelo. Utan åtkomst, använd tillhandahållen ärendetext och ange vad som saknas.

Läsning och rapporterad roll bevisar varken push eller PR. Verifiera dem separat med godkännande på arbetsgrenen. Jämför fjärrgrenens commit med HEAD och kontrollera PR, CI och Vercel Preview. Vid 403, ange stoppat steg och spara en granskad patch vid behov. Dela aldrig token, autentiserade adresser eller råa inloggningsloggar.

Spara ändringar av verktyg och nätverk i miljöredigeraren och välj Republish. Testa i en ny chatt. Ändringar av projektfiler följer den utcheckade grenen.

## Skills

Kontrollen läser namnet i varje förväntad `.agents/skills/<namn>/SKILL.md`. Kontrollera separat vilka namn som visas automatiskt i en ny chatts väljare. Saknas en skill, läs filen direkt i den verifierade arbetskopian och följ dess instruktioner. Rapportera manuell läsning separat från automatisk upptäckt.

För en specifikation, använd to-spec. Dela upp en godkänd specifikation med to-tickets. Använd lumelo-issue för en enskild uppgift. De tio övriga katalogerna är hämtade från [Matt Pococks skills](https://github.com/mattpocock/skills/tree/a4351dd7ce7ab86cc94a183efb05abaccbae2470/skills/engineering) med MIT-licensen i `.agents/skills/LICENSE-mattpocock`. Vid uppdatering, jämför hela kataloger inklusive referenser och granska ändrade behörighetskrav. Använd projektets version om samma namn finns installerat globalt.

För to-spec, to-tickets och triage utelämnas fältet `disable-model-invocation` som Codex validerare avvisar. Behåll `allow_implicit_invocation: false` i varje skills OpenAI-konfiguration så att de bara startas på uttrycklig begäran.
