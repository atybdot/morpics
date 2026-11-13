import app from "../src/index.js";

/**
 * Vercel Node.js function entrypoint.
 *
 * Vercel's Node.js runtime accepts the Web Standard `{ fetch }` export shape
 * (see https://vercel.com/docs/functions/functions-api-reference), so the Hono
 * app can be handed over directly. Routes stay in `src/index.ts` so `pnpm dev`
 * (src/dev.ts) and local tests keep using the same app.
 *
 * Do not move this to the Edge runtime: sharp needs a Node process and its
 * native libvips binary.
 */
export default {
  fetch: (request: Request) => app.fetch(request),
};
