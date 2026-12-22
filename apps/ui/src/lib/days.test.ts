import { describe, expect, it } from "vitest";

import { formatDay, formatTime } from "./days";

describe("formatDay", () => {
  it("shows the day in UTC, the day the rules used", () => {
    expect(formatDay("2026-12-22")).toBe("22 December 2026");
    expect(formatDay("2026-12-22T23:59:00.000Z")).toBe("22 December 2026");
  });
});

describe("formatTime", () => {
  it("shows hours and minutes", () => {
    expect(formatTime("2026-12-22T09:05:00.000Z")).toMatch(/^\d{2}:05$/u);
  });
});
