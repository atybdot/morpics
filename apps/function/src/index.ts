import { zValidator } from "@hono/zod-validator";
import { transformationQuerySchema } from "@morpics/contracts";
import { Hono } from "hono";
import { cache } from "hono/cache";
import { cors } from "hono/cors";
import { etag } from "hono/etag";
import { type JwtVariables, jwt } from "hono/jwt";
import { logger } from "hono/logger";
import sharp from "sharp";
import z from "zod";
import { env } from "../env.js";

type Variables = JwtVariables;

interface ImageJwtClaims {
  bucket?: unknown;
  key?: unknown;
  searchKey?: unknown;
  sourceHost?: unknown;
}

const transformBodySchema = z
  .object({
    url: z.url().optional(),
    sourceUrl: z.url().optional(),
  })
  .refine((value) => value.url || value.sourceUrl, {
    message: "url or sourceUrl is required",
  });

const app = new Hono<{ Variables: Variables }>().use(logger());
app.get("/favicon.ico", (c) =>
  c.redirect("https://mor.pics/favicon/favicon.ico"),
);
app.get("/", (c) => {
  return c.json({
    message: "Function is running!",
    timeStamp: new Date().toISOString(),
  });
});
app.use(
  "*",
  cors({
    origin: (origin) => {
      if (origin.includes("localhost") || origin === env.BACKEND_URL) {
        return origin;
      }
      return env.BACKEND_URL;
    },
    allowMethods: ["POST"],
    allowHeaders: ["*"],
    exposeHeaders: ["*"],
    credentials: true,
  }),
);
app.use(
  "*",
  jwt({
    secret: env.JWT_SECRET,
    alg: "HS256",
    verification: {
      iss: env.JWT_ISSUER,
    },
  }),
);
app.post(
  "/",
  cache({
    cacheName: "image-transformations",
    cacheControl: "public, max-age=31536000, stale-while-revalidate=86400",
    cacheableStatusCodes: [200],
  }),
  zValidator("json", transformBodySchema),
  etag(),
  async (c) => {
    const { url: legacyUrl, sourceUrl } = c.req.valid("json");
    const claims = c.get("jwtPayload") as ImageJwtClaims;
    if (
      typeof claims.bucket !== "string" ||
      typeof claims.key !== "string" ||
      typeof claims.searchKey !== "string"
    ) {
      return c.json({ error: "invalid token claims" }, 400);
    }
    const expectedPath = `/${claims.bucket}/${claims.key}`;

    let fetchUrl: string;
    let fetchInit: RequestInit | undefined;
    let transformationOpts: Record<string, string>;

    if (sourceUrl) {
      const source = new URL(sourceUrl);
      if (
        typeof claims.sourceHost !== "string" ||
        source.origin !== claims.sourceHost
      ) {
        return c.json({ error: "source URL host does not match token" }, 403);
      }
      if (source.pathname !== expectedPath) {
        return c.json({ error: "source URL path does not match token" }, 403);
      }
      fetchUrl = source.href;
      fetchInit = { redirect: "error" };
      transformationOpts = Object.fromEntries(
        new URLSearchParams(claims.searchKey).entries(),
      );
    } else {
      if (!legacyUrl) {
        return c.json({ error: "url or sourceUrl is required" }, 400);
      }
      const legacy = new URL(legacyUrl);
      if (legacy.origin !== new URL(env.BACKEND_URL).origin) {
        return c.json({ error: "legacy URL origin not allowed" }, 403);
      }
      if (legacy.pathname !== expectedPath) {
        return c.json({ error: "legacy URL path does not match token" }, 403);
      }
      transformationOpts = Object.fromEntries(legacy.searchParams.entries());
      legacy.search = "";
      fetchUrl = legacy.href;
    }

    const { data: params, error } =
      transformationQuerySchema.safeParse(transformationOpts);
    if (error) {
      console.error("validation failed");
      return c.json({ error: "validation failed", message: error }, 400);
    }
    if (!params) {
      console.warn("No Params");
      return c.json({ error: "no transformation parameters provided" }, 400);
    }
    // Fetch image from URL
    let imageBuffer: Buffer;
    try {
      imageBuffer = await getImageFromUrl(fetchUrl, fetchInit);
    } catch (err) {
      console.error("Fetching failed");
      return c.json(
        {
          error: "unable to fetch image",
          message: err,
        },
        500,
      );
    }

    // Initialize Sharp with the image buffer
    // #TODO: get transformation ID and request id from headers
    let sharpInstance = sharp(imageBuffer);

    if (params.keepMetadata) {
      sharpInstance = sharpInstance.keepMetadata();
    }
    sharpInstance = sharpInstance.resize({
      width: params.w,
      height: params.h,
      fit: params.fit,
      position: params.position,
    });
    if (params.blur) {
      sharpInstance.blur(params.blur);
    }
    if (params.grayscale) {
      sharpInstance.grayscale(params.grayscale);
    }
    // Convert format if specified
    if (params.format) {
      sharpInstance = sharpInstance.toFormat(params.format, {
        quality: params.quality,
      });
    }

    // // Process the image
    // sharp's prebuilt libvips cannot encode every format the schema allows
    // (JP2 needs OpenJPEG, for example). Fail with 4xx instead of a 500.
    const encoded = await sharpInstance
      .toBuffer({ resolveWithObject: true })
      .catch((err) => {
        console.error("[transform] encode failed:", err);
        return null;
      });
    if (!encoded) {
      return c.json(
        {
          error: "unsupported output format",
          format: params.format ?? "unknown",
        },
        422,
      );
    }
    const { data: transformedImage, info } = encoded;
    const headers = new Headers();
    // sharp reports AVIF as "heif", so prefer the requested subtype and only
    // fall back to the real output format when the caller asked for none.
    headers.append(
      "Content-Type",
      params.format ? `image/${params.format}` : `image/${info.format}`,
    );
    if (params.h) {
      headers.append("x-height", params.h.toString());
    }

    if (params.w) {
      headers.append("x-width", params.w.toString());
    }
    headers.append("x-powered-by", "Morpics");
    return new Response(new Uint8Array(transformedImage), {
      status: 200,
      headers,
    });
  },
);

export default app;

/**
 * Fetches an image from a URL
 */
async function getImageFromUrl(
  url: string,
  init?: RequestInit,
): Promise<Buffer> {
  const response = await fetch(url, init);

  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
