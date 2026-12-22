# 003. Report stored accounts every week

Date: 2026-12-22
Status: accepted

## Context

A request or an exception is only useful with a person behind it. For findings about an issue, the
comment on that issue would be enough. Missing release notes and similar findings have no issue to
comment on, so ShipGate has to remember the person itself.

An Atlassian account id is personal data. Atlassian asks every app that stores one to report it
regularly, and to erase it when the account was closed.

## Decision

1. ShipGate stores the account id with a decision and nothing else about the person. Names are read
   from Jira when the page is shown.
2. A scheduled trigger reports the stored ids once a week with `privacy.reportPersonalData`.
3. When Atlassian answers that an account was closed, ShipGate replaces the id. The decision stays
   and is shown as made by "a person on this site".

## Consequences

- The app needs the scope `report:personal-data`.
- The name is only shown when the person is assignee, reporter or creator of an issue in the version.
  Otherwise it says "a person on this site". Reading every user would need one more scope.
- A failed report is logged without account ids, and the next week tries again.
