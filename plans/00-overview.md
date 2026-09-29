I misread one part of your feedback so let me fix that first. I never planned to delete packages/auth. Only apps/auth-server goes away. packages/auth stays. It holds the better-auth instance, the Dodo plugin, org hooks, and session logic. apps/api will import it directly.

Final shape after all phases:

* apps/web stays. Next on port 3001.
* apps/api is the merged worker. This is apps/server plus the auth routes. One wrangler deploy, one domain.
* apps/function stays. You want to learn how image proxies work, so Cloudflare Images is out. Sharp needs Node and cannot run inside Workers. That means strict 2 apps is not possible. You land on 3 apps, down from 5. Analytics and auth-server are gone.
* packages/auth stays as the only place that configures better-auth.
* packages/db stays as the only place that touches Neon and Drizzle.
* packages/buckets stays but gets smaller. It keeps runtime code only. Schemas move out.
* packages/contracts is new. It holds every zod schema and every oc contract. No handlers, no db calls, no R2 calls.
* packages/api gets deleted after its routers move into contracts plus apps/api handlers.
* packages/sdk gets deleted after its two exports move into contracts.
* packages/config stays.

Why buckets still exists when contracts holds schemas. Contracts hold shapes. Buckets holds work. generatePreSignedURL, S3Client wiring for Node and Workers, PutObjectCommand calls. Those need aws-sdk and env bindings. They do not belong in a schema package that web imports. If web imports aws-sdk through contracts, the bundle grows and secrets leak in. So contracts define what a bucket request looks like, buckets does the upload.

What happens to sdk. It has two exports. transformationQuerySchema moves to packages/contracts/src/transformations.ts. URLBuilder and generateUrl move to packages/contracts/src/url.ts. Both server and function import them from there. Web uses the same builder for image URLs. After the move, delete packages/sdk. Keep a one release re-export if you want, then remove it.

Order to run phases:

1. Purge analytics. See 01-purge-analytics.md. Independent.
2. Merge auth-server into server. See 02-merge-auth.md.
3. Add contracts package. See 03-contracts-package.md. Do this on oRPC v1 syntax first.
4. Upgrade oRPC v1 to v2. See 04-orpc-v2.md.
5. Move wrangler.jsonc to cloudflare.config.ts. See 05-cloudflare-config.md. Last, keep the old file until preview deploys pass.

Each file below lists its own inputs, steps, checks, and done criteria. An agent can pick up one file without reading the others.
