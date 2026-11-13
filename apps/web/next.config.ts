import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  reactCompiler: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  redirects: async () => {
    return [
      {
        source: "/dashboard",
        destination: "/images",
        permanent: false,
      },
    ];
  },
  rewrites: async () => {
    return [
      {
        source: "/ph/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ph/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
};

export default nextConfig;

// Wire local `next dev` to the bindings in wrangler.jsonc so dev matches the
// Workers runtime. Only applies in development; `next build` and the OpenNext
// worker build are unaffected.
initOpenNextCloudflareForDev();
