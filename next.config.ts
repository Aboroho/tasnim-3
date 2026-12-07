import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Shared hosting friendly: no standalone server bundle required, but allow it.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-mariadb", "mariadb"],
  experimental: {
    // Keep server action payloads small enough for shared hosting PHP-proxy limits.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
