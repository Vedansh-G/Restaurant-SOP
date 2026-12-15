import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    // Runs Turbopack loaders in worker threads so builds do not depend on child-process loopback TCP.
    turbopackPluginRuntimeStrategy: 'forceWorkerThreads',
  },
};

export default nextConfig;
