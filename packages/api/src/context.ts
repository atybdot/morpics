import { auth } from "@morpics/auth";
import type { Context as HonoContext } from "hono";

export type CreateContextOptions = {
  context: HonoContext;
};

export async function createContext({ context }: CreateContextOptions) {
  try {
    const session = await auth.api.getSession({
      headers: context.req.raw.headers,
    });

    return {
      session,
    };
  } catch (error) {
    console.error("[AUTH] Error getting session:", error);
    return {
      session: null,
    };
  }
}

export type Context = Awaited<ReturnType<typeof createContext>>;
