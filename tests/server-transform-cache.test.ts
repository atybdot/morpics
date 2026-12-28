import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "./stubs/cloudflare-workers";

const getOwner = vi.fn();
const getUsage = vi.fn();
const canUseWithUsage = vi.fn(() => true);
const incrementMetric = vi.fn();
const incrementMetrics = vi.fn();
const r2Get = vi.fn();
const r2Put = vi.fn();
const r2Delete = vi.fn();
const r2List = vi.fn(async () => ({
  objects: [],
  delimitedPrefixes: [],
  truncated: false as const,
}));
const r2Head = vi.fn(async () => null);
const transformationFindFirst = vi.fn(() => {
  throw new Error("transformation lookup should not run");
});
let insertFails = false;

const transformationInsert = vi.fn(() => ({
  values: () => ({
    onConflictDoNothing: () => ({
      returning: () =>
        insertFails
          ? Promise.reject(new Error("db write failed"))
          : Promise.resolve([{ id: "transformation-1" }]),
    }),
  }),
}));

vi.mock("cloudflare:workers", async () => {
  const stub = await import("./stubs/cloudflare-workers");
  return { env: stub.env };
});

vi.mock("@morpics/auth", () => ({
  auth: { handler: async () => new Response("ok") },
}));
vi.mock("@morpics/api/context", () => ({
  createContext: async () => ({ session: null }),
}));
vi.mock("@morpics/api/routers/index", () => ({ appRouter: {} }));
vi.mock("@morpics/buckets/server", () => ({ r2Client: {} }));
vi.mock("../apps/server/src/lib/utils", () => ({ getOwner }));
vi.mock("@morpics/db", () => ({
  db: {
    query: { transformation: { findFirst: transformationFindFirst } },
    insert: transformationInsert,
  },
}));
vi.mock("@morpics/db/helpers/usage", () => ({
  usageHelpers: {
    getUsage,
    canUseWithUsage,
    incrementMetric,
    incrementMetrics,
  },
}));

const appPromise = import("../apps/server/src/index.ts");

describe("server transformation cache route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertFails = false;
    getOwner.mockResolvedValue({
      owner: { userId: "user-1" },
      user: { activeTier: "pro" },
      img: { id: "11111111-1111-1111-1111-111111111111" },
    });
    getUsage.mockResolvedValue({
      transformations: 0,
      bandwidth: 0,
      cache: 0,
      storage: 0,
    });
    canUseWithUsage.mockReturnValue(true);
    incrementMetrics.mockResolvedValue([]);
    r2Get.mockResolvedValue(null);
    r2Put.mockResolvedValue({
      httpEtag: '"etag"',
      size: 3,
    });
    r2Delete.mockResolvedValue(undefined);
    Object.assign(env, {
      IMAGES: {
        get: r2Get,
        put: r2Put,
        delete: r2Delete,
        list: r2List,
        head: r2Head,
      },
      BACKEND_URL: "https://api.test",
      FRONTEND_URL: "https://front.test",
      BETTER_AUTH_URL: "https://api.test",
      FUNCTION_URL: "https://fn.test/",
      JWT_SECRET: "secret",
      JWT_ISSUER: "issuer",
      R2_BUCKET_NAME: "test",
      NODE_ENV: "test",
    });
  });

  it("serves a cached transformation directly from R2 without a transformation DB lookup", async () => {
    const body = new Blob(["cached"]).stream();
    r2Get.mockResolvedValue({
      body,
      size: 6,
      httpEtag: '"cached"',
      httpMetadata: { contentType: "image/webp" },
    });
    const app = (await appPromise).default;

    const response = await app.request(
      "https://api.test/bucket/photo?w=100&format=webp",
      { headers: { Origin: "https://front.test" } },
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("cached");
    expect(r2Get).toHaveBeenCalledTimes(1);
    expect(r2Get).toHaveBeenCalledWith("bucket/photo/w=100&format=webp");
    expect(transformationFindFirst).not.toHaveBeenCalled();
    expect(getUsage).toHaveBeenCalledTimes(1);
    expect(incrementMetrics).not.toHaveBeenCalled();
  });

  it("deletes the cached object when the post-put bookkeeping write fails", async () => {
    insertFails = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/webp" },
        });
      }),
    );
    const app = (await appPromise).default;

    const response = await app.request(
      "https://api.test/bucket/photo?w=100&format=webp",
      { headers: { Origin: "https://front.test" } },
    );

    expect(response.status).toBe(500);
    expect(r2Put).toHaveBeenCalledWith(
      "bucket/photo/w=100&format=webp",
      expect.anything(),
      { httpMetadata: { contentType: "image/webp" } },
    );
    expect(r2Delete).toHaveBeenCalledWith("bucket/photo/w=100&format=webp");
    vi.unstubAllGlobals();
  });
});
