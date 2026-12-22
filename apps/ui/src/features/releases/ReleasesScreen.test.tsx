import type { Decision, ReleaseFacts, VersionCheck } from "@shipgate/core";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { BridgeContext } from "@/lib/useBridge";
import {
  ALL_DONE,
  createCheck,
  createList,
  createPage,
  createSummary,
  PRACTICE,
} from "@/test/exampleData";
import { createFakeBridge, type FakeBridge } from "@/test/fakeBridge";

import { ReleasesScreen } from "./ReleasesScreen";

type Answers = Parameters<typeof createFakeBridge>[0];

const REASON = "The customer accepts this for now.";
const YOU = { name: "Me", isYou: true } as const;

function show(answers: Answers, options?: Parameters<typeof createFakeBridge>[1]) {
  const bridge = createFakeBridge(
    { listVersions: createList(), getPracticeData: null, ...answers },
    options,
  );
  render(
    <BridgeContext value={bridge}>
      <ReleasesScreen />
    </BridgeContext>,
  );
  return { bridge, user: userEvent.setup() };
}

function countAsked(bridge: FakeBridge, name: string): number {
  return bridge.asked.filter(([asked]) => asked === name).length;
}

/** The list entry of one finding, found by its message. */
async function findFinding(message: RegExp): Promise<HTMLElement> {
  const heading = await screen.findByRole("heading", { level: 4, name: message });
  const item = heading.closest("li");
  if (item === null) {
    throw new Error("The finding is not a list entry.");
  }
  return item;
}

/** A check of 1.4.0 in which someone decided something about the unfinished SHOP-3. */
function createDecidedCheck(
  kind: "requests" | "exceptions",
  decision: Partial<Decision> = {},
  answer: Partial<VersionCheck> = {},
): VersionCheck {
  const finding = createCheck().report.findings[0];
  const facts: Partial<ReleaseFacts> = {
    [kind]: [
      {
        findingKey: finding?.key ?? "",
        reason: REASON,
        person: { name: "Jane Doe", isYou: false },
        atIso: "2026-12-21T10:00:00.000Z",
        ...decision,
      },
    ],
  };
  return createCheck(facts, answer);
}

