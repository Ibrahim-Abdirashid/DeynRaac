import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // PDFKit loads its built-in AFM font metrics from its package directory at
  // runtime. Keep it as a native Node dependency so Turbopack does not relocate
  // the module while leaving Helvetica.afm behind.
  serverExternalPackages: ["pdfkit"],

  allowedDevOrigins: [
    "192.168.219.1",
    "192.168.219.1:3000",
    "localhost",
    "localhost:3000",
    "127.0.0.1",
    "127.0.0.1:3000",
  ],
};

export default nextConfig;
