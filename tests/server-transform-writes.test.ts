import * as schema from "@morpics/db/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "./stubs/cloudflare-workers";

const getOwner = vi.fn();
const getUsage = vi.fn();
const canUseWithUsage = vi.fn(() => true);
const incrementMetrics = vi.fn();
const r2Get = vi.fn();
const r2Put = vi.fn();
const r2Delete = vi.fn();
const insert = vi.fn(() => ({
  values: () => ({
    onConflictDoNothing: () => ({
      returning: () => Promise.resolve([]),
    }),
  }),
}));
const transformationFindFirst = vi.fn(async () => null);

vi.mock("cloudflare:workers", async () => {
  const stub = await import("./stubs/cloudflare-workers");
  return { env: stub.env };
});
vi.mock("@morpics/auth", () => ({
  auth: { handler: async () => new Response("ok") },
}));
vi.mock("@morpics/buckets/server", () => ({ r2Client: {} }));
vi.mock("@morpics/buckets/utils", () => ({
  generatePreSignedGetURL: vi.fn(
    async () =>
      "https://morpics.abc.r2.cloudflarestorage.com/bucket/photo?X-Amz-Signature=abc&X-Amz-Expires=60",
  ),
  generatePreSignedURL: vi.fn(),
  toSlug: (value: string) => value,
}));
vi.mock("../apps/server/src/lib/utils", () => ({ getOwner }));
vi.mock("@morpics/db", () => ({
  db: {
    insert,
    query: { transformation: { findFirst: transformationFindFirst } },
  },
}));
vi.mock("@morpics/db/helpers/usage", () => ({
  usageHelpers: {
    getUsage,
    canUseWithUsage,
    incrementMetric: vi.fn(),
    incrementMetrics,
  },
}));

const appPromise = import("../apps/server/src/index.ts");

describe("server transformation writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOwner.mockResolvedValue({
      owner: { userId: "user-1" },
      user: { activeTier: "pro" },
      img: { id: "11111111-1111-1111-1111-111111111111" },
      usage: { transformations: 0, bandwidth: 0, cache: 0, storage: 0 },
    });
    canUseWithUsage.mockReturnValue(true);
    incrementMetrics.mockResolvedValue([]);
    r2Get.mockResolvedValue(null);
    r2Put.mockResolvedValue({ httpEtag: '"etag"', size: 3 });
    r2Delete.mockResolvedValue(undefined);
    Object.assign(env, {
      IMAGES: { get: r2Get, put: r2Put, delete: r2Delete },
      BACKEND_URL: "https://api.test",
      FRONTEND_URL: "https://front.test",
      BETTER_AUTH_URL: "https://api.test",
      FUNCTION_URL: "https://fn.test/",
      JWT_SECRET: "secret",
      JWT_ISSUER: "issuer",
      R2_BUCKET_NAME: "test",
      NODE_ENV: "test",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/webp" },
        });
      }),
    );
  });

  it("writes only the transformation row on a cache miss", async () => {
    const app = (await appPromise).default;
    const response = await app.request(
      "https://api.test/bucket/photo?w=100&format=webp",
      { headers: { Origin: "https://front.test" } },
    );

    expect(response.status).toBe(200);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(schema.transformation);
    expect(insert).not.toHaveBeenCalledWith(schema.transformation_metadata);
    expect(insert).not.toHaveBeenCalledWith(schema.filters);
    expect(incrementMetrics).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
