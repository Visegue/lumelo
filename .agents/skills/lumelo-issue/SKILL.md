---
name: lumelo-issue
description: Genomför ett valt GitHub-ärende i Lumelo från krav till verifierad ändring. Använd vid arbete med ett enskilt ärende lokalt eller i Codex Cloud.
---

1. Läs AGENTS.md och kör `node scripts/verify-environment.mjs`. Kontrollera aktuell gren, lokala ändringar och bascommit. Bevara annat arbete.
2. Läs ärendet, kommentarerna, eventuell överordnad specifikation och öppna beroenden enligt docs/agents/issue-tracker.md. Om GitHub är otillgängligt, använd tillhandahållen ärendetext och redovisa vad som inte gick att kontrollera. Vid ett verkligt blockerande beroende, förklara vad som saknas.
3. Använd uppgiftens separata gren. För en ny uppgift, verifiera aktuell main med `node scripts/verify-environment.mjs --main` och följ docs/agents/cloud-environment.md för separat arbetskopia. Knyt varje acceptanskriterium till ett observerbart resultat innan du ändrar koden.
4. Genomför ändringen och uppdatera berörda tester och dokumentation. För ljud och MIDI, använd syntetiska testdata. Kör projektets kontroller i docs/agents/cloud-environment.md.
5. Granska ändringarna mot utgångscommitten, inklusive nya filer. Jämför resultatet med acceptanskriterierna. Rätta fel och kör om berörda kontroller.
6. Följ uppdragets mandat för commit, push och PR. Vid begärd PR, använd projektets mall och länka ärendet. Lämna granskning och sammanslagning till användaren. Rapportera gren, commit, testresultat, kvarstående risker och verifierade länkar. Skilj lokalt arbete från publicerat arbete.
