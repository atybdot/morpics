// Minimal stub for the Workers-only virtual module so unit tests can import
// workspace packages that read bindings at module load.
export const env: Record<string, unknown> = {
  DATABASE_URL: "postgres://test:test@localhost:5432/test",
};
