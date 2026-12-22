import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createCheck, createList } from "@/test/exampleData";
import { createFakeBridge } from "@/test/fakeBridge";

import { App } from "./App";

describe("App", () => {
  it("shows the release page for its module", async () => {
    const bridge = createFakeBridge({
      listVersions: createList(),
      checkVersion: createCheck(),
      getPracticeData: null,
    });

    render(<App bridge={bridge} />);

    expect(screen.getByRole("heading", { name: "Can this version ship?" })).toBeInTheDocument();
    expect(await screen.findByText("Not ready")).toBeInTheDocument();
  });

  it("says so when a module has no screen", () => {
    render(<App bridge={createFakeBridge({}, { moduleKey: "new-module" })} />);

    expect(screen.getByText(/no screen called “new-module”/u)).toBeInTheDocument();
  });
});
