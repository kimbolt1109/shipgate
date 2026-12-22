import { afterEach, describe, expect, it, vi } from "vitest";

import { createPreviewBridge } from "./previewBridge";

function openAt(search: string) {
  const assign = vi.fn();
  return {
    assign,
    bridge: createPreviewBridge({ search, origin: "http://127.0.0.1:5173", assign }),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("createPreviewBridge", () => {
  it("sends the project of its address, as Jira would", async () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ ok: true, data: null }),
    );
    vi.stubGlobal("fetch", fetch);
    const { bridge } = openAt("?project=OPS");

    expect(bridge.moduleKey).toBe("releases");
    expect(await bridge.ask("getPracticeData")).toBeNull();
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("/api/resolvers/getPracticeData");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      payload: {},
      context: { accountId: "preview", extension: { project: { key: "OPS" } } },
    });
  });

  it("stays on the preview for pages only a real site has", () => {
    const { bridge, assign } = openAt("");

    bridge.open("/browse/SHOP-5");
    bridge.open("/wiki/pages/viewpage.action?pageId=77");
    bridge.open("https://example.invalid/elsewhere");

    expect(assign.mock.calls).toEqual([["https://example.invalid/elsewhere"]]);
  });
});
