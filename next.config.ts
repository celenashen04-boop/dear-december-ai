import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The emotion model runs with native onnxruntime on the server; keep it out of the bundle.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
};

export default nextConfig;
