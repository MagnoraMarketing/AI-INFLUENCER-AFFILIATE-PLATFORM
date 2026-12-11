/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "@ffmpeg-installer/linux-x64"],
  // ffmpeg-binær og skrifttype til undertekster skal med i serverless-funktionerne.
  outputFileTracingIncludes: {
    "/api/cron/[task]": ["./node_modules/@ffmpeg-installer/linux-x64/**", "./assets/fonts/**"],
    "/*": ["./node_modules/@ffmpeg-installer/linux-x64/**", "./assets/fonts/**"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
export default nextConfig;
