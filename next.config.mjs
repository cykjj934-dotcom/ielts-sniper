/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: [
    "better-sqlite3",
    "wink-nlp",
    "wink-eng-lite-web-model",
  ],
  reactStrictMode: true,
};

export default nextConfig;
