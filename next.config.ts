import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  // Preset menu files are read from disk at runtime by these routes.
  outputFileTracingIncludes: {
    "/api/admin/*/presets": ["./menu-presets/**/*.json"],
    "/api/admin/*/load-menu": ["./menu-presets/**/*.json"],
  },
};

export default nextConfig;
