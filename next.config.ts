import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // A parsed 100-slide .pptx (text + notes) is sent to a Server Action.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
