import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The portfolio site serves this project at /crow, where the old demo lived.
  redirects: async () => [
    { source: "/crow/:path*", destination: "https://crow.andrewminghanjiang.com/:path*", permanent: false },
  ],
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
