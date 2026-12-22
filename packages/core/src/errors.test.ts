import { describe, expect, it } from "vitest";

import {
  AppError,
  InvalidInputError,
  NotAllowedError,
  NotFoundError,
  SourceUnavailableError,
} from "./errors";

describe("errors", () => {
  it.each([
    [new InvalidInputError("no"), "InvalidInputError", "INVALID_INPUT", 422],
    [new NotAllowedError("no"), "NotAllowedError", "NOT_ALLOWED", 403],
    [new NotFoundError("no"), "NotFoundError", "NOT_FOUND", 404],
    [new SourceUnavailableError("no"), "SourceUnavailableError", "SOURCE_UNAVAILABLE", 502],
  ])("%s carries its code and status", (error, name, code, statusCode) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ name, code, statusCode, message: "no" });
  });

  it("remembers what a source answered, when it answered", () => {
    expect(new SourceUnavailableError("no", 429).sourceStatus).toBe(429);
    expect(new SourceUnavailableError("no").sourceStatus).toBeNull();
  });
});
