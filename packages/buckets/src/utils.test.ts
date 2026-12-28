import { describe, expect, it } from "vitest";
import { toSlug } from "./utils";

describe("toSlug", () => {
  it("lowercases and collapses non-alphanumeric runs", () => {
    expect(toSlug("My Image (Final).PNG")).toBe("my-image-final-png");
    expect(toSlug("  --hello__world--  ")).toBe("hello-world");
  });
});
