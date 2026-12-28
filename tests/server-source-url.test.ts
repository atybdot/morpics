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
const SOURCE_URL =
  "https://morpics.abc.r2.cloudflarestorage.com/bucket/photo?X-Amz-Signature=abc&X-Amz-Expires=60";

vi.mock("cloudflare:workers", async () => {
  const stub = await import("./stubs/cloudflare-workers");
  return { env: stub.env };
});
vi.mock("@morpics/auth", () => ({
  auth: { handler: async () => new Response("ok") },
}));
vi.mock("@morpics/buckets/server", () => ({ r2Client: {} }));
vi.mock("@morpics/buckets/utils", () => ({
  generatePreSignedGetURL: vi.fn(async () => SOURCE_URL),
  generatePreSignedURL: vi.fn(),
  toSlug: (value: string) => value,
}));
vi.mock("../apps/server/src/lib/utils", () => ({ getOwner }));
vi.mock("@morpics/db", () => ({
  db: {
    insert,
    query: { transformation: { findFirst: vi.fn(async () => null) } },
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

describe("server transform request to function", () => {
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
      R2_BUCKET_NAME: "morpics",
      NODE_ENV: "test",
    });
  });

  it("sends direct sourceUrl plus legacy url and binds sourceHost in the JWT", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/webp" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const app = (await appPromise).default;

    const response = await app.request(
      "https://api.test/bucket/photo?w=100&format=webp",
      { headers: { Origin: "https://front.test" } },
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://fn.test/");
    const body = JSON.parse(String(init.body)) as {
      url: string;
      sourceUrl: string;
    };
    expect(body.sourceUrl).toBe(SOURCE_URL);
    expect(body.url).toBe("https://api.test/bucket/photo?w=100&format=webp");
    const headers = new Headers(init.headers);
    const token = headers.get("Authorization")?.replace("Bearer ", "");
    expect(token).toBeTruthy();
    const claims = JSON.parse(
      Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString(),
    ) as Record<string, string>;
    expect(claims.bucket).toBe("bucket");
    expect(claims.key).toBe("photo");
    expect(claims.searchKey).toBe("w=100&format=webp");
    expect(claims.sourceHost).toBe(
      "https://morpics.abc.r2.cloudflarestorage.com",
    );
    vi.unstubAllGlobals();
  });
});
