# GitHub Issues

Hantera ärenden och specifikationer i Visegue/lumelo med `gh` eller den anslutna GitHub-integrationen om CLI saknar åtkomst. Kontrollera alltid målet även i integrationen.
Kontrollera målet med `gh repo view --json nameWithOwner` före första publiceringen.
Ange `--repo Visegue/lumelo` om kommandot pekar på ett annat repo.

- Läs ärenden med `gh issue view` och ta med kommentarer och etiketter.
- Sök efter befintliga ärenden med `gh issue list` innan du skapar ett med `gh issue create`.
- Länka delärenden med `--parent` och ange blockerande ärenden med `--blocked-by`.
- Om stödet saknas, skriv `Part of #<nummer>` och `Blocked by: #<nummer>` överst i delärendet.
- Ett ärende är avblockerat när alla blockerande ärenden är stängda.
- Ändra etiketter med `gh issue edit`. Kommentera skälet innan du stänger ett ärende.

**PRs as a request surface: no.**
