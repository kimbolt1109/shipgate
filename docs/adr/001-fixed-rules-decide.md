# 001. Fixed rules decide

Date: 2026-12-22
Status: accepted

## Context

A coding agent can read Jira and Confluence itself and form its own opinion about a release. Asked
twice, it may answer differently, and nobody can say afterwards why it said yes. A wrong yes is the
expensive mistake here.

## Decision

1. **The check is a pure function.** The same issues, pages, day and decisions give the same report.
   No clock, network or model takes part in `packages/core`.
2. **Everything comes from the site.** Versions, issues and links come from Jira, notes and freezes
   from labelled Confluence pages. There are no settings, and there is no mode that answers from
   invented data.
3. **Done means the category "Done".** Names of statuses are translated and changed by every team.
   The category is not.
4. **Not checked is never a pass.** A missing connection to Confluence, more than 500 issues, a
   freeze page without a freeze and a date that cannot be read all lead to "Review" at best. A
   version without issues is "Nothing to check".
5. **Dates are read, not guessed.** Only year-month-day and Confluence's own dates count, because
   02/03/2027 is two different days. Any other date on a freeze page is reported.
6. **A freeze that is on today always blocks**, also when the version is planned for a later day.
   Whoever asks may be about to ship.

## Consequences

- The page in Jira, the Rovo agent and the MCP tools show the same report.
- Teams have to label their pages, and write freezes with both days.
- The rules do not know whether a release note is any good. They only see whether it names the issue.
