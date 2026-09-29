Goal: delete apps/analytics and proxy PostHog through web instead.

Why this phase is safe to run first. Analytics has no imports from db, auth, api, or sdk. Only web points at it. Nothing else breaks.

Current state:

* apps/analytics/src/index.ts proxies /static/* to us-assets.i.posthog.com and everything else to us.i.posthog.com. It strips cookies and sets X-Forwarded-For from CF-Connecting-IP.
* apps/analytics/wrangler.jsonc defines name morpics_ingest with no bindings.
* apps/web/src/instrumentation-client.ts and apps/web/src/env.ts point at the worker URL. apps/web/.env.local holds NEXT_PUBLIC_POSTHOG_KEY, HOST, and PROXY.

Steps:

1. Add rewrites to apps/web/next.config.ts. Send /ph/static/:path* to https://us-assets.i.posthog.com/static/:path* and /ph/:path* to https://us.i.posthog.com/:path*. Keep the paths under /ph so ad blockers still see first party traffic.
2. Update apps/web/src/instrumentation-client.ts to use /ph as host and /ph/static as assets. Update apps/web/src/env.ts to drop the proxy URL variable and keep only key and host. Update apps/web/.env.local and .env.example the same way.
3. Check apps/web/src/app/api/posthog/route.ts if it exists. If it duplicates the proxy, keep the rewrites and delete the route. One path only.
4. Delete apps/analytics. Remove any turbo task or root script that mentions it. Remove its deploy secret from CI.
5. Search the repo for port 3004, morpics_ingest, us.i.posthog.com, and POSTHOG_PROXY. Every hit should be gone or point at /ph.

Checks:

* pnpm --filter web build passes.
* PostHog debug mode shows events flowing through /ph on localhost:3001.
* No file references apps/analytics.

Done when web sends events with no worker deployed and the analytics folder is gone.
