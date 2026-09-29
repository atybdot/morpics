Goal: move oRPC v1 to v2 after contracts exist. Run this only when phase 03 is green.

Read first. Your training data knows v1. v2 changed builder methods, package names, and wire format. Trust https://orpc.dev/docs/migrations/from-v1 and the orpc-migrate skill in this repo, not memory. v2 still ships under the beta tag, so pin versions explicitly.

Current state at phase start:

* Catalog holds @orpc/client, @orpc/server, @orpc/openapi, @orpc/zod at ^1.15.4.
* Routers use .route for method and path, ZodToJsonSchemaConverter from @orpc/zod/zod4, RPCHandler with prefix /rpc, OpenAPIHandler with prefix /api-reference.
* Web uses RPCLink with a single url plus credentials include.

Steps:

1. Update packages. Install @orpc/server, @orpc/client, @orpc/openapi, @orpc/contract, @orpc/tanstack-query, @orpc/json-schema from beta. Handle renames. @orpc/react-query became @orpc/tanstack-query. @orpc/openapi-client merged into @orpc/openapi. Typecheck after install. Remaining errors point at hard breaks.
2. Fix routing. .route, .prefix, .tag, and .$route are gone. Move each to .meta with openapi from @orpc/openapi. Example: .route with method GET and path /planets becomes .meta with openapi method GET and path /planets. Watch prefix behavior. In v2 prefix applies to every procedure. In v1 it applied only to pathed ones. Audit the generated paths.
3. Fix coercion. ZodSmartCoercionPlugin is gone. Use SmartCoercionHandlerPlugin from @orpc/json-schema with converters holding ZodToJsonSchemaConverter. Same change on the link side with SmartCoercionLinkPlugin if you use OpenAPI link.
4. Fix client. RPCLink split url into origin plus path only url. Update apps/web/src/utils/orpc.ts. Keep credentials include and header forwarding from next/headers.
5. Fix errors. status left ORPCError and .errors definitions. Add errorStatusMap on the handler in apps/api/src/index.ts to map codes like UNAUTHORIZED, NOT_FOUND, QUOTA_EXHAUST to HTTP status.
6. Fix type names. ContractRouterClient becomes RouterContractClient. AnyContractRouter becomes RouterContract. minifyContractRouter becomes minifyRouterContract. populateContractRouterPaths moved from @orpc/contract to @orpc/openapi under populateRouterContractOpenAPIPaths.
7. Audit silent changes. These compile fine and break at runtime. Wire format changed, so v1 clients cannot talk to v2 servers. Deploy api and web together. RPCHandler now rejects GET by default. Middleware dedup was removed, so middleware applied at router and procedure level runs twice. .input and .output now stack instead of replace. Batch exclude became filter with opposite meaning.
8. Sweep aliases last. Search for eventIterator, rootInterceptors, adapterInterceptors, clientInterceptors, and safe tuple usage. Fix strike through hints until none remain.

Checks:

* turbo check-types and build pass.
* RPC calls, OpenAPI REST calls, and TanStack Query paths orpc.*.queryOptions with input key all work against local api.
* Protected routes return 401 without session. Quota errors return the mapped status.
* Old package names no longer appear in package.json files.

Done when api and web run v2 together with no deprecation warnings and the spec matches phase 03 output.
