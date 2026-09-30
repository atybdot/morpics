// Dev launcher: next needs its port as a CLI flag, but under `portless`
// the assigned PORT is injected per package via NODE_OPTIONS after the
// shell would have expanded ${PORT} in package.json scripts. Spawning
// from node runs after injection, so the flag and the proxy route always
// agree. Plain `pnpm dev` falls back to 4001.
import { spawn } from "node:child_process";

const port = process.env.PORT ?? "4001";

const child = spawn("next", ["dev", "--port", port], { stdio: "inherit" });

child.on("exit", (code) => process.exit(code ?? 1));
