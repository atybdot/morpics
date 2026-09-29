Goal: fold apps/auth-server into apps/server so one worker serves API and auth.

Correction from the last draft. packages/auth stays. It is the only file that configures better-auth. What dies is apps/auth-server, the 38 line Hono wrapper. apps/api will import auth from packages/auth directly.

Current state:

* apps/auth-server/src/index.ts mounts auth.handler on /api/auth/*, plus CORS and /health.
* apps/auth-server/wrangler.jsonc uses name morpics-auth-server, route auth.mor.pics, KV AUTH_KV.
* apps/server/src/index.ts serves /rpc/*, /api/*, and GET /:bucketSlug/:key. It reads session through packages/api/src/context.ts.
* packages/auth/src/index.ts holds betterAuth config, github and google social, organization plugin with quota hooks, apiKey, dodoPayments, cookiePrefix morpics, cross subdomain cookies on .mor.pics.
* apps/web/src/lib/auth-client.ts uses NEXT_PUBLIC_AUTH_URL. apps/web/src/env.ts defines it.

Steps:

1. Merge bindings. apps/server/wrangler.jsonc becomes the base. Keep R2 IMAGES, KV AUTH_KV, routes for api.mor.pics. Add auth.mor.pics as a temporary second route to the same worker so old clients keep working during cutover. Vars to keep are FRONTEND, BACKEND, BETTER_AUTH_URL, FUNCTION_URL. BACKEND and BETTER_AUTH_URL will both point at api.mor.pics at the end.
2. Mount auth inside apps/server/src/index.ts. Add app.on for POST and GET on /api/auth/* that calls auth.handler with c.req.raw. Place it before the oRPC handlers. Keep the existing CORS settings and extend allowOrigins to include both domains until web cutover finishes.
3. Keep packages/auth as is except trustedOrigins. It should list https://api.mor.pics, https://mor.pics, http://localhost:3001, and http://localhost:3002 during dev. Do not change cookiePrefix or the .mor.pics domain yet. Changing the domain logs everyone out.
4. Update web. Set NEXT_PUBLIC_AUTH_URL to the same value as NEXT_PUBLIC_SERVER_URL. No change to auth-client.ts imports. It still uses typeof auth from packages/auth for types.
5. Simplify context. packages/api/src/context.ts keeps calling auth.api.getSession but now it runs in process. Remove any fetch to AUTH_URL if present.
6. Delete apps/auth-server. Delete the auth:typegen script in root package.json and the matching task in turbo.json. Fix apps/web/tsconfig.json if it includes ../server/worker-configuration.d.ts with a stale path.
7. Rename apps/server to apps/api at the end, including package name and wrangler name morpics-api. Optional but keeps names honest.

Checks:

* wrangler dev serves /health, /api/auth/session, /rpc healthCheck, and one protected procedure.
* Login, logout, org switch, apiKey create, and Dodo checkout each work against localhost.
* pnpm check-types passes for web, server, auth, api.
* No import from auth-service remains.

Done when one worker answers both auth and API traffic and apps/auth-server is deleted. packages/auth is untouched except config values.
