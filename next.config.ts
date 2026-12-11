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
  // Let the iPad use `npm run dev` over Wi-Fi (Mac's .local name or home-network IPs).
  // Not needed for `npm run cafe`, which runs the production server.
  allowedDevOrigins: ["*.local", "192.168.*.*", "10.*.*.*", "172.*.*.*"],
};

export default nextConfig;
