import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
const source = (relative: string) => path.resolve(root, relative);

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "cloudflare:workers",
        replacement: source("tests/stubs/cloudflare-workers.ts"),
      },
      {
        find: "@morpics/api/routers/index",
        replacement: source("tests/stubs/api-routers.ts"),
      },
      {
        find: "@morpics/api/context",
        replacement: source("tests/stubs/api-context.ts"),
      },
      {
        find: "@morpics/db/zod",
        replacement: source("packages/db/src/zod.ts"),
      },
      {
        find: "@morpics/db/schema/subscription",
        replacement: source("packages/db/src/schema/subscription.ts"),
      },
      {
        find: "@morpics/db/schema/constants",
        replacement: source("packages/db/src/schema/constants.ts"),
      },
      {
        find: "@morpics/db/schema",
        replacement: source("packages/db/src/schema/index.ts"),
      },
      {
        find: "@morpics/db/drizzle",
        replacement: source("packages/db/src/drizzle.ts"),
      },
      {
        find: "@morpics/db/helpers/usage",
        replacement: source("packages/db/src/helpers/usage.ts"),
      },
      {
        find: "@morpics/db/helpers/index",
        replacement: source("packages/db/src/helpers/index.ts"),
      },
      {
        find: "@morpics/db",
        replacement: source("packages/db/src/index.ts"),
      },
      {
        find: "@morpics/contracts",
        replacement: source("packages/contracts/src/index.ts"),
      },
      {
        find: "@morpics/buckets/server",
        replacement: source("packages/buckets/src/server.ts"),
      },
      {
        find: "@morpics/buckets/utils",
        replacement: source("packages/buckets/src/utils.ts"),
      },
      {
        find: "@morpics/auth",
        replacement: source("packages/auth/src/index.ts"),
      },
    ],
  },
  test: {
    environment: "node",
    hookTimeout: 30_000,
    testTimeout: 30_000,
    include: [
      "packages/**/*.test.ts",
      "apps/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
  },
});
