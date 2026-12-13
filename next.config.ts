import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV === "development" && !process.env.VERCEL
    ? { distDir: ".next-dev" }
    : {}),
  serverExternalPackages: ["unpdf"],
};

export default nextConfig;
