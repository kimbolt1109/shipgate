# Privacy

ShipGate is a Forge app, so it runs on Atlassian's servers. It has no server of its own, no analytics
and no advertising.

## What it reads

- The unreleased versions of the Jira project you open or ask about, and their issues: summary,
  status, type, labels, links and the names of the assignee, reporter and creator.
- The names of the Jira projects you may browse, so that you can choose one.
- Whether you may browse and administer that project.
- Confluence pages with the label `release-notes` or `release-freeze`.
- The names of your Confluence spaces, so that you can choose where the practice pages go.

## What it stores

It keeps two things in the storage Atlassian provides for the app:

- For each request and each accepted exception: which finding it is about, the reason, the time and
  the Atlassian account id of the person. The finding names the version, the rule and the issue or
  page.
- A list of the practice versions, issues and pages it created, so that it can remove exactly those.

It stores no names and no text of your issues or pages. The reason is stored as it was typed, so
leave personal data out of it.

## Closed accounts

Once a week ShipGate tells Atlassian which account ids it holds. When Atlassian answers that an
account was closed, ShipGate erases the id. The exception stays, without the person.

## Who receives data

- When you ask the Rovo agent, or a coding agent that you connected over MCP, that agent receives the
  answer: the findings with issue keys and page titles, the reasons, and the names of the people who
  asked or accepted.
- The developer can see error messages in Atlassian's app logs. They name the request that failed and
  the error.

ShipGate sends nothing to anyone else.

## How long it is kept

"Decline" deletes a request, "Undo" deletes an accepted exception, and "Remove practice data" deletes
the practice versions, issues and pages. When you uninstall the app, Atlassian deletes its storage as
described in
[Atlassian's data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).

## Questions

Open an issue at <https://github.com/kimbolt1109/shipgate/issues>.
