Phase 0 record, captured 2026-09-29 before phases 1 and 2.

Installed versions (from pnpm-lock.yaml and package.json files):

* @orpc/server, @orpc/client, @orpc/openapi, @orpc/zod at 1.15.4. Catalog pins ^1.15.4. npm beta tag for @orpc/server is 2.0.0-beta.40. That is the phase 4 target.
* better-auth at 1.7.6. Catalog pins ^1.7.6.
* hono at 4.13.10. Catalog pins ^4.13.10.
* wrangler at 4.47.0 in apps. Latest upstream is 4.143.0. Phase 5 needs the new config flag from the 4.100 line, so upgrade wrangler then, not now.
* next at 16.0.10 in apps/web. React 19. Zod catalog ^4.6.5.
* pnpm 12.6.0. turbo 2.11.5.

Schema inventory for phase 3. Every item below must end up in packages/contracts:

* packages/api/src/routers/buckets.ts, images.ts, public.ts, transformations.ts, usage.ts, protected.ts. Each mixes .input zod schemas with .handler logic.
* packages/api/src/schemas.ts. Shared inputs.
* packages/sdk/src/schema.ts (transformationQuerySchema) and src/url-gen.ts (URLBuilder, generateUrl).
* packages/buckets/src/upload-file-config.ts (file limits and mime list).
* packages/db/src/zod.ts plus drizzle-zod insert schemas. Keep table definitions in db, move API facing refinements out.
* packages/auth/src/index.ts session and org shapes. Import as types only.

Blockers found during phase 1 and 2 verification. All pre-existing, none caused by these phases:

* Worker bundle fails on packages/auth/src/index.ts line 17. better-auth 1.7.6 has no apiKey export in better-auth/plugins. Both old workers were already undeployable. Fix in its own task, either upgrade better-auth or drop apiKey usage.
* pnpm recursive commands fail on ERR_PNPM_IGNORED_BUILDS. pnpm-workspace.yaml allowBuilds holds placeholder text instead of true or false. Run binaries directly from node_modules until that is fixed.
* apps/server check-types fails on TS5102. apps/server/tsconfig.json sets baseUrl, removed in TS 7. Pre-existing.
* apps/web next build fails to transpile next.config.ts with fileExists error on the clean tree too. Pre-existing toolchain issue, needs a separate look.
