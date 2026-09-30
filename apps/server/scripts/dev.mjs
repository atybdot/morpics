// Dev launcher: wrangler needs its port as a CLI flag, but under
// `portless` the assigned PORT is injected per package via NODE_OPTIONS
// after the shell has already expanded ${PORT} in package.json scripts.
// Spawning from node runs after injection, so the flag and the proxy
// route always agree. Plain `pnpm dev` falls back to 4002.
import { spawn } from "node:child_process";

const port = process.env.PORT ?? "4002";

const child = spawn(
  "wrangler",
  ["dev", "--port", port, "--inspector-port=9230"],
  {
    stdio: "inherit",
  },
);

child.on("exit", (code) => process.exit(code ?? 1));
