Goal: add packages/contracts as the single place for schemas and oRPC contracts. Shrink buckets. Delete sdk and old api package after the move.

What lives where today:

* packages/api/src/routers has buckets, images, public, transformations, usage. Each file mixes .input zod schemas with .handler logic.
* packages/api/src/schemas.ts holds shared inputs.
* packages/sdk/src/schema.ts holds transformationQuerySchema. packages/sdk/src/url-gen.ts holds URLBuilder and generateUrl.
* packages/buckets/src holds client.ts for Node, server.ts for Workers, utils.ts with generatePreSignedURL and toSlug, types.ts, upload-file-config.ts.
* packages/db/src/zod.ts and drizzle-zod helpers derive insert schemas.
* packages/auth/src/index.ts defines session shape and org limits inline.

New layout:

* packages/contracts/src/common.ts holds pagination, ids, and shared error maps like QUOTA_EXHAUST and NOT_FOUND.
* packages/contracts/src/buckets.ts holds bucket create, rename, stats, and presigned URL request shapes. Move fileUploadConfig limits here as plain constants plus zod schemas.
* packages/contracts/src/images.ts holds image list, get, delete, and presigned upload shapes.
* packages/contracts/src/transformations.ts holds transformationQuerySchema and its JSON export. This replaces packages/sdk schema.
* packages/contracts/src/url.ts holds URLBuilder and generateUrl. This replaces packages/sdk url-gen.
* packages/contracts/src/usage.ts holds quota and tier shapes. Import tier enums from packages/db, do not redefine them.
* packages/contracts/src/router.ts builds oc.router from the above with openapi meta for method, path, and tags. No handlers here.
* packages/buckets keeps client.ts, server.ts, utils.ts generatePreSignedURL, and lib.ts re-exports. It loses upload-file-config.ts and types that duplicate contracts. It imports request types from contracts instead.
* packages/auth keeps everything. Contracts import session-relevant types from it only as types, never the configured instance.
* packages/db keeps tables and drizzle-zod. Contracts import enums and infer types from db, then add refinement with zod.

Steps:

1. Scaffold packages/contracts with tsdown, zod, @orpc/contract, and @orpc/openapi for openapi meta. Export everything from src/index.ts.
2. Copy schemas first on v1 syntax. Do not change handler logic yet. Each contract uses oc.input, oc.output, oc.errors, and .meta with openapi method and path copied from the current .route calls.
3. Rewrite packages/api routers to implement the contracts. Use implement from @orpc/server with .$context. Each procedure becomes os.path.to.proc.handler with only logic inside. os.router checks completeness at compile time.
4. Switch web client typing. apps/web/src/utils/orpc.ts changes from RouterClient of appRouter to RouterContractClient of contract. Call sites like orpc.images.list.queryOptions stay the same, input now sits under an input key.
5. Move sdk. Copy transformationQuerySchema and URLBuilder into contracts, update imports in apps/server image route and apps/function, then delete packages/sdk. Delete packages/api/src/schemas.ts once routers import from contracts.
6. Delete packages/api at the end. Handlers live in apps/api, contracts live in packages/contracts. Nothing else should import from @morpics/api.

Checks:

* Contract package builds alone with no db, R2, or env imports at runtime. Type only imports from db and auth are fine.
* A wrong handler return type fails tsc. That proves the contract enforces output.
* OpenAPI spec generated before and after shows the same paths.
* grep for @morpics/sdk returns nothing. grep for @morpics/api returns nothing except history.

Done when web, api, and function all import schemas from @morpics/contracts, buckets holds only runtime upload code, and sdk plus old api package are gone.
