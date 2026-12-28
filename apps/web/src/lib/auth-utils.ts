import type { ReadonlyHeaders } from "next/dist/server/web/spec-extension/adapters/headers";
import { headers as baseHeaders } from "next/headers";
import { cache } from "react";
import { authClient } from "./auth-client";

const sessionForHeaders = cache(async (headers: ReadonlyHeaders) => {
  const { data: session } = await authClient.getSession({
    fetchOptions: { headers },
  });
  return { hasSession: !!session, session };
});

export async function checkSession({
  headers = baseHeaders,
}: {
  headers?: () => Promise<ReadonlyHeaders>;
} = {}) {
  return sessionForHeaders(await headers());
}
