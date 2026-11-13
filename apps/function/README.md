# morpics image function

Transforms an image with sharp and returns the bytes. This is the only app in
the monorepo that needs a Node process: sharp loads a native libvips binary, so
it cannot run on Cloudflare Workers. It deploys to Vercel as one Node.js
function.

### stack
[![](https://img.shields.io/badge/@morpics%2Fsdk-%232563eb?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxZW0iIGhlaWdodD0iMWVtIiB2aWV3Qm94PSIwIDAgMjQgMjQiPjxnIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utd2lkdGg9IjIiPjxwYXRoIGQ9Ik0xMi4wMzQgMTIuNjgxYS40OTguNDk4IDAgMCAxIC42NDctLjY0N2w5IDMuNWEuNS41IDAgMCAxLS4wMzMuOTQzbC0zLjQ0NCAxLjA2OGExIDEgMCAwIDAtLjY2LjY2bC0xLjA2NyAzLjQ0M2EuNS41IDAgMCAxLS45NDMuMDMzeiIvPjxwYXRoIGQ9Ik0yMSAxMVY1YTIgMiAwIDAgMC0yLTJINWEyIDIgMCAwIDAtMiAydjE0YTIgMiAwIDAgMCAyIDJoNiIvPjwvZz48L3N2Zz4=)](https://mor.pics)  
[![](https://img.shields.io/badge/sharpjs-%2399CC00?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgdmlld0JveD0iMCAwIDE2IDE2Ij48IS0tIEljb24gZnJvbSBTdHJlYW1saW5lIEJsb2NrIGJ5IFN0cmVhbWxpbmUgLSBodHRwczovL2NyZWF0aXZlY29tbW9ucy5vcmcvbGljZW5zZXMvYnkvNC4wLyAtLT48cGF0aCBmaWxsPSJ3aGl0ZSIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJtNSAxNmwuNzUtM2gyTDcgMTZoNGwuNzUtM2gxLjc1bDEtNGgtMS43NWwuNS0ySDE1bDEtNGgtMS43NUwxNSAwaC00bC0uNzUgM2gtMkw5IDBINWwtLjc1IDNIMi41bC0xIDRoMS43NWwtLjUgMkgxbC0xIDRoMS43NUwxIDE2em0yLjI1LTlsLS41IDJoMmwuNS0yeiIgY2xpcC1ydWxlPSJldmVub2RkIi8+PC9zdmc+)](https://sharp.pixelplumbing.com/) [![](https://img.shields.io/badge/hono-orange?style=for-the-badge&logo=hono&logoColor=white)](https://hono.dev/)  [![](https://img.shields.io/badge/vercel-white?style=for-the-badge&logo=vercel&logoColor=black)](https://vercel.com)

## Routes

| Route | Notes |
| --- | --- |
| `GET /` | Health JSON with a timestamp. |
| `GET /favicon.ico` | Redirects to `mor.pics`. |
| `POST /` | Body `{ "url": "https://example.com/photo.jpg?w=800&format=webp" }`. Transformation options ride in the query string. Requires an HS256 JWT with `iss` equal to `JWT_ISSUER`, so an unauthenticated request gets 401. |

## Local dev

```sh
cp .env.example .env   # fill in the three values
pnpm --filter function dev
```

The server listens on port 4003, or on the `PORT` env var if set. Under
`portless` it is reachable at `https://transform.morpics.localhost`.

`pnpm --filter function run build` runs `tsc --noEmit`. Vercel calls it during
the build step, so a type error fails the deployment before it ships.

## Environment variables

| Variable | Value |
| --- | --- |
| `JWT_SECRET` | Shared secret used to verify incoming JWTs. Must match the one in `apps/server`. |
| `JWT_ISSUER` | Expected `iss` claim. Must match what `apps/server` signs. |
| `BACKEND_URL` | Origin of the `apps/server` Cloudflare Worker. CORS allows localhost origins plus this one. Production is `https://api.mor.pics`, locally `https://api.morpics.localhost`. |

## Deploy to Vercel

Vercel serves this app from a single function. `api/index.ts` exports the Hono
app in the Web Standard `{ fetch }` shape that the Node.js runtime accepts, and
`src/index.ts` stays the route source so `pnpm dev` is unaffected.

Files in `api/` mount under `/api`, so `vercel.json` rewrites every path to
`/api`. Without that rewrite the app answers `/api` instead of `/`, and
`apps/server` posts to the origin root.

The rest of `vercel.json`:

- `"framework": null` turns off framework detection. Vercel also has a
  zero-config Hono preset that reads `src/index.ts`, and with detection on you
  get two functions competing for the same routes. One explicit function with
  explicit settings is easier to reason about.
- `buildCommand` builds `@morpics/contracts` before typechecking, because that
  package publishes `dist/index.mjs` and `dist/index.d.mts` only. A fresh clone
  has no `dist`, so importing the schema without building the package first
  fails.
- `maxDuration` is 60 seconds and `memory` is 1024 MB, since sharp work is
  CPU-bound.
- `includeFiles` keeps sharp's native files in the function bundle. sharp
  resolves its `.node` binary through a computed `require`, which static
  tracing cannot see.

One-time setup in the Vercel dashboard:

1. Import the repository and set Root Directory to `apps/function`.
2. Leave the framework preset empty (the config above already says so).
3. Set the Node.js version to 22.x. `engines.node` in `package.json` pins the
   same major.
4. Add `JWT_SECRET`, `JWT_ISSUER` and `BACKEND_URL` for Production and Preview.
5. Point `transform.mor.pics` at the project, then set `FUNCTION_URL` in
   `apps/server/wrangler.jsonc` if the domain changed.

Manual deploys, with the Vercel CLI installed (`npm i -g vercel`) or via
`npx`:

```sh
pnpm --filter function run deploy         # vercel deploy --prod
pnpm --filter function run deploy:preview # vercel deploy
```

CI deploys run from `.github/workflows/deploy-function.yml` on pushes to `main`
that touch `apps/function/**` or `packages/**`. It needs three repository
secrets: `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.

## sharp on Vercel

Keep `sharp` in `dependencies`, never in `devDependencies`. Vercel installs
production and development dependencies during the build, but only production
dependencies reach the function.

If a deployment fails at runtime with `Could not load the "sharp" module using
the linux-x64 runtime` or `Cannot find module '@img/sharp-linux-x64'`, the pnpm
symlinked `node_modules` layout lost the binary. Two fixes, in order of
preference:

1. Add `node-linker=hoisted` to the repo root `.npmrc`, which gives the flat
   `node_modules` layout sharp expects. This affects the whole workspace.
2. Keep the symlinks and add the `@img/sharp-linux-x64` and
   `@img/sharp-libvips-linux-x64` versions sharp already lists in its
   `optionalDependencies` to this app's `dependencies`.

The `includeFiles` glob covers the common case. Verify the deployed bundle once
from the Vercel build logs before trusting it in production.
