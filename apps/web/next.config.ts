import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dt/db", "@dt/scraper"],
  images: { remotePatterns: [{ protocol: "https", hostname: "**" }] },
};

export default nextConfig;
