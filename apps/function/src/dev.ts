import "dotenv/config";
import { serve } from "@hono/node-server";
import app from "./index.js";

const port = Number(process.env.PORT) || 3003;

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`function dev listening on http://localhost:${info.port}`);
});
