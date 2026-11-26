import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components is off: nearly every page depends on the signed-in user,
  // so pages render per request and Supabase reads cookies directly.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["unpdf", "@napi-rs/canvas"],
};

export default nextConfig;
