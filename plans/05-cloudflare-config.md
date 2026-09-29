Goal: replace wrangler.jsonc with cloudflare.config.ts. Run last. Keep the old file until preview deploys pass.

Status warning. As of wrangler 4.100.0 this format is experimental behind --x-new-config. The API comes from wrangler/experimental-config and may change. That is fine for a side project but do not delete the old config on day one.

Current state at phase start:

* apps/api/wrangler.jsonc holds name morpics-api, main src/index.ts, R2 IMAGES, KV AUTH_KV, routes for api.mor.pics, vars FRONTEND, BACKEND, BETTER_AUTH_URL, FUNCTION_URL, compat date 2025-12-28, nodejs_compat flag.
* apps/function has no wrangler file. It runs on Node with sharp and stays on Node. It is out of scope for this file. Its URL stays in FUNCTION_URL.
* Scripts use wrangler dev, wrangler deploy, wrangler types.

Steps:

1. Add apps/api/cloudflare.config.ts next to wrangler.jsonc. Use defineWorker from wrangler/experimental-config. Import entrypoint from ./src/index.ts with type cf-worker. Set name, compatibilityDate, compatibilityFlags with nodejs_compat. Declare R2 and KV through bindings helpers. Declare vars with bindings.text and branch on ctx.mode for production versus dev values. Declare routes only for production mode so dev stays on localhost ports.
2. Add optional apps/api/wrangler.config.ts with defineWranglerConfig for tooling settings like minify. Keep runtime bindings out of it.
3. Update scripts. dev becomes wrangler dev --x-new-config --port 3002. deploy becomes wrangler deploy --x-new-config. Keep a deploy:legacy script without the flag until cutover is proven.
4. Regenerate types. Run wrangler types with the new flag and confirm worker-configuration.d.ts output path is unchanged. Fix the include in apps/web/tsconfig.json if it still points at ../server.
5. Update turbo.json build env list if var names changed. bts.jsonc serverDeploy stays wrangler.
6. Cut over. Deploy dry run first, then preview, then production. Delete wrangler.jsonc only after production serves auth, RPC, OpenAPI, and image routes.

Checks:

* wrangler deploy --dry-run --x-new-config shows the same bindings and routes as the old file.
* Local dev serves all routes.
* Preview URL passes the auth plus oRPC checks from phase 02.

Done when cloudflare.config.ts is the only worker config and deploys use the new flag. apps/function still deploys separately on Node, which is expected because sharp cannot run on Workers.
