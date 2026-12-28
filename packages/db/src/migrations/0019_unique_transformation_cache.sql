DELETE FROM "transformation" AS duplicate
USING "transformation" AS keeper
WHERE duplicate."bucket_slug" = keeper."bucket_slug"
  AND duplicate."img_key" = keeper."img_key"
  AND duplicate."transformation_query" = keeper."transformation_query"
  AND (
    duplicate."created_at" > keeper."created_at"
    OR (duplicate."created_at" = keeper."created_at" AND duplicate."id" > keeper."id")
  );--> statement-breakpoint
DROP INDEX "transformation_cache_lookup_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "transformation_cache_lookup_idx" ON "transformation" USING btree ("bucket_slug","img_key","transformation_query");