describe("the report of a version", () => {
  it("opens the newest version and lists what blocks it first, with the place to fix it", async () => {
    const { bridge, user } = show({ checkVersion: createCheck() });

    expect(await screen.findByText("Not ready")).toBeInTheDocument();
    expect(
      screen.getByText("2 things block this release, and 1 more needs a look."),
    ).toBeInTheDocument();
    expect(screen.getByText("Checked for 22 December 2026, today")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "1.4.0" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent),
    ).toEqual([
      "SHOP-3 is not done (In Progress).",
      "SHOP-4 is blocked by SHOP-5, which is not done.",
      "SHOP-2 is done, but the release notes do not mention it.",
    ]);

    await user.click(screen.getByRole("link", { name: "Open SHOP-5" }));
    await user.click(
      within(await findFinding(/SHOP-2 is done/u)).getByRole("link", {
        name: "Open the page “Release notes 1.4.0”",
      }),
    );
    expect(bridge.opened).toEqual(["/browse/SHOP-5", "/wiki/pages/viewpage.action?pageId=77"]);
    expect(bridge.asked).toContainEqual(["checkVersion", { versionId: "10" }]);
  });

  it("says that today and the release date both count while the date is ahead", async () => {
    show({
      checkVersion: createCheck({
        version: { id: "10", name: "1.4.0", releaseDate: "2027-01-05" },
      }),
    });

    expect(
      await screen.findByText("Checked for today and for 5 January 2027, the release date"),
    ).toBeInTheDocument();
  });

  it("says ready to ship when nothing is open, and names the pages it read", async () => {
    show({ checkVersion: createCheck(ALL_DONE) });

    expect(await screen.findByText("Ready to ship")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Release notes 1.4.0" })).toBeInTheDocument();
    expect(screen.getByText("No page with the label release-freeze.")).toBeInTheDocument();
    expect(
      screen.getByText(/Write each date as year-month-day, or insert it/u),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Findings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Not checked" })).not.toBeInTheDocument();
  });

  it("shows review, not a pass, when something could not be checked", async () => {
    show({
      checkVersion: createCheck({
        ...ALL_DONE,
        freezes: { isRead: false, reason: "Confluence did not answer." },
      }),
    });

    expect(await screen.findByText("Review")).toBeInTheDocument();
    expect(screen.getByText("Not checked: Release freezes.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Not checked" })).toBeInTheDocument();
    expect(screen.getByText(/Confluence did not answer\./u)).toBeInTheDocument();
    expect(screen.queryByText("Ready to ship")).not.toBeInTheDocument();
  });

  it("says there is nothing to check in an empty version, and never that it is ready", async () => {
    show({
      listVersions: createList({
        versions: [createSummary("10", "1.4.0", { result: "EMPTY", openFindings: 0 })],
      }),
      checkVersion: createCheck({ issues: [] }),
    });

    expect(
      await screen.findByText("This version has no issues, so there was nothing to check."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Nothing to check")).toHaveLength(2);
    expect(screen.getByText(/as the Fix version/u)).toBeInTheDocument();
    expect(screen.queryByText(/Ready to ship/u)).not.toBeInTheDocument();
  });

  it("marks a version of the list as not fully checked when nothing else is open", async () => {
    show({
      listVersions: createList({
        versions: [createSummary("10", "1.4.0", { result: "REVIEW", openFindings: 0 })],
      }),
      checkVersion: createCheck(ALL_DONE),
    });

    expect(await screen.findByText("Review · not everything checked")).toBeInTheDocument();
  });

  it("offers no choice for a freeze", async () => {
    show({
      checkVersion: createCheck({
        ...ALL_DONE,
        freezes: {
          isRead: true,
          pages: [createPage("88", "Release freezes", "2026-12-20 to 2026-12-24 Winter break")],
        },
      }),
    });

    const freeze = await findFinding(/is in a release freeze/u);
    expect(within(freeze).getByText("A release freeze cannot be accepted.")).toBeInTheDocument();
    expect(within(freeze).queryByRole("button")).not.toBeInTheDocument();
  });

  it("explains what a missing Confluence connection means and how to connect it", async () => {
    const unread = { isRead: false, reason: "Confluence is not connected." } as const;
    show({
      listVersions: createList({ isConfluenceConnected: false }),
      checkVersion: createCheck(
        { ...ALL_DONE, notes: unread, freezes: unread },
        { isConfluenceConnected: false },
      ),
    });

    expect(
      await screen.findByText(/A site admin has to connect the app to Confluence\./u),
    ).toBeInTheDocument();
    expect(screen.getByText(/no version shows as ready to ship/u)).toBeInTheDocument();
    expect(screen.getByText(/so release notes and freezes are not checked/u)).toBeInTheDocument();
    expect(screen.getByText("Not checked: Release notes and Release freezes.")).toBeInTheDocument();
  });

  it("asks Rovo about the version when the site has it", async () => {
    const { bridge, user } = show({ checkVersion: createCheck() }, { hasAgent: true });

    await user.click(await screen.findByRole("button", { name: "Ask Rovo" }));

    expect(bridge.agentQuestions).toEqual([
      "What do I have to do before 1.4.0 of project SHOP can ship?",
    ]);
  });
});

describe("exceptions", () => {
  it("shows who asked and why, and lets an administrator accept with that reason", async () => {
    let check = createDecidedCheck("requests");
    const { bridge, user } = show({
      checkVersion: () => check,
      acceptException: () => (check = createDecidedCheck("exceptions", { person: YOU })),
    });

    const finding = await findFinding(/SHOP-3 is not done/u);
    expect(
      within(finding).getByText(/Jane Doe asked for an exception on 21 December 2026/u),
    ).toBeInTheDocument();
    expect(within(finding).getByText(REASON)).toBeInTheDocument();
    await user.click(within(finding).getByRole("button", { name: "Accept with a reason" }));
    const reason = screen.getByLabelText("Why is it fine to ship like this?");
    expect(reason).toHaveValue(REASON);
    expect(reason).toHaveFocus();
    expect(screen.getByText(/added to SHOP-3 as a comment/u)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Accept" }));

    expect(await within(finding).findByText(/You accepted this on/u)).toBeInTheDocument();
    expect(within(finding).getByText("Accepted")).toBeInTheDocument();
    expect(await within(finding).findByRole("button", { name: "Undo" })).toHaveFocus();
    expect(bridge.asked).toContainEqual([
      "acceptException",
      { versionId: "10", findingId: check.report.findings[0]?.id, reason: REASON },
    ]);
    expect(countAsked(bridge, "listVersions")).toBe(2);
  });

  it("lets an administrator decline a request and undo an acceptance", async () => {
    let check = createDecidedCheck("exceptions", { person: { name: null, isYou: false } });
    const { bridge, user } = show({
      checkVersion: () => check,
      undoException: () => (check = createDecidedCheck("requests")),
      declineRequest: () => (check = createCheck()),
    });

    const finding = await findFinding(/SHOP-3 is not done/u);
    expect(within(finding).getByText(/A person on this site accepted this/u)).toBeInTheDocument();
    await user.click(within(finding).getByRole("button", { name: "Undo" }));
    await user.click(await within(finding).findByRole("button", { name: "Decline" }));

    expect(
      await within(finding).findByRole("button", { name: "Accept with a reason" }),
    ).toHaveFocus();
    expect(within(finding).queryByText(REASON)).not.toBeInTheDocument();
    expect(countAsked(bridge, "undoException")).toBe(1);
    expect(countAsked(bridge, "declineRequest")).toBe(1);
  });

  it("lets someone who may not decide ask, and nothing more", async () => {
    let check = createCheck({}, { canDecide: false });
    const { bridge, user } = show({
      checkVersion: () => check,
      askForException: () =>
        (check = createDecidedCheck("requests", { person: YOU }, { canDecide: false })),
    });

    const finding = await findFinding(/SHOP-3 is not done/u);
    expect(screen.queryByRole("button", { name: "Accept with a reason" })).not.toBeInTheDocument();
    await user.click(within(finding).getByRole("button", { name: "Ask for an exception" }));
    await user.type(screen.getByLabelText("Why should this not hold up the release?"), REASON);
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect(await within(finding).findByText(/You asked for an exception/u)).toBeInTheDocument();
    expect(
      within(finding).getByText(/Someone who administers SHOP can accept or decline it\./u),
    ).toBeInTheDocument();
    expect(within(finding).queryByRole("button")).not.toBeInTheDocument();
    expect(finding).toHaveFocus();
    expect(bridge.asked).toContainEqual([
      "askForException",
      { versionId: "10", findingId: check.report.findings[0]?.id, reason: REASON },
    ]);
  });

  it("returns to the button when the form is cancelled", async () => {
    const { user } = show({ checkVersion: createCheck() });

    const finding = await findFinding(/SHOP-3 is not done/u);
    await user.click(within(finding).getByRole("button", { name: "Accept with a reason" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(within(finding).getByRole("button", { name: "Accept with a reason" })).toHaveFocus();
  });

  it("keeps the form and says why when a decision is refused", async () => {
    const { user } = show({
      checkVersion: createCheck(),
      acceptException: new Error("Only people who administer SHOP can accept an exception."),
    });

    const finding = await findFinding(/SHOP-3 is not done/u);
    await user.click(within(finding).getByRole("button", { name: "Accept with a reason" }));
    await user.type(screen.getByLabelText("Why is it fine to ship like this?"), REASON);
    await user.click(screen.getByRole("button", { name: "Accept" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Only people who administer SHOP");
    expect(screen.getByLabelText("Why is it fine to ship like this?")).toHaveValue(REASON);
    expect(screen.getByText("Not ready", { selector: ".result__label" })).toBeInTheDocument();
  });
});

describe("choosing a version", () => {
  const TWO = createList({
    versions: [
      createSummary("10", "1.4.0"),
      createSummary("9", "1.3.0", { result: "READY", openFindings: 0 }),
    ],
  });
  const OLDER = createCheck({
    ...ALL_DONE,
    version: { id: "9", name: "1.3.0", releaseDate: null },
    notes: { isRead: true, pages: [createPage("66", "Release notes 1.3.0", "SHOP-1")] },
  });

  it("shows only the report of the chosen one, also when an older answer comes late", async () => {
    let answerLate: (check: VersionCheck) => void = () => undefined;
    const { user } = show({
      listVersions: TWO,
      checkVersion: ({ versionId }) =>
        versionId === "9"
          ? OLDER
          : new Promise<VersionCheck>((resolve) => {
              answerLate = resolve;
            }),
    });

    expect(await screen.findByText("Checking 1.4.0…")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /1\.3\.0/u }));
    expect(await screen.findByText("Checked for 22 December 2026, today")).toBeInTheDocument();
    // Lets the late answer arrive and be rendered, if the screen were to take it.
    await act(async () => {
      answerLate(createCheck());
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText("Ready to ship", { selector: ".result__label" })).toBeInTheDocument();
    expect(screen.queryByText("Not ready", { selector: ".result__label" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1\.3\.0/u })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("never shows one version's result while another is being checked", async () => {
    const { user } = show({
      listVersions: TWO,
      checkVersion: ({ versionId }) =>
        versionId === "10" ? createCheck() : new Promise<VersionCheck>(() => undefined),
    });

    await screen.findByText("Checked for 22 December 2026, today");
    await user.click(screen.getByRole("button", { name: /1\.3\.0/u }));

    expect(screen.getByText("Checking 1.3.0…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 4 })).not.toBeInTheDocument();
    expect(screen.queryByText("Not ready", { selector: ".result__label" })).not.toBeInTheDocument();
  });

  it("says that only the 10 newest are listed", async () => {
    show({
      listVersions: createList({
        versions: Array.from({ length: 10 }, (_, index) =>
          createSummary(String(20 - index), `2.${String(9 - index)}.0`),
        ),
        unreleasedCount: 14,
      }),
      checkVersion: createCheck({ version: { id: "20", name: "2.9.0", releaseDate: null } }),
    });

    expect(
      await screen.findByText("Showing the 10 newest of 14 unreleased versions."),
    ).toBeInTheDocument();
  });

  it("says what to do when there is no version, with the practice data next to it", async () => {
    const { bridge } = show({ listVersions: createList({ versions: [] }) });

    expect(
      await screen.findByRole("heading", { name: "No version to check yet" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Create one under Releases in Jira/u)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Choose a space" })).toBeInTheDocument();
    expect(countAsked(bridge, "checkVersion")).toBe(0);
  });
});

describe("practice data on the page", () => {
  it("opens the newest version once it is added, and checks it", async () => {
    let list = createList({ versions: [] });
    const added = createList({
      versions: [createSummary("10", "1.4.0"), createSummary("9", "1.3.0")],
    });
    const { bridge, user } = show({
      listVersions: () => list,
      listPracticeSpaces: [{ id: "7", key: "ARCH", name: "Architecture" }],
      addPracticeData: () => {
        list = added;
        return PRACTICE;
      },
      checkVersion: createCheck(),
    });

    await user.click(await screen.findByRole("button", { name: "Choose a space" }));
    await user.click(await screen.findByRole("button", { name: "Add practice data" }));

    expect(await screen.findByText("Checked for 22 December 2026, today")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1\.4\.0/u })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(bridge.asked).toContainEqual(["checkVersion", { versionId: "10" }]);
  });
});

describe("checking again", () => {
  it("disables the button while it runs, then shows the new report and reads the list again", async () => {
    let answer: (check: VersionCheck) => void = () => undefined;
    let isFirst = true;
    const { bridge, user } = show({
      checkVersion: () => {
        if (isFirst) {
          isFirst = false;
          return createCheck();
        }
        return new Promise<VersionCheck>((resolve) => {
          answer = resolve;
        });
      },
    });

    await screen.findByText("Checked for 22 December 2026, today");
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByText("Not ready", { selector: ".result__label" })).toBeInTheDocument();
    answer(createCheck(ALL_DONE));

    expect(
      await screen.findByText("Ready to ship", { selector: ".result__label" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toHaveFocus();
    expect(countAsked(bridge, "listVersions")).toBe(2);
  });

  it("says which report is on screen when checking again fails", async () => {
    let isFirst = true;
    const { user } = show({
      checkVersion: () => {
        const answer = isFirst ? createCheck() : new Error("Jira did not answer.");
        isFirst = false;
        return answer;
      },
    });

    await screen.findByText("Checked for 22 December 2026, today");
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Jira did not answer\. The report below is from the check at/u,
    );
  });

  it("offers another try when the first check fails", async () => {
    let isFirst = true;
    const { user } = show({
      checkVersion: () => {
        const answer = isFirst ? new Error("Jira did not answer.") : createCheck();
        isFirst = false;
        return answer;
      },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Jira did not answer.");
    expect(screen.queryByText("Checking 1.4.0…")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Checked for 22 December 2026, today")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers another try when the versions cannot be read", async () => {
    let isFirst = true;
    const { user } = show({
      listVersions: () => {
        const answer = isFirst
          ? new Error("SHOP does not exist, or you may not see it.")
          : createList();
        isFirst = false;
        return answer;
      },
      checkVersion: createCheck(),
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("may not see it");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Checked for 22 December 2026, today")).toBeInTheDocument();
  });
});
