import type { NextConfig } from "next";
import { resolve } from "node:path";

const config: NextConfig = {
  async rewrites() {
    const backend = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");
    return [{ source: "/api/:path*", destination: backend + "/api/:path*" }];
  },
  turbopack: { root: resolve(import.meta.dirname, "..") },
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
