import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The emotion model runs with native onnxruntime on the server; keep it out of the bundle.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
  // Vercel uses Linux x64 CPUs. Other native runtimes needlessly inflate the functions.
  ...(process.env.VERCEL ? {
    outputFileTracingIncludes: {
      '/api/emotion': ['node_modules/onnxruntime-node/bin/napi-v3/linux/x64/**'],
      // Sending a letter now reads its feeling with the word model too.
      '/api/letters': ['node_modules/onnxruntime-node/bin/napi-v3/linux/x64/**'],
      '/api/face-emotion': ['node_modules/onnxruntime-node/bin/napi-v3/linux/x64/**'],
    },
    outputFileTracingExcludes: {
      '/api/*': [
        'node_modules/onnxruntime-node/bin/napi-v3/darwin/**',
        'node_modules/onnxruntime-node/bin/napi-v3/win32/**',
        'node_modules/onnxruntime-node/bin/napi-v3/linux/arm64/**',
        'node_modules/onnxruntime-node/bin/napi-v3/linux/x64/libonnxruntime_providers_cuda.so',
        'node_modules/onnxruntime-node/bin/napi-v3/linux/x64/libonnxruntime_providers_tensorrt.so',
        '.model-cache/**',
        '.local-data/**',
      ],
    },
  } : {}),
};

export default nextConfig;
