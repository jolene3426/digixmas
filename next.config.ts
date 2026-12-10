import type { NextConfig } from "next";

// Promo links carry a one-time token in the path. Every response for them
// must stay out of caches, out of `Referer` echoes to third parties, and out
// of search indexes.
const privateLinkHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex" },
];

const nextConfig: NextConfig = {
  /* config options here */
  // Messaging clients can use browser-like user agents and only read the head.
  htmlLimitedBots: /.*/,
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      { source: "/audio/bgm-main.m4a", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      { source: "/promo/:path*", headers: privateLinkHeaders },
      { source: "/api/promo/:path*", headers: privateLinkHeaders },
    ];
  },
  turbopack: {
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
