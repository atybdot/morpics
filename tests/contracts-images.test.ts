import { presignedUploadSchema } from "@morpics/contracts";
import { describe, expect, it } from "vitest";

describe("presignedUploadSchema key validation", () => {
  it("accepts normal keys", () => {
    const result = presignedUploadSchema.safeParse({
      keys: ["photo.png"],
      bucket: "bucket",
      bucketId: "org-1",
    });
    expect(result.success).toBe(true);
  });

  it("rejects keys containing slashes that can collide with derived cache prefixes", () => {
    const result = presignedUploadSchema.safeParse({
      keys: ["photo/w=100"],
      bucket: "bucket",
      bucketId: "org-1",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty key list", () => {
    const result = presignedUploadSchema.safeParse({
      keys: [],
      bucket: "bucket",
      bucketId: "org-1",
    });
    expect(result.success).toBe(false);
  });
});
