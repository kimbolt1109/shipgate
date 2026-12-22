# ShipGate

ShipGate answers one question: may this Jira version ship? It reads the version, its issues and
their links from Jira, and the release notes and release freezes from Confluence. People see the
answer on a page of the Jira project. A coding agent gets the same answer over MCP before it tags,
publishes or deploys.

It is an Atlassian Forge app, made for
[Codegeist 2026](https://codegeist2026.devpost.com) in the category Apps for Software Teams, with
the bonus Best app with Atlassian MCP.

## Why

A coding agent can tag and publish a release on its own. What speaks against it is somewhere else:
an issue that is not done, a blocker in another project, a freeze over the holidays.

ShipGate gives the agent one tool to call first. Fixed rules decide, not a language model, so the
same version always gets the same answer.

Sometimes shipping anyway is right. Then the agent can ask for an exception, and only a person who
administers the project can accept it, on the ShipGate page in Jira. No tool can.

## Try it

1. Install the app on a site with Jira. Tick Confluence during the installation, because that is
   where release notes and freezes live.
2. Open a Jira project that you administer and that uses releases. Choose **ShipGate** in the tabs
   of the project.
3. Under "Practice data", choose a Confluence space and then **Add practice data**. The app adds
   two versions, seven issues and three pages. Each name ends in (practice).

   | Version | Result        | Why                                                                                                               |
   | ------- | ------------- | ----------------------------------------------------------------------------------------------------------------- |
   | 1.4.0   | Not ready     | One issue is not done, one is blocked by an issue outside the version, and one is missing from the release notes. |
   | 1.3.0   | Ready to ship | Both issues are done and in the release notes, and no freeze applies today.                                       |

4. Open the page "Release freezes (practice)" in Confluence and set the first day to today. Choose
   **Check again** on version 1.3.0, and it is not ready any more.
5. On a finding, choose **Accept with a reason**. Your name and the reason stay with the finding,
   and the issue gets a comment. **Undo** takes it back. A freeze cannot be accepted.
6. Open Rovo, choose the ShipGate agent and ask "What do I have to do before this version can ship?"
7. **Remove practice data** deletes what the app created, and nothing else. Do that before you check
   real versions: the practice freeze counts for the whole site, and the practice notes also count for
   a real 1.3.0 or 1.4.0 of the same project.

## For coding agents

| Tool                  | What it does                                                                                    | Changes something                  |
| --------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------- |
| `list-versions`       | Lists the unreleased versions of a project with their results                                   | no                                 |
| `check-version`       | Says whether a version may ship, with every finding, its fix and link, and what was not checked | no                                 |
| `draft-release-notes` | Gives the lines that the release notes still lack                                               | no                                 |
| `ask-for-exception`   | Stores a request for one finding, with the reason of the person who asks                        | stores the request, not the result |

The Rovo agent in Jira and Confluence uses the same four.

To connect an agent outside Atlassian:

1. A site admin switches the tools on in Atlassian Administration, under Connected apps.
2. Add the address `https://mcp.atlassian.com/forge/<app id>` to the agent as an MCP server, and sign
   in with your Atlassian account.
3. Give the agent [skills/shipgate/SKILL.md](skills/shipgate/SKILL.md). It says when to call which
   tool and how to read the answer. In Claude Code, copy the folder `skills/shipgate` into
   `.claude/skills` of your repository.

The inputs of a tool are written by a language model, so they never decide who is asking. The
account comes from Atlassian.

## What it checks

| Finding               | Weight       | When                                                                                       |
| --------------------- | ------------ | ------------------------------------------------------------------------------------------ |
| Unfinished issue      | Blocks       | An issue of the version is not in a status of the category "Done".                         |
| Open blocker          | Blocks       | An issue of the version is blocked by an issue outside it that is not done.                |
| Release freeze        | Blocks       | Today or the release date is in a freeze. It cannot be accepted, only changed on its page. |
| Missing release note  | Needs a look | An issue is done, and the release notes do not mention it.                                 |
| Note without an issue | Needs a look | The release notes mention an issue that is not in the version.                             |
| No release notes      | Needs a look | The version has no page with release notes, and at least one issue needs a note.           |

A freeze blocks when it is on today, and when it covers the release date of the version.

| Result           | Meaning                                                             |
| ---------------- | ------------------------------------------------------------------- |
| Not ready        | Something blocks the release, and nobody accepted it.               |
| Review           | Nothing blocks, but something needs a look or could not be checked. |
| Ready to ship    | Everything was checked, and nothing is open.                        |
| Nothing to check | The version has no issues. That is not a pass.                      |

## Write pages it can read

**Release notes:** a Confluence page with the label `release-notes` and the name of the version in
its title, such as "Release notes 1.4.0". Name each issue by its key, such as `SHOP-12`. A link to
the issue counts as well. An issue that needs no note gets the label `no-release-note` in Jira.

**Release freezes:** a Confluence page with the label `release-freeze`. Each table row, list item or
paragraph holds one freeze: the first day, the last day and the reason, such as "2026-12-24 to
2027-01-02, winter break". Write a date as year-month-day, or insert it with `/date`.

ShipGate reports a date it cannot read, such as 24/12/2026. It does not guess, and the version is
then not "Ready to ship".

## Permissions and data

| Scope                                                                                    | Used for                                                                    |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `read:jira-work`                                                                         | Read projects, versions, issues and links, and who may browse or administer |
| `write:jira-work`                                                                        | Comment when a person accepts or undoes an exception. Practice issues       |
| `read:project-version:jira`, `write:project-version:jira`, `delete:project-version:jira` | Create and remove the practice versions                                     |
| `search:confluence`, `read:page:confluence`, `read:label:confluence`                     | Find and read the pages with the two labels                                 |
| `write:page:confluence`, `delete:page:confluence`, `write:label:confluence`              | Create, label and remove the practice pages                                 |
| `read:space:confluence`                                                                  | List the spaces that practice pages can go to                               |
| `storage:app`                                                                            | Remember requests, exceptions, and what practice data the app has created   |
| `report:personal-data`                                                                   | Ask Atlassian once a week whether a stored account was closed               |

ShipGate sends nothing to servers outside Atlassian. [PRIVACY.md](PRIVACY.md) says what it stores.

## Limits

- It says whether a version may ship. It does not release the version or stop a deployment.
- It checks whether a person may browse the project, not each issue. In a project with security
  levels, it can name an issue that this person may not open. It misses an issue that the app itself
  may not see.
- Everyone who may browse the project sees the titles of the notes pages and the freezes.
- It reads up to 500 issues of a version. If there are more, it says so, and the result is never
  "Ready to ship".
- It reads text, links and smart links on a page. Issue keys that a Jira macro shows are not part of
  the page, so it does not see them.
- "Today" is the date in UTC.

## Develop

You need Node 22.12 or newer and pnpm.

```sh
pnpm run setup    # install
pnpm run build    # the rules first, then the app and the screen
pnpm run lint     # ESLint, TypeScript and Prettier
pnpm run test     # Vitest in every package
```

To work on the screen without a site, run the app against a site in memory, and the screen next to
it:

```sh
pnpm run dev                        # http://127.0.0.1:3001
pnpm --filter @shipgate/ui dev      # prints the address of the screen
```

Open the screen with `?project=SHOP`. The deployed app has no such mode. It only knows the site it is
installed on.

| Folder            | What is in it                                                              |
| ----------------- | -------------------------------------------------------------------------- |
| `packages/core`   | The rules, and how pages are read. No network, clock or model              |
| `apps/forge`      | The Forge app: manifest, Jira and Confluence access, the tools, exceptions |
| `apps/ui`         | The ShipGate page in a Jira project                                        |
| `skills/shipgate` | The skill file for coding agents                                           |

`.env.example` lists the two settings, the port of the local server and the log level. The app has no
secrets.

## Deploy your own copy

```sh
pnpm run build
cd apps/forge
forge register      # writes your own app id into manifest.yml
forge lint
forge deploy
forge install       # choose Jira, and Confluence as well
```

## Decisions

- [001. Fixed rules decide](docs/adr/001-fixed-rules-decide.md)
- [002. Agents ask, people accept](docs/adr/002-agents-ask-people-accept.md)
- [003. Report stored accounts every week](docs/adr/003-report-stored-accounts.md)

[MIT licence](LICENSE)
