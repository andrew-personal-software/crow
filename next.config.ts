import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The demo build is served inside the portfolio site at /crow (see src/lib/demo.ts).
  basePath: process.env.NEXT_PUBLIC_DEMO === "1" ? "/crow" : undefined,
  // Default is 10 MB, which cuts off feedback videos and board uploads (limit is 25 MB per file).
  experimental: { proxyClientMaxBodySize: "30mb" },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
