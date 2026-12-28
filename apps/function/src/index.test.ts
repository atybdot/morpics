import { sign } from "hono/jwt";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const JWT_SECRET = "secret";
const JWT_ISSUER = "issuer";
const BACKEND_URL = "https://api.test";
const SOURCE_ORIGIN = "https://morpics.abc.r2.cloudflarestorage.com";
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

let appPromise: Promise<{
  default: {
    request: (
      input: string,
      init?: RequestInit,
    ) => Response | Promise<Response>;
  };
}>;

beforeAll(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.JWT_ISSUER = JWT_ISSUER;
  process.env.BACKEND_URL = BACKEND_URL;
  appPromise = import("./index.js");
});

async function makeToken(extra: Record<string, unknown> = {}) {
  return sign(
    {
      iss: JWT_ISSUER,
      exp: Math.floor(Date.now() / 1000) + 60,
      bucket: "bucket",
      key: "photo",
      searchKey: "w=1&format=png",
      ...extra,
    },
    JWT_SECRET,
  );
}

function pngResponse() {
  return new Response(Buffer.from(PNG_BASE64, "base64"), {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}

describe("function source fetching", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches the presigned source URL directly when sourceUrl is provided", async () => {
    const fetchMock = vi.fn(async () => pngResponse());
    vi.stubGlobal("fetch", fetchMock);
    const token = await makeToken({ sourceHost: SOURCE_ORIGIN });
    const sourceUrl = `${SOURCE_ORIGIN}/bucket/photo?X-Amz-Signature=abc&X-Amz-Expires=60`;
    const app = (await appPromise).default;

    const response = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: `${BACKEND_URL}/bucket/photo?w=1&format=png`,
        sourceUrl,
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(sourceUrl, { redirect: "error" });
  });

  it("keeps the legacy BACKEND_URL path for old tokens without sourceHost", async () => {
    const fetchMock = vi.fn(async () => pngResponse());
    vi.stubGlobal("fetch", fetchMock);
    const token = await makeToken();
    const app = (await appPromise).default;

    const response = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: `${BACKEND_URL}/bucket/photo?w=1&format=png`,
      }),
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${BACKEND_URL}/bucket/photo`,
      undefined,
    );
  });

  it("rejects a sourceUrl whose origin or path does not match the token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const token = await makeToken({ sourceHost: SOURCE_ORIGIN });
    const app = (await appPromise).default;

    const wrongHost = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceUrl: "https://evil.example/bucket/photo?w=1",
      }),
    });
    expect(wrongHost.status).toBe(403);

    const wrongPath = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceUrl: `${SOURCE_ORIGIN}/bucket/other?w=1`,
      }),
    });
    expect(wrongPath.status).toBe(403);

    const evilLegacy = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: "https://evil.example/bucket/photo?w=1" }),
    });
    expect(evilLegacy.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a token missing image claims", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const token = await sign(
      { iss: JWT_ISSUER, exp: Math.floor(Date.now() / 1000) + 60 },
      JWT_SECRET,
    );
    const app = (await appPromise).default;

    const response = await app.request("http://localhost/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: `${BACKEND_URL}/bucket/photo?w=1` }),
    });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
