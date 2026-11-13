import { defineConfig } from "tsdown";

export default defineConfig({
  entry: "src/**/*.ts",
  sourcemap: true,
  // No declaration emit: the betterAuth() instance type is too large for
  // TypeScript to serialize (TS7056). package.json points "types" at source
  // instead, which also keeps InferAdditionalFields<typeof auth> intact in
  // the web client.
  dts: false,
});
