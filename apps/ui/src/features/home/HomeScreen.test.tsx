import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BridgeContext } from "@/lib/useBridge";
import { createCheck, createList } from "@/test/exampleData";
import { createFakeBridge } from "@/test/fakeBridge";

import { HomeScreen } from "./HomeScreen";

const PROJECTS = [
  { id: "1", key: "SHOP", name: "Online shop" },
  { id: "2", key: "OPS", name: "Operations" },
];

function show(answers: Parameters<typeof createFakeBridge>[0]) {
  const bridge = createFakeBridge(answers, { moduleKey: "home" });
  render(
    <BridgeContext value={bridge}>
      <HomeScreen />
    </BridgeContext>,
  );
  return bridge;
}

describe("HomeScreen", () => {
  it("opens the first project and names the chosen one with every question", async () => {
    const bridge = show({
      listProjects: PROJECTS,
      listVersions: createList(),
      checkVersion: createCheck(),
      getPracticeData: null,
    });

    expect(await screen.findByText("Not ready")).toBeInTheDocument();
    expect(bridge.asked.slice(1).every(([, { projectKey }]) => projectKey === "SHOP")).toBe(true);

    const before = bridge.asked.length;
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "OPS" } });
    expect(await screen.findByText("Not ready")).toBeInTheDocument();
    const after = bridge.asked.slice(before);
    expect(after.map(([name]) => name)).toContain("checkVersion");
    expect(after.every(([, { projectKey }]) => projectKey === "OPS")).toBe(true);
  });

  it("says so when there is no project, or when they cannot be read", async () => {
    show({ listProjects: [] });
    expect(await screen.findByText(/no Jira project that you can see/u)).toBeInTheDocument();

    show({ listProjects: new Error("Could not list the projects.") });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not list the projects.");
  });
});
