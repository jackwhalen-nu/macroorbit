import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fully static site: `next build` writes plain HTML/CSS/JS to `out/`.
  // Visitors never trigger a server or an API call (SPEC.md §6, §8).
  output: "export",
  // The built-in image optimizer needs a server; static export can't use it.
  images: { unoptimized: true },
  // Note: `cacheComponents` / `partialPrefetching` (create-next-app defaults)
  // are server features and are not supported with `output: "export"`.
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
