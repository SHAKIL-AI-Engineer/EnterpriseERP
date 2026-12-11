import type { NextConfig } from "next";

// Internal Platform.Host origin used by the standalone Next.js server when the
// app is deployed without the Windows edge proxy. The browser calls same-origin
// "/api/v1" and Next forwards server-side, avoiding CORS and exposing only :3000.
const backendOrigin = (process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:5000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  output: 'standalone',
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${backendOrigin}/api/:path*` },
      { source: '/uploads/:path*', destination: `${backendOrigin}/uploads/:path*` },
    ];
  },
  async redirects() {
    return [
      {
        source: '/management/administrator/:path*',
        destination: '/administrator/:path*',
        permanent: false,
      },
      {
        source: '/management/database',
        destination: '/administrator/database',
        permanent: false,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
};

export default nextConfig;
