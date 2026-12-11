/** @type {import('next').NextConfig} */
const API = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Lets a production build run beside a live `next dev` without sharing its output folder.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // On the server (MM_SERVER_BUILD=1, set by infra/deploy/deploy-staging.sh) the build skips its own lint and
  // type-check: they need more memory than a small VPS has, and infra/release/pack-staging.mjs already ran
  // both (and refuses to package code that fails them). Local builds keep the checks.
  eslint: { ignoreDuringBuilds: process.env.MM_SERVER_BUILD === '1' },
  typescript: { ignoreBuildErrors: process.env.MM_SERVER_BUILD === '1' },
  // Legacy feed/sitemap URLs and uploaded media are served by the API under the same public paths.
  async rewrites() {
    return [
      { source: '/sitemap.xml', destination: `${API}/sitemap.xml` },
      { source: '/google-feed.xml', destination: `${API}/google-feed.xml` },
      { source: '/pinterest-rss.xml', destination: `${API}/pinterest-rss.xml` },
      { source: '/media/:path*', destination: `${API}/media/:path*` },
    ];
  },
  async redirects() {
    return [
      // Legacy aliases kept from app/Config/Routes.php
      { source: '/shop/category/chanderi', destination: '/shop/category/chanderi-linen', permanent: true },
      { source: '/logout', destination: '/account/logout', permanent: false },
      { source: '/profile', destination: '/account', permanent: true },
      { source: '/profile/order/:n/invoice', destination: '/api/account/orders/:n/invoice', permanent: false },
      { source: '/profile/order/:n', destination: '/account/orders/:n', permanent: true },
      { source: '/profile/addresses', destination: '/account/addresses', permanent: true },
      { source: '/profile/reviews', destination: '/account/reviews', permanent: true },
      { source: '/affiliate', destination: '/affiliate/dashboard', permanent: false },
      { source: '/vendor', destination: '/vendor/dashboard', permanent: false },
      { source: '/admin', destination: '/admin/dashboard', permanent: false },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' }, { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
    ] }];
  },
};

export default nextConfig;
