import type { PracticeData } from "@shipgate/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { BridgeContext } from "@/lib/useBridge";
import { PRACTICE } from "@/test/exampleData";
import { createFakeBridge, type FakeBridge } from "@/test/fakeBridge";

import { PracticeDataCard } from "./PracticeDataCard";

const SPACES = [
  { id: "7", key: "ARCH", name: "Architecture" },
  { id: "8", key: "DOCS", name: "Documents" },
];

/** A site that remembers whether it has practice data. */
function createSite({
  practice = null,
  added = PRACTICE,
  failure,
}: {
  practice?: PracticeData | null;
  added?: PracticeData;
  failure?: Error;
} = {}): FakeBridge {
  let current = practice;
  return createFakeBridge({
    listPracticeSpaces: SPACES,
    getPracticeData: () => current,
    addPracticeData: () => {
      current = added;
      return failure ?? added;
    },
    removePracticeData: () => {
      current = null;
      return null;
    },
  });
}

function show(bridge: FakeBridge) {
  const onChange = vi.fn();
  render(
    <BridgeContext value={bridge}>
      <PracticeDataCard projectKey="SHOP" onChange={onChange} />
    </BridgeContext>,
  );
  return { onChange, user: userEvent.setup() };
}

describe("PracticeDataCard", () => {
  it("says what it will create, adds it to the chosen space and counts what came back", async () => {
    const bridge = createSite();
    const { user, onChange } = show(bridge);

    expect(
      await screen.findByText(/2 versions and 7 issues in SHOP, and 3 Confluence pages/u),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose a space" }));
    await user.selectOptions(await screen.findByLabelText("Confluence space"), "Documents (DOCS)");
    await user.click(screen.getByRole("button", { name: "Add practice data" }));

    expect(
      await screen.findByText("Added for SHOP: 2 versions, 1 issue and 1 page."),
    ).toBeInTheDocument();
    expect(screen.getByText("It cannot ship yet.")).toBeInTheDocument();
    expect(screen.getByText("It is ready to ship.")).toBeInTheDocument();
    expect(bridge.asked).toContainEqual(["addPracticeData", { spaceId: "8" }]);
    expect(onChange).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Practice data" })).toHaveFocus();
  });

  it("disables its button and says so while adding", async () => {
    const { user } = show(
      createFakeBridge({
        listPracticeSpaces: SPACES,
        getPracticeData: null,
        addPracticeData: () => new Promise<PracticeData>(() => undefined),
      }),
    );

    await user.click(await screen.findByRole("button", { name: "Choose a space" }));
    await user.click(await screen.findByRole("button", { name: "Add practice data" }));

    expect(screen.getByRole("button", { name: "Adding practice data…" })).toBeDisabled();
  });

  it("is removed only after a second click that says what will go", async () => {
    const bridge = createSite({ practice: PRACTICE });
    const { user, onChange } = show(bridge);

    await user.click(await screen.findByRole("button", { name: "Remove practice data" }));
    expect(screen.getByText(/deletes the 2 versions, 1 issue and 1 page/u)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep them" }));
    const remove = screen.getByRole("button", { name: "Remove practice data" });
    expect(remove).toHaveFocus();
    expect(bridge.asked.map(([name]) => name)).not.toContain("removePracticeData");

    await user.click(remove);
    await user.click(screen.getByRole("button", { name: "Delete them" }));

    expect(await screen.findByRole("button", { name: "Choose a space" })).toBeInTheDocument();
    expect(bridge.asked.map(([name]) => name)).toContain("removePracticeData");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("shows what was left behind when adding stops halfway", async () => {
    const { user } = show(
      createSite({
        added: { ...PRACTICE, issues: [], pages: [], isComplete: false },
        failure: new Error("Could not create the issue. Summary is required."),
      }),
    );

    await user.click(await screen.findByRole("button", { name: "Choose a space" }));
    await user.click(await screen.findByRole("button", { name: "Add practice data" }));

    expect(await screen.findByText(/Adding stopped halfway/u)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Summary is required.");
    expect(screen.getByRole("button", { name: "Remove practice data" })).toBeInTheDocument();
  });

  it("says why it cannot be added when there is no space to put it", async () => {
    const { user } = show(createFakeBridge({ getPracticeData: null, listPracticeSpaces: [] }));

    await user.click(await screen.findByRole("button", { name: "Choose a space" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("no Confluence space");
  });

  it("offers another try when it cannot be looked up", async () => {
    let isFirst = true;
    const { user } = show(
      createFakeBridge({
        getPracticeData: () => {
          const answer = isFirst ? new Error("Storage did not answer.") : null;
          isFirst = false;
          return answer;
        },
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Storage did not answer.");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Choose a space" })).toBeInTheDocument();
  });
});
