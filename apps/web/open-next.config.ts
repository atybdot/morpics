import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

// Caching setup from https://opennext.js.org/cloudflare/caching ("Small site using revalidation").
//
// The incremental cache reads/writes the `NEXT_INC_CACHE_R2_BUCKET` R2 bucket declared in
// `wrangler.jsonc`. The app has no `revalidate` / `revalidateTag` / `generateStaticParams`
// usage today, so nothing depends on that bucket yet: if it is not created the cache reports
// a miss and responses are generated normally. Create the bucket to enable the data cache.
//
// The Durable Object queue dedupes time-based revalidations. Its class lives inside this
// worker, so it needs no separately provisioned resource.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: doQueue,
});
