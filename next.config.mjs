import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16 uses Turbopack by default. If we customize webpack, we must also
  // provide a turbopack config (even empty) or explicitly opt into webpack.
  turbopack: {
    root: __dirname,
  },

  // Avoid Next "workspace root" inference (we have an extra lockfile above this repo).
  outputFileTracingRoot: __dirname,

  // Move to stable config location
  serverExternalPackages: ["decimal.js"],

  // Enable transpilation of the src directory modules
  transpilePackages: [],

  // Configure webpack to handle .js extension imports
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"],
      ".cjs": [".cts", ".cjs"],
    };
    return config;
  },
};

export default nextConfig;
