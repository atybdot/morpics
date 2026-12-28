import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { afterEach, describe, expect, it } from "vitest";
import { generatePreSignedGetURL } from "./utils";

describe("generatePreSignedGetURL", () => {
  afterEach(() => {
    // no global stubs in this file
  });

  it("signs a GET URL for the exact image key with a short expiry", async () => {
    const client = new S3Client({
      region: "auto",
      endpoint: "https://abc.r2.cloudflarestorage.com",
      credentials: { accessKeyId: "key", secretAccessKey: "secret" },
    });
    const url = new URL(
      await generatePreSignedGetURL({
        key: "bucket/photo",
        client,
        bucketName: "morpics",
        expiresIn: 60,
      }),
    );
    expect(url.origin).toBe("https://morpics.abc.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/bucket/photo");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("60");
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();

    // sanity check the expected command shape matches what the signer signs
    const command = new GetObjectCommand({
      Bucket: "morpics",
      Key: "bucket/photo",
    });
    expect(command.input.Key).toBe("bucket/photo");
    expect(typeof getSignedUrl).toBe("function");
  });
});
