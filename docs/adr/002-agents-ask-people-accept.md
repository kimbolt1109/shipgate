# 002. Agents ask, people accept

Date: 2026-12-22
Status: accepted

## Context

Some releases ship with an open finding, and that can be right. If the app had no exceptions, people
would work around it. If an agent could accept one, the check would be worth nothing, because the
agent that wants to ship would also decide that it may.

A language model writes the inputs of a tool. A name or a role in those inputs proves nothing.

## Decision

1. **Agents can ask.** The tool `ask-for-exception` stores a request for one finding, with a reason.
   The result stays as it was.
2. **Only people can accept, decline or undo**, on the ShipGate page in Jira. These functions are not
   handed to the code behind the tools at all, so no tool can reach them, not even by mistake.
3. **Accepting needs the permission to administer the project.** The server checks it for the account
   that Atlassian names. An account in the inputs is never read.
4. **An exception covers one finding of one version.** It needs a reason, stays visible with the name
   and the date, and puts a comment on the issue if the finding is about one.
5. **A freeze has no exceptions.** Its page is the place to change it, and Confluence keeps the
   history of who did.

## Consequences

- An agent can end its work with a request and a clear next step, and has to wait for a person.
- A project administrator can accept their own request.
- When an accepted finding disappears and comes back, the old exception still counts.
