import { describe, expect, it } from "vitest";

import { isSameVersionName, namesVersion } from "./versionNames";

describe("isSameVersionName", () => {
  it("ignores case and outer spaces", () => {
    expect(isSameVersionName(" Spring Beta ", "spring beta")).toBe(true);
    expect(isSameVersionName("1.4.0 (practice)", "1.4.0 (PRACTICE)  ")).toBe(true);
  });

  it("ignores a v before a number, but not any other v", () => {
    expect(isSameVersionName("v1.4.0", "1.4.0")).toBe(true);
    expect(isSameVersionName("1.4.0", " V1.4.0")).toBe(true);
    expect(isSameVersionName("vesper", "esper")).toBe(false);
  });

  it("tells two versions apart", () => {
    expect(isSameVersionName("1.4.0", "1.4.1")).toBe(false);
    expect(isSameVersionName("1.4.0", "1.4.0 (practice)")).toBe(false);
  });
});

describe("namesVersion", () => {
  it.each([
    "Release notes 1.4.0",
    "1.4.0: what is new",
    "(1.4.0)",
    "Notes for 1.4.0.",
    "1.4.0",
    "What shipped in 1.4.0 - and why",
    "Release notes 1.4.0 (practice)",
    "Release notes v1.4.0",
    "V1.4.0",
  ])("finds 1.4.0 in %s", (title) => {
    expect(namesVersion(title, "1.4.0")).toBe(true);
  });

  it.each([
    "11.4.0",
    "1.4.0.1",
    "1.4.0-rc1",
    "1.4.0+build7",
    "0.1.4.0",
    "v11.4.0",
    "v1.4.0-rc1",
    "rev1.4.0",
    "api-1.4.0",
    "api-v1.4.0",
    "1.4.01",
    "1.4.0_old",
    "1x4x0",
  ])("does not find 1.4.0 in %s", (title) => {
    expect(namesVersion(`Release notes ${title}`, "1.4.0")).toBe(false);
  });

  it("finds a version whose own name starts with a v", () => {
    expect(namesVersion("Release notes 1.4.0", "v1.4.0")).toBe(true);
    expect(namesVersion("Release notes v1.4.0", "v1.4.0")).toBe(true);
    expect(namesVersion("Release notes 11.4.0", "v1.4.0")).toBe(false);
    expect(namesVersion("Release notes next", "vNext")).toBe(false);
  });

  it("works with names that hold special characters", () => {
    expect(namesVersion("Release notes 1.4.0 (practice)", "1.4.0 (practice)")).toBe(true);
    expect(namesVersion("Release notes 1.4.0 (preview)", "1.4.0 (practice)")).toBe(false);
    expect(namesVersion("Notes: R+2", "R+2")).toBe(true);
    expect(namesVersion("Notes: R+20", "R+2")).toBe(false);
    expect(namesVersion("Notes: CR+2", "R+2")).toBe(false);
    expect(namesVersion("Notes: RR2", "R+2")).toBe(false);
    expect(namesVersion("[web] $1 ^2 a|b?*", "[web] $1 ^2 a|b?*")).toBe(true);
  });

  it("ignores case and outer spaces of the name", () => {
    expect(namesVersion("release NOTES Spring Beta", "  spring beta ")).toBe(true);
  });

  it("is not misled by a rejected place that overlaps a good one", () => {
    expect(namesVersion("xa a a", "a a")).toBe(true);
  });

  it("finds no version without a name", () => {
    expect(namesVersion("Release notes", "   ")).toBe(false);
  });
});
